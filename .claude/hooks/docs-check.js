#!/usr/bin/env node
// PostToolUse 훅 — docs/**/*.md 를 Edit/Write/MultiEdit 한 직후 그 파일만 검사한다.
//
// 왜: 2026-12-09 에 docs 245개를 훑어 보니 깨진 상대 링크 29개, 레포 밖을 가리키는 `[[ ]]`
// 링크 454개, decisions 색인 누락 28개, 파일 끝을 넘는 줄 번호 참조 20개가 있었다
// (docs/decisions/automation-and-data-pipeline-candidates.md §6-15~6-17). 대부분 Claude 가
// 문서를 쓰다 생긴 것이고, `[[project_...]]` 는 Claude 작업 메모리 이름이 그대로 새어 나온 것이다.
// CI 검사(§6-15)보다 한발 앞에서, 쓰는 그 순간 Claude 에게 되돌려 고치게 한다.
//
// 검사 범위 — 이미 쌓인 문제로 잡음을 내지 않도록 «이번에 쓴 텍스트» 만 본다.
//   Edit/MultiEdit: new_string 만. Write: 파일 전체 — 단 git HEAD 에 이미 있던 같은 링크·참조는 뺀다
//   (기존 문서를 통째로 다시 쓸 때 원래 있던 문제까지 떠넘기지 않도록. 2026-12-09 기준으로 기존 문서
//   248개 중 142개가 통째로 다시 쓰면 걸리는 상태였다).
//   1. 상대 링크 `](path)` 가 가리키는 파일이 없다
//   2. `[[name]]` 링크 — 레포에 없는 이름(메모리 링크)이다
//   3. 파일:줄 참조(`Foo.java:120`)의 줄 번호가 그 파일 길이를 넘는다 — 이름이 레포에서 하나로 정해질 때만
//   4. docs/decisions/*.md 인데 decisions/README.md 색인에 이 파일 이름이 없다 — 파일 전체 기준
//
// 출력: 문제가 있으면 {"decision":"block","reason":...} 로 Claude 에게 되돌린다(도구 실행은 이미 끝났다 —
// PostToolUse 의 block 은 되돌리지 않고 «고쳐라» 는 피드백만 준다). 없으면 조용하다.
// 파싱 실패 등 훅 자체의 문제로는 절대 막지 않는다(fail open).

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

let input = '';
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
  try {
    run(JSON.parse(input));
  } catch {
    process.exit(0);
  }
});

const CODE_EXT = 'java|kt|py|ts|tsx|js|jsx|cjs|mjs|sql|yml|yaml|sh|gradle|proto|tf|conf';

function run(payload) {
  const ti = (payload && payload.tool_input) || {};
  const filePath = ti.file_path;
  if (typeof filePath !== 'string') return;

  const root = path.resolve(process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd());
  const abs = path.resolve(root, filePath);
  const rel = path.relative(root, abs).split(path.sep).join('/');
  if (!rel.startsWith('docs/') || !rel.endsWith('.md')) return;

  let text;
  if (payload.tool_name === 'Write') text = ti.content;
  else if (Array.isArray(ti.edits)) text = ti.edits.map((e) => e.new_string || '').join('\n');
  else text = ti.new_string;
  if (typeof text !== 'string') text = '';

  const body = stripCode(text);
  const problems = [];
  // Write 로 기존 파일을 다시 쓴 경우: HEAD 에 있던 것은 «이번에 생긴 문제» 가 아니다.
  const before = payload.tool_name === 'Write' ? headVersion(root, rel) : '';
  const beforeBody = stripCode(before);

  // 1. 상대 링크
  const broken = new Set();
  for (const m of body.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    let target = m[1];
    if (/^(https?:|mailto:|#|<)/.test(target) || target.includes('<')) continue;
    if (beforeBody.includes('](' + target)) continue;
    target = decodeSafe(target.split('#')[0]);
    if (!target) continue;
    const resolved = path.resolve(path.dirname(abs), target);
    if (!fs.existsSync(resolved)) broken.add(m[1]);
  }
  if (broken.size) {
    problems.push(`깨진 상대 링크 ${broken.size}개: ${[...broken].slice(0, 8).join(', ')}` +
      ' — 경로를 고치거나, 아직 머지 안 된 문서라면 링크 대신 파일 이름 + PR 번호로 적는다.');
  }

  // 2. [[ ]] 링크
  const wikis = new Set([...body.matchAll(/\[\[([^\]\n]+)\]\]/g)].map((m) => m[1])
    .filter((w) => !beforeBody.includes(`[[${w}]]`)));
  if (wikis.size) {
    problems.push(`\`[[ ]]\` 링크 ${wikis.size}개: ${[...wikis].slice(0, 6).map((w) => `[[${w}]]`).join(', ')}` +
      ' — Claude 메모리 이름이라 레포에 없다. GitHub 독자에게는 끊긴 근거다. 내용을 문장으로 풀어 쓰거나 레포 문서로 링크한다.');
  }

  // 3. 파일:줄 참조
  const lineRe = new RegExp('([A-Za-z0-9_./-]+\\.(?:' + CODE_EXT + ')):(\\d+)', 'g');
  const refs = [...new Set([...text.matchAll(lineRe)].map((m) => `${m[1]}:${m[2]}`))]
    .filter((r) => !before.includes(r));
  if (refs.length) {
    const files = listFiles(root);
    const past = [];
    for (const ref of refs) {
      const i = ref.lastIndexOf(':');
      const name = ref.slice(0, i);
      const line = Number(ref.slice(i + 1));
      const hits = files.filter((f) => f === name || f.endsWith('/' + name));
      if (hits.length !== 1) continue;
      const n = countLines(path.join(root, hits[0]));
      if (n !== null && line > n) past.push(`${ref} (지금 ${n}줄)`);
    }
    if (past.length) {
      problems.push(`파일 길이를 넘는 줄 번호 ${past.length}개: ${past.slice(0, 6).join(', ')}` +
        ' — 줄 번호는 금방 밀린다. 메서드·클래스 이름으로 가리킨다.');
    }
  }

  // 4. decisions 색인
  const m4 = rel.match(/^docs\/decisions\/([^/]+\.md)$/);
  if (m4 && m4[1] !== 'README.md') {
    const idx = path.join(root, 'docs/decisions/README.md');
    try {
      if (!fs.readFileSync(idx, 'utf8').includes(m4[1])) {
        problems.push(`docs/decisions/README.md 색인에 ${m4[1]} 이 없다 — 한 줄(링크 + 한 줄 설명)을 더한다.`);
      }
    } catch { /* 색인 파일이 없으면 검사하지 않는다 */ }
  }

  if (!problems.length) return;
  process.stdout.write(JSON.stringify({
    decision: 'block',
    reason: `문서 검사(.claude/hooks/docs-check.js) — ${rel}\n- ` + problems.join('\n- '),
  }));
}

// 코드 블록·인라인 코드 안의 예시는 링크 검사에서 뺀다(줄 번호 검사는 원문을 쓴다 — 참조가 대개 `…` 안에 있다).
function stripCode(s) {
  return s.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
}

function decodeSafe(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

function headVersion(root, rel) {
  try {
    return execFileSync('git', ['show', `HEAD:${rel}`], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024,
    });
  } catch {
    return ''; // 새 파일이거나 git 이 없다 — 전부 «이번에 쓴 것» 으로 본다
  }
}

function listFiles(root) {
  try {
    return execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      .split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

function countLines(p) {
  try {
    const s = fs.readFileSync(p, 'utf8');
    if (!s) return 0;
    return s.split('\n').length - (s.endsWith('\n') ? 1 : 0);
  } catch {
    return null;
  }
}
