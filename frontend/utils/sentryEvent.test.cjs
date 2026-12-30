/* Sentry 로 보낼 오류 고르기와 요청 번호(#1421):  node utils/sentryEvent.test.cjs */
require('../lib/motion/register.cjs');
const assert = require('node:assert');
const { isExpectedError, prepareEvent, rememberRequestId } = require('./sentryEvent.ts');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${e.message}`); }
}
const http = (status, id) => ({ isAxiosError: true, response: status ? { status, headers: id ? { 'x-request-id': id } : {} } : undefined });

test('연결 끊김과 로그인 만료는 보내지 않는다', () => {
  assert.equal(isExpectedError(http()), true);
  assert.equal(isExpectedError(http(401)), true);
  assert.equal(prepareEvent({ message: 'x' }, { originalException: http() }), null);
});
test('서버 결함과 코드 오류는 보낸다', () => {
  assert.equal(isExpectedError(http(500)), false);
  assert.equal(isExpectedError(new TypeError('undefined is not a function')), false);
  assert.equal(isExpectedError(undefined), false);
});
test('번호가 없으면 태그를 만들지 않는다', () => {
  assert.deepEqual(prepareEvent({ message: 'x' }).tags, {});
});
test('실패한 요청의 번호를 붙이고 원래 태그는 남긴다', () => {
  const out = prepareEvent({ tags: { screen: 'home' } }, { originalException: http(500, 'abc123def456') });
  assert.deepEqual(out.tags, { screen: 'home', request_id: 'abc123def456' });
});
test('화면이 깨진 오류에는 직전 응답의 번호를 붙인다. 번호 없는 응답이 지우지 않는다', () => {
  rememberRequestId({ 'x-request-id': 'last-0000-1111' });
  rememberRequestId({});
  assert.equal(prepareEvent({}, { originalException: new Error('render') }).tags.last_request_id, 'last-0000-1111');
});
test('번호 모양이 아닌 헤더 값은 내보내지 않는다', () => {
  const out = prepareEvent({}, { originalException: http(500, 'kim@test.local') });
  assert.equal('request_id' in out.tags, false);
});
test('개인정보는 그대로 지운다', () => {
  const out = prepareEvent({ message: 'kim@test.local 실패', user: { id: '12' } });
  assert.equal(out.message, '[이메일 제거] 실패');
  assert.equal('user' in out, false);
});
test('무선 업데이트 번호는 정리 뒤에도 남는다', () => {
  const contexts = { ota_updates: { update_id: '0f1e2d3c-aaaa-bbbb-cccc-0123456789ab' }, app: { app_version: '1.0.0' } };
  assert.deepEqual(prepareEvent({ contexts }).contexts, contexts);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
