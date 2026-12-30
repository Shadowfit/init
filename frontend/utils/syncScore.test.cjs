/* 싱크로율의 단계·말이 어디서나 같은지(#1549):  node utils/syncScore.test.cjs */
require('../lib/motion/register.cjs');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { SYNC_LEVEL_LABEL, syncLevel } = require('../constants/sync.ts');

// 경계 점수
for (const [rate, level] of [[100, 'good'], [80, 'good'], [79, 'warn'], [60, 'warn'], [59, 'risk'], [0, 'risk']]) {
  assert.equal(syncLevel(rate), level, `${rate}`);
}
// 보이는 숫자가 같으면 단계도 같다: 79.6 과 80 은 둘 다 «80%»
assert.equal(syncLevel(79.6), 'good');
assert.equal(syncLevel(79.4), 'warn');
// 종목별 기준
assert.equal(syncLevel(70, { good: 70, warn: 50 }), 'good');
assert.equal(syncLevel(49, { good: 70, warn: 50 }), 'risk');

// 관리자 웹도 같은 말
const admin = fs.readFileSync(path.join(__dirname, '..', '..', 'admin-web', 'src', 'format.ts'), 'utf8');
const line = admin.match(/export const syncLabel = .*/)?.[0] ?? '';
assert.deepEqual([...line.matchAll(/'([^']+)'/g)].map((m) => m[1]), [SYNC_LEVEL_LABEL.good, SYNC_LEVEL_LABEL.warn, SYNC_LEVEL_LABEL.risk]);

// 비교 화면의 유사도는 싱크로율이 아니다 — 싱크로율 색을 빌려 쓰지 않는다
const compare = fs.readFileSync(path.join(__dirname, '..', 'app', 'compare', '[id].tsx'), 'utf8');
assert.ok(!/COLORS\.sync(High|Mid|Low)|syncColor/.test(compare), '비교 화면이 싱크로율 색을 쓴다');
console.log('싱크로율 단계·말 통과');
