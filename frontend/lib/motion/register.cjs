/* .ts·.tsx 파일을 require 할 수 있게 하는 훅 (테스트·점검 스크립트용).
 *
 * TypeScript 7 부터 `typescript` 패키지가 JS 컴파일러 API(transpileModule)를 내보내지 않는다(네이티브 tsc 만 남음).
 * 그래서 변환은 Babel 로 한다 — 타입만 지우고 ESM → CommonJS 로 바꾼다. 타입 검사는 CI 의 `tsc --noEmit` 몫이다. */
const fs = require('fs');
const babel = require('@babel/core');

function hook(isTsx) {
  return (module, filename) => {
    const { code } = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
      filename,
      babelrc: false,
      configFile: false,
      sourceMaps: 'inline',
      presets: [['@babel/preset-typescript', { isTSX: isTsx, allExtensions: true }]],
      plugins: [
        ...(isTsx ? [['@babel/plugin-transform-react-jsx', { runtime: 'automatic' }]] : []),
        '@babel/plugin-transform-modules-commonjs',
      ],
    });
    module._compile(code, filename);
  };
}

// RN 이 늘 넣어 주는 전역. node 에는 없어서 utils/devLog 를 거치는 코드가 ReferenceError 를 던진다.
globalThis.__DEV__ ??= false;

require.extensions['.ts'] = hook(false);
require.extensions['.tsx'] = hook(true);
