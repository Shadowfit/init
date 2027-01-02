const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { OUT, NATIVE, directDependencies } = require('../scripts/gen-licenses.cjs');

const { packages, texts } = JSON.parse(fs.readFileSync(OUT, 'utf8'));

test('직접 쓰는 패키지가 모두 오픈소스 라이선스 화면에 있다', () => {
  const names = new Set(packages.map((p) => p.name));
  const missing = [...directDependencies(), ...NATIVE.map((n) => n.name)].filter((d) => !names.has(d));
  assert.deepStrictEqual(missing, [], '빠졌으면 scripts/gen-licenses.cjs 머리말대로 다시 만든다');
});

test('항목마다 저작권 표시나 라이선스 원문이 있다', () => {
  for (const p of packages) {
    assert.ok(p.license, p.name);
    assert.ok(p.text === null ? p.copyright : texts[p.text], p.name);
  }
});
