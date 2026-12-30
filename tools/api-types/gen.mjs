// 저장소의 API 스펙 → 앱·관리자 웹 타입.
//
//   api/openapi.json     (백엔드)  → frontend/types/api.gen.ts, admin-web/src/api.gen.ts
//   api/ai-openapi.json  (AI 서버) → frontend/types/ai.gen.ts
//   api/app-events.json  (앱 이벤트 목록, #1452) → frontend/types/appEvents.gen.ts
//
//   npm run gen     — 다시 만든다
//   npm run check   — 다시 만든 결과가 커밋된 파일과 다르면 실패한다(CI)
//
// 스펙 파일은 서버 쪽 시험이 지킨다. 손으로 고치지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import openapiTS, { astToString } from 'openapi-typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const check = process.argv.includes('--check');

const sources = [
  {
    spec: 'api/openapi.json',
    guard: '백엔드 OpenApiContractTest 가 지킨다',
    targets: ['frontend/types/api.gen.ts', 'admin-web/src/api.gen.ts'],
  },
  {
    spec: 'api/ai-openapi.json',
    guard: 'AI 서버 tests/test_openapi_contract.py 가 지킨다',
    targets: ['frontend/types/ai.gen.ts'],
  },
  {
    spec: 'api/app-events.json',
    guard: '백엔드 AppEventContractTest 가 지킨다',
    targets: ['frontend/types/appEvents.gen.ts'],
    render: () => eventTypes(),
  },
];

const lf = (s) => s.replace(/\r\n/g, '\n');

// 이벤트 목록 → 이름마다 넣을 수 있는 값의 타입. 낱말 목록이면 그 낱말만, exerciseId·sessionId 면 숫자만 된다.
const words = (v) => (v == null ? 'undefined' : Array.isArray(v) ? v.map((w) => `'${w}'`).join(' | ') : 'number');
const eventTypes = () => {
  const { events } = JSON.parse(fs.readFileSync(path.join(root, 'api/app-events.json'), 'utf8'));
  const rows = Object.entries(events).map(([name, e]) => `  ${name}: { value: ${words(e.value)}; detail: ${words(e.detail)} };`);
  return `export interface AppEvents {\n${rows.join('\n')}\n}\n`;
};

let failed = false;
for (const { spec, guard, targets, render } of sources) {
  const header =
    `// 자동 생성 파일 — 손으로 고치지 않는다. 원본: ${spec} (${guard})\n` +
    '// 다시 만들기: cd tools/api-types && npm ci && npm run gen\n\n';
  const out = header + (render ? render() : lf(astToString(await openapiTS(pathToFileURL(path.join(root, spec))))));

  const stale = [];
  for (const rel of targets) {
    const file = path.join(root, rel);
    if (check) {
      const cur = fs.existsSync(file) ? lf(fs.readFileSync(file, 'utf8')) : null;
      if (cur !== out) stale.push(rel);
    } else {
      fs.writeFileSync(file, out);
      console.log(`wrote ${rel}`);
    }
  }
  if (stale.length) {
    failed = true;
    console.error(`::error::API 타입이 ${spec} 과 다르다: ${stale.join(', ')}`);
  } else if (check) {
    console.log(`API 타입이 ${spec} 과 같다`);
  }
}
if (failed) {
  console.error('cd tools/api-types && npm ci && npm run gen 으로 다시 만들어 같은 PR 에 넣는다.');
  process.exit(1);
}
