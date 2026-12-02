/* sentryScrub 시험 — 폰·서버 없이 node 로 돈다:  node utils/sentryScrub.test.cjs
 * (utils/offline.test.cjs 와 같은 방식 — typescript 를 require 훅으로 건다.) */
const assert = require('assert/strict');
require('../lib/motion/register.cjs');
const { redactString, redactUrl, scrubBreadcrumb, scrubEvent } = require('./sentryScrub');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e.message}`); }
}

const PHOTO = '/9j/' + 'A'.repeat(4000); // base64 JPEG 머리 + 본문
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcdefgh';

console.log('redactString');
test('이메일을 지운다', () => assert.equal(redactString('user kim@test.local 실패'), 'user [이메일 제거] 실패'));
test('JWT 를 지운다', () => assert.equal(redactString(`token=${JWT}`), 'token=[토큰 제거]'));
test('Bearer 토큰을 지운다', () => assert.equal(redactString('Authorization: Bearer abc.def-123'), 'Authorization: Bearer [토큰 제거]'));
test('긴 base64(사진)를 지운다', () => assert.equal(redactString(`image=${PHOTO}`), 'image=[base64 제거]'));
test('data URI 도 통째로', () => assert.equal(redactString(`data:image/jpeg;base64,${PHOTO}`), '[base64 제거]'));
test('짧은 식별자·일반 문장은 건드리지 않는다', () =>
  assert.equal(redactString('TypeError: undefined is not a function (session 42)'), 'TypeError: undefined is not a function (session 42)'));

console.log('redactUrl');
test('쿼리·조각을 뗀다', () => assert.equal(redactUrl('https://api.x/sessions/7?token=abc#x'), 'https://api.x/sessions/7'));
test('경로의 이메일을 지운다', () =>
  assert.equal(redactUrl('https://api.x/member/onboarding/kim@test.local'), 'https://api.x/member/onboarding/[이메일 제거]'));

console.log('scrubBreadcrumb');
test('콘솔 빵부스러기는 버린다', () => assert.equal(scrubBreadcrumb({ category: 'console', message: 'res body ...' }), null));
test('HTTP 는 메서드·상태·경로만 남긴다', () => {
  const out = scrubBreadcrumb({
    category: 'xhr',
    data: { method: 'POST', status_code: 200, url: 'https://ai.x/api/v1/pose?k=1', request_body: PHOTO, response_body_size: 9 },
  });
  assert.deepEqual(out.data, { method: 'POST', status_code: 200, url: 'https://ai.x/api/v1/pose' });
});
test('그 밖의 빵부스러기는 문자열만 지운다', () => {
  const out = scrubBreadcrumb({ category: 'navigation', data: { to: '/member/onboarding/kim@test.local' } });
  assert.equal(out.data.to, '/member/onboarding/[이메일 제거]');
});
test('null 은 그대로', () => assert.equal(scrubBreadcrumb(null), null));

console.log('scrubEvent');
const EVENT = {
  message: `로그인 실패 kim@test.local`,
  user: { id: '12', email: 'kim@test.local', ip_address: '1.2.3.4' },
  request: {
    method: 'POST',
    url: 'https://ai.x/api/v1/pose?session=7',
    data: { image: PHOTO },
    headers: { Authorization: `Bearer ${JWT}` },
    cookies: { s: 'x' },
    query_string: 'session=7',
  },
  exception: { values: [{ type: 'Error', value: `bad token ${JWT}`, stacktrace: { frames: [{ filename: 'app/(tabs)/exercise.tsx', lineno: 10 }] } }] },
  breadcrumbs: [
    { category: 'console', message: 'debug' },
    { category: 'fetch', data: { method: 'GET', status_code: 500, url: 'https://api.x/member/onboarding/kim@test.local' } },
  ],
  contexts: { device: { model: 'Pixel 8' }, os: { name: 'Android' } },
};
const out = scrubEvent(EVENT);
test('user 를 통째로 지운다', () => assert.equal('user' in out, false));
test('요청은 메서드·경로만 남는다(본문·헤더·쿠키·쿼리 없음)', () =>
  assert.deepEqual(out.request, { method: 'POST', url: 'https://ai.x/api/v1/pose' }));
test('메시지·예외 값의 이메일·토큰을 지운다', () => {
  assert.equal(out.message, '로그인 실패 [이메일 제거]');
  assert.equal(out.exception.values[0].value, 'bad token [토큰 제거]');
});
test('스택(파일·줄)과 기기 정보는 남긴다', () => {
  assert.deepEqual(out.exception.values[0].stacktrace.frames[0], { filename: 'app/(tabs)/exercise.tsx', lineno: 10 });
  assert.equal(out.contexts.device.model, 'Pixel 8');
});
test('콘솔 빵부스러기는 빠지고 HTTP 경로의 이메일은 지워진다', () => {
  assert.equal(out.breadcrumbs.length, 1);
  assert.equal(out.breadcrumbs[0].data.url, 'https://api.x/member/onboarding/[이메일 제거]');
});
test('원본 이벤트는 바뀌지 않는다', () => assert.equal(EVENT.user.email, 'kim@test.local'));
test('어디에도 사진·이메일·토큰이 남지 않는다', () => {
  const json = JSON.stringify(out);
  assert.equal(json.includes('kim@test.local'), false);
  assert.equal(json.includes(JWT), false);
  assert.equal(json.includes('AAAAAAAAAA'), false);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
