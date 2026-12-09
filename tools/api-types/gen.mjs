// api/openapi.json → 앱(frontend/types/api.gen.ts)·관리자 웹(admin-web/src/api.gen.ts) 타입.
//
//   npm run gen     — 다시 만든다
//   npm run check   — 다시 만든 결과가 커밋된 파일과 다르면 실패한다(CI)
//
// 기준 파일 api/openapi.json 은 백엔드 시험 OpenApiContractTest 가 지킨다. 손으로 고치지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import openapiTS, { astToString } from 'openapi-typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const spec = path.join(root, 'api', 'openapi.json');
const targets = [path.join(root, 'frontend', 'types', 'api.gen.ts'), path.join(root, 'admin-web', 'src', 'api.gen.ts')];
const check = process.argv.includes('--check');

const header =
  '// 자동 생성 파일 — 손으로 고치지 않는다. 원본: api/openapi.json (백엔드 OpenApiContractTest 가 지킨다)\n' +
  '// 다시 만들기: cd tools/api-types && npm ci && npm run gen\n\n';

const ast = await openapiTS(pathToFileURL(spec));
const lf = (s) => s.replace(/\r\n/g, '\n');
const out = header + lf(astToString(ast));

let stale = [];
for (const t of targets) {
  const rel = path.relative(root, t).split(path.sep).join('/');
  if (check) {
    const cur = fs.existsSync(t) ? lf(fs.readFileSync(t, 'utf8')) : null;
    if (cur !== out) stale.push(rel);
  } else {
    fs.writeFileSync(t, out);
    console.log(`wrote ${rel}`);
  }
}
if (stale.length) {
  console.error(`::error::API 타입이 api/openapi.json 과 다르다: ${stale.join(', ')}`);
  console.error('cd tools/api-types && npm ci && npm run gen 으로 다시 만들어 같은 PR 에 넣는다.');
  process.exit(1);
}
if (check) console.log('API 타입이 api/openapi.json 과 같다');
