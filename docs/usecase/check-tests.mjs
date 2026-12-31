// 유스케이스 ↔ 시험 연결 검사(#1461)
//   node docs/usecase/check-tests.mjs           빠진 유스케이스·없는 시험 파일이 있으면 실패한다(CI)
//   node docs/usecase/check-tests.mjs --write   test-map.md 를 다시 만든다
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { UC, RISK, TESTS, MANUAL } from './catalog.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(DIR, '../..');

const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
  .split('\n')
  .filter((f) => fs.existsSync(path.join(ROOT, f)));
const testFiles = tracked.filter((f) =>
  /(Test\.java|\/test_[^/]+\.py|\.test\.(tsx|ts|cjs|mjs)|\.maestro\/flows\/[^/]+\.ya?ml)$/.test(f));

function resolve(name) {
  return testFiles.filter((f) => (name.includes('/') ? f.endsWith(name) : f.endsWith(`/${name}`) || f.endsWith(`/${name}.java`)));
}

const errors = [];
const ids = new Set(UC.map((u) => u.id));
for (const table of [RISK, TESTS, MANUAL]) {
  for (const id of Object.keys(table)) if (!ids.has(id)) errors.push(`${id}: 유스케이스에 없는 번호`);
}
const files = {};
for (const u of UC) {
  if (!RISK[u.id]) errors.push(`${u.id}: RISK 가 없습니다`);
  else if (!['상', '중', '하'].includes(RISK[u.id][0])) errors.push(`${u.id}: 위험은 상·중·하 중 하나입니다`);
  if (!TESTS[u.id]) { errors.push(`${u.id}: TESTS 가 없습니다(시험이 없으면 빈 배열)`); continue; }
  files[u.id] = [];
  for (const name of TESTS[u.id]) {
    const hit = resolve(name);
    if (hit.length === 1) files[u.id].push(hit[0]);
    else errors.push(`${u.id}: ${name} — ${hit.length ? `같은 이름 ${hit.length}개, 경로를 붙이세요` : '그런 시험 파일이 없습니다'}`);
  }
}
if (errors.length) {
  for (const e of errors) console.log(`::error file=docs/usecase/catalog.mjs::${e}`);
  process.exit(1);
}
console.log(`유스케이스 ${UC.length}개, 연결된 시험 ${new Set(Object.values(files).flat()).size}개 — 이상 없음`);
if (!process.argv.includes('--write')) process.exit(0);

/* ───────────── test-map.md ───────────── */
function level(f) {
  if (f.endsWith('.yaml')) return '흐름';
  // 화면을 그리지 않고 함수만 부르는 시험 — 확장자로는 가려지지 않아 적어 둔다
  if (/(authGuard|api)\.test\.tsx$/.test(f)) return '단위';
  if (f.endsWith('.tsx')) return '화면';
  if (/IntegrationTest|RaceTest|MySqlTest|\/integration\/|_integration\.py/.test(f)) return '통합';
  return '단위';
}

// «실패 흐름» — 거절·오류를 확인하는 듯한 표현이 있는지만 본다. 그 기능의 실패를 확인하는지는 보지 못한다
const FAILS = /is(BadRequest|Unauthorized|Forbidden|NotFound|Conflict|ServiceUnavailable|TooManyRequests)|assertThrows|assertThatThrownBy|mockReject|pytest\.raises|assert\.(throws|rejects)|실패|거절|status:\s*[45]\d\d/;

const controllers = tracked.filter((f) => /src\/main\/java\/.*Controller\.java$/.test(f))
  .map((f) => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]);

/** 화면 파일과, API 경로의 첫 마디를 받는 컨트롤러. */
function codeFiles(u) {
  const out = new Set();
  const screen = String(u.screen ?? '');
  for (const m of screen.matchAll(/(?:app|components|stores|services|lib)\/[\w()[\]/.-]+?\.tsx?/g)) out.add(`frontend/${m[0]}`);
  if (screen.startsWith('admin-web')) for (const m of screen.matchAll(/\w+\.tsx/g)) out.add(`admin-web/src/pages/${m[0]}`);
  for (const api of u.api ?? []) {
    const m = api.match(/^[A-Z]+ (\/(?:admin\/)?[\w-]+)/);
    if (!m) continue;
    for (const [f, src] of controllers) {
      if (new RegExp(`Mapping\\([^)]*"(?:/api/v1)?${m[1]}["/]`).test(src)) out.add(f);
    }
  }
  return [...out].filter((f) => tracked.includes(f));
}

function commits(list) {
  if (!list.length) return '—';
  return execFileSync('git', ['log', '--format=%h', '--', ...list.map((f) => `:(literal)${f}`)], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter(Boolean).length;
}

const ORDER = { 상: 0, 중: 1, 하: 2 };
const rows = UC.map((u) => {
  const fs_ = files[u.id];
  const n = Object.fromEntries(['단위', '통합', '화면', '흐름'].map((k) => [k, fs_.filter((f) => level(f) === k).length]));
  const appScreen = codeFiles(u).some((f) => /^(frontend|admin-web)\//.test(f));
  const noFail = !fs_.some((f) => FAILS.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  return { u, n, fs_, risk: RISK[u.id], count: commits(codeFiles(u)), noScreen: appScreen && !n['화면'] && !n['흐름'], noFail };
});
rows.sort((a, b) => ORDER[a.risk[0]] - ORDER[b.risk[0]] || (Number(b.count) || 0) - (Number(a.count) || 0));

const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
const cell = (v) => v || '·';
const list = (f) => (f.length ? f.map((r) => `${r.u.id} ${r.u.name}`).join(', ') : '없음');
const md = `# 유스케이스를 지키는 시험(#1461)

\`node docs/usecase/check-tests.mjs --write\` 가 만든 표다. 직접 고치지 말고 [catalog.mjs](catalog.mjs) 의 \`RISK\`·\`TESTS\`·\`MANUAL\` 을 고친 뒤 다시 만든다.
커밋 수는 ${head} 기준이다.

- **위험**: 고장 났을 때의 영향. Claude 가 매겼다(사용자 미확정).
- **커밋**: 그 기능의 화면 파일과 컨트롤러를 바꾼 커밋 수. 여러 기능이 한 파일을 쓰면 같은 수가 나온다.
- **단위·통합·화면·흐름**: 연결한 시험 파일 수. 화면은 가짜 서버를 붙인 화면 시험, 흐름은 에뮬레이터(Maestro)다.
- **사람**: 실제 기기에서 사람이 봐야만 아는 것.
- 시험이 연결돼 있다고 지켜진다는 뜻은 아니다. 코드를 일부러 틀리게 바꿔 보는 확인은 #1362 에서 한다.

## 빈 곳

- 시험이 하나도 없음: ${list(rows.filter((r) => !r.fs_.length))}
- 화면이 있는데 화면·흐름 시험이 없음 (위험 상): ${list(rows.filter((r) => r.noScreen && r.risk[0] === '상'))}
- 화면이 있는데 화면·흐름 시험이 없음 (위험 중): ${list(rows.filter((r) => r.noScreen && r.risk[0] === '중'))}
- 연결한 시험에서 실패 흐름을 찾지 못함: ${list(rows.filter((r) => r.fs_.length && r.noFail))}
  (파일 안의 거절·오류 표현으로만 본 것이라, 있다고 나와도 그 기능의 실패를 확인한다는 뜻은 아니다)

## 전체

| 번호 | 이름 | 위험 | 이유 | 커밋 | 단위 | 통합 | 화면 | 흐름 | 사람 |
|---|---|---|---|---:|---:|---:|---:|---:|---|
${rows.map((r) => `| ${r.u.id} | ${r.u.name} | ${r.risk[0]} | ${r.risk[1]} | ${r.count} | ${cell(r.n['단위'])} | ${cell(r.n['통합'])} | ${cell(r.n['화면'])} | ${cell(r.n['흐름'])} | ${MANUAL[r.u.id] ?? ''} |`).join('\n')}
`;
fs.writeFileSync(path.join(DIR, 'test-map.md'), md);
console.log('test-map.md 를 만들었습니다');
