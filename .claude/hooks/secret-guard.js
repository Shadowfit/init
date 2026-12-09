#!/usr/bin/env node
// PreToolUse 가드(Bash·PowerShell) — 비밀 값이 Claude 의 문맥이나 커밋으로 새는 명령을 막는다.
//
// 왜: 저장소 이력에 .env 평문(2026-04-12, INTERNAL_API_TOKEN·JWT_SECRET)이 남은 적이 있고, 운영 값과
// 같은지 아직 확인하지 못했다(docs/decisions/attack-surface-review-2026-12-09.md §8-1). 비밀 파일은
// .gitignore 로 이미 빠져 있다 — 남은 길은 (1) Claude 가 셸로 읽어서 문맥·로그에 남기는 것,
// (2) `git add -f` 로 무시 규칙을 넘는 것, (3) 운영 비밀을 복호화해 출력하는 것이다.
// Read·Grep 도구 쪽은 .claude/settings.json 의 permissions.deny 가 맡는다 — 이 훅은 셸 쪽이다.
//
// 막는 것(deny):
//   1. 파일 내용을 출력하는 명령(cat·type·Get-Content·grep·sed…)이 비밀 파일을 가리킨다
//   2. `git add -f/--force` 가 비밀 파일을 가리킨다
//   3. `docker compose config`(-q 없이) — .env 값을 풀어서 출력한다
//   4. `aws ssm get-parameter(s|s-by-path)` + `--with-decryption`, `aws secretsmanager get-secret-value`
//   5. `terraform apply`·`destroy` — 운영 인프라 변경은 사용자가 직접 한다(plan 은 허용)
// 비밀 파일: .env·.env.<무엇>(.example·.sample·.template 제외), terraform.tfvars, *.tfstate(.backup),
//   *.pem, *.key, application-local.properties
//
// 사용자가 직접 하는 것은 막지 않는다 — Claude 의 도구 호출만 본다. 파싱 실패는 막지 않는다(fail open).

let input = '';
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
  try {
    run(JSON.parse(input));
  } catch {
    process.exit(0);
  }
});

const READERS = new Set([
  'cat', 'tac', 'type', 'more', 'less', 'head', 'tail', 'bat', 'nl', 'strings', 'xxd', 'od', 'hexdump',
  'grep', 'egrep', 'fgrep', 'rg', 'ag', 'findstr', 'sed', 'awk', 'cut', 'sort', 'uniq', 'diff', 'jq',
  'get-content', 'gc', 'select-string', 'sls', 'format-hex', 'base64', 'openssl', 'cp', 'copy', 'copy-item',
  'mv', 'scp', 'curl', 'source', '.', 'node', 'python', 'python3', 'py',
]);

function isSecretFile(token) {
  const t = token.replace(/^['"]|['"]$/g, '').replace(/^[<>]+/, '');
  if (!t || t.startsWith('-')) return false;
  const base = t.split(/[\\/]/).pop();
  if (/^\.env$/i.test(base)) return true;
  if (/^\.env\.(.+)$/i.test(base)) return !/^\.env\.(example|sample|template)$/i.test(base);
  if (/^terraform\.tfvars$/i.test(base)) return true;
  if (/\.tfstate(\.backup)?$/i.test(base)) return true;
  if (/\.(pem|key)$/i.test(base)) return true;
  if (/^application-local\.properties$/i.test(base)) return true;
  return false;
}

function run(payload) {
  const command = payload && payload.tool_input && payload.tool_input.command;
  if (typeof command !== 'string' || !command.trim()) return;

  const reasons = [];
  // heredoc 본문(커밋 메시지·PR 본문 등)은 명령이 아니다 — 거기 적힌 «cat .env» 같은 글을 오탐하지 않게 뺀다.
  const body = command.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g, '<<HEREDOC');
  // 파이프·체인·줄 단위로 나눠 각각 본다(`cat .env | grep X`, `a && b`).
  const segments = body.split(/&&|\|\||[;|\n]/).map((s) => s.trim()).filter(Boolean);

  for (const seg of segments) {
    const tokens = seg.split(/\s+/).filter(Boolean);
    // `sudo`·`env X=1`·`command` 같은 앞머리는 건너뛰고 실제 명령을 찾는다.
    let i = 0;
    while (i < tokens.length && (/^(sudo|command|exec|time|nohup)$/.test(tokens[i]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i]))) i++;
    const cmd = (tokens[i] || '').replace(/^.*[\\/]/, '').toLowerCase();
    const args = tokens.slice(i + 1);
    const lower = args.map((a) => a.toLowerCase());
    // grep 류의 첫 인자는 검색어다(`grep -rn "\.env" docs`) — 파일로 보지 않는다.
    let scan = tokens.slice(i + 1);
    if (/^(grep|egrep|fgrep|rg|ag|findstr|select-string|sls)$/.test(cmd) && !lower.some((a) => a === '-e' || a === '-f' || a === '-pattern')) {
      const p = scan.findIndex((a) => !a.startsWith('-'));
      if (p >= 0) scan = scan.filter((_, k) => k !== p);
    }
    const secretArgs = scan.filter(isSecretFile);
    const redirIn = /<\s*\S/.test(seg) && secretArgs.length > 0;

    // 1. 내용 출력
    if (secretArgs.length && (READERS.has(cmd) || redirIn)) {
      reasons.push(`\`${seg}\` — 비밀 파일(${secretArgs.join(', ')}) 내용이 Claude 문맥으로 들어간다. ` +
        '키 이름만 필요하면 `.env.example` 을 보고, 값 확인은 사용자에게 부탁한다(해시 비교 등).');
      continue;
    }

    // 2. git add -f
    if (cmd === 'git' && lower[0] === 'add' && lower.some((a) => a === '-f' || a === '--force' || /^-[a-z]*f[a-z]*$/.test(a)) && secretArgs.length) {
      reasons.push(`\`${seg}\` — .gitignore 를 넘어 비밀 파일을 스테이징한다. 저장소 이력에 남으면 지워도 남는다.`);
      continue;
    }

    // 3. docker compose config
    const isCompose = (cmd === 'docker' && lower[0] === 'compose') || cmd === 'docker-compose';
    if (isCompose && lower.includes('config') && !lower.some((a) => a === '-q' || a === '--quiet')) {
      reasons.push(`\`${seg}\` — .env 의 값을 풀어서 그대로 출력한다. 문법 확인만이면 \`docker compose … config -q\` 를 쓴다.`);
      continue;
    }

    // 4. 운영 비밀 복호화
    if (cmd === 'aws') {
      const svc = lower[0];
      const op = lower[1];
      if (svc === 'ssm' && /^get-parameters?(-by-path)?$/.test(op || '') && lower.includes('--with-decryption')) {
        reasons.push(`\`${seg}\` — 운영 SSM 비밀을 복호화해 출력한다. 값 확인은 사용자가 직접 한다.`);
        continue;
      }
      if (svc === 'secretsmanager' && op === 'get-secret-value') {
        reasons.push(`\`${seg}\` — Secrets Manager 값을 출력한다. 값 확인은 사용자가 직접 한다.`);
        continue;
      }
    }

    // 5. terraform apply/destroy (`terraform -chdir=x apply` 포함)
    if (cmd === 'terraform') {
      const sub = lower.find((a) => !a.startsWith('-'));
      if (sub === 'apply' || sub === 'destroy') {
        reasons.push(`\`${seg}\` — 운영 인프라를 바꾼다. \`terraform plan\` 결과를 보여 주고 apply 는 사용자가 직접 한다.`);
        continue;
      }
    }
  }

  if (!reasons.length) return;
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `비밀 보호(.claude/hooks/secret-guard.js): ${reasons.join('; ')}`,
    },
  }));
}
