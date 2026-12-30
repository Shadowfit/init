const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { generate, OUT } = require('../scripts/gen-legal.cjs');

test('앱에 실은 약관 초안이 docs/legal 과 같다', () => {
  // 어긋나면 `node scripts/gen-legal.cjs` 를 돌린다.
  assert.strictEqual(fs.readFileSync(OUT, 'utf8').replaceAll('\r\n', '\n'), generate());
});
