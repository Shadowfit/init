// 주소 타입(.expo/types/router.d.ts)은 `expo start` 가 만든다. CI 의 tsc 는 서버를 띄우지 않으므로 여기서 만든다(#1418).
// 이 파일이 없으면 주소 타입이 아무 문자열이나 받아, 없는 주소를 적어도 타입 검사가 통과한다.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
process.env.EXPO_ROUTER_APP_ROOT = path.join(root, 'app');
const typedRoutes = require('@expo/router-server/build/typed-routes');

const out = path.join(root, '.expo', 'types');
fs.mkdirSync(out, { recursive: true });
typedRoutes.regenerateDeclarations(out);
// 만들기는 뒤로 미뤄져(debounce) 돈다 — 파일이 생겼는지는 프로세스가 끝날 때 본다.
process.on('exit', (code) => {
  if (code === 0 && !fs.existsSync(path.join(out, 'router.d.ts'))) {
    console.error('router.d.ts 가 만들어지지 않았다');
    process.exitCode = 1;
  }
});
