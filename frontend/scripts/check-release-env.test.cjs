/* validateReleaseEnv 시험 — 폰·서버 없이 node 로 돈다:  node scripts/check-release-env.test.cjs */
const assert = require('assert/strict');
const { validateReleaseEnv } = require('./check-release-env.cjs');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e.message}`); }
}

const GOOD = {
  EXPO_PUBLIC_API_BASE_URL: 'https://api.example.com',
  EXPO_PUBLIC_AI_BASE_URL: 'https://ai.example.com/api/v1',
  EXPO_PUBLIC_TERMS_URL: 'https://example.com/terms',
  EXPO_PUBLIC_PRIVACY_URL: 'https://example.com/privacy',
  EXPO_PUBLIC_SENTRY_DSN: 'https://key@o1.ingest.sentry.io/1',
  EXPO_PUBLIC_SUPPORT_EMAIL: 'help@example.com',
};

console.log('validateReleaseEnv');
test('모두 있으면 production 통과(오류 0·주의 0)', () => {
  assert.deepEqual(validateReleaseEnv(GOOD, 'production'), { errors: [], warnings: [] });
});
test('preview 도 같은 기준이다', () => assert.equal(validateReleaseEnv({}, 'preview').errors.length > 0, true));
test('development 는 검사하지 않는다(빈 환경도 통과)', () => {
  assert.deepEqual(validateReleaseEnv({}, 'development'), { errors: [], warnings: [] });
});
test('프로파일이 없으면 검사하지 않는다', () => assert.deepEqual(validateReleaseEnv({}, ''), { errors: [], warnings: [] }));
test('전부 비면 필수 4개가 오류다(API·AI 주소, 약관·처리방침)', () => assert.equal(validateReleaseEnv({}, 'production').errors.length, 4));
test('Sentry DSN 이 없으면 production 은 주의 1개(오류 아님), preview 는 조용하다', () => {
  const { EXPO_PUBLIC_SENTRY_DSN, ...noDsn } = GOOD;
  const prod = validateReleaseEnv(noDsn, 'production');
  assert.equal(prod.errors.length, 0);
  assert.equal(prod.warnings.length, 1);
  assert.match(prod.warnings[0], /EXPO_PUBLIC_SENTRY_DSN/);
  assert.deepEqual(validateReleaseEnv(noDsn, 'preview'), { errors: [], warnings: [] });
});
test('Sentry DSN 이 https 가 아니면 오류', () => {
  const r = validateReleaseEnv({ ...GOOD, EXPO_PUBLIC_SENTRY_DSN: 'http://key@sentry.local/1' }, 'production');
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /SENTRY_DSN/);
});
test('문의 메일이 없으면 production 은 주의 1개(오류 아님), preview 는 조용하다', () => {
  const { EXPO_PUBLIC_SUPPORT_EMAIL, ...noMail } = GOOD;
  const prod = validateReleaseEnv(noMail, 'production');
  assert.equal(prod.errors.length, 0);
  assert.equal(prod.warnings.length, 1);
  assert.match(prod.warnings[0], /SUPPORT_EMAIL/);
  assert.equal(validateReleaseEnv(noMail, 'preview').warnings.length, 0);
});
test('문의 메일이 메일 주소 모양이 아니면 오류', () => {
  const r = validateReleaseEnv({ ...GOOD, EXPO_PUBLIC_SUPPORT_EMAIL: 'help at example' }, 'production');
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /SUPPORT_EMAIL/);
});
test('http 주소는 거절 — 평문 HTTP', () => {
  const r = validateReleaseEnv({ ...GOOD, EXPO_PUBLIC_API_BASE_URL: 'http://api.example.com' }, 'production');
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /EXPO_PUBLIC_API_BASE_URL/);
});
test('"https://" 만 있는 값(호스트 없음)은 거절', () => {
  assert.equal(validateReleaseEnv({ ...GOOD, EXPO_PUBLIC_AI_BASE_URL: 'https://' }, 'production').errors.length, 1);
});
test('옛 AI 공개 토큰은 필요 없다 — 없어도 통과(B-4: AI 인증은 세션으로 한다)', () => {
  assert.equal('EXPO_PUBLIC_AI_PUBLIC_TOKEN' in GOOD, false);
  assert.deepEqual(validateReleaseEnv(GOOD, 'production'), { errors: [], warnings: [] });
});
test('옛 AI 공개 토큰이 남아 있으면 주의(오류 아님) — 번들에 쓸모없는 값이 들어간다', () => {
  for (const v of ['abc123', ' abc123', 'REPLACE_WITH_SAME_VALUE_AS_ROOT_AI_PUBLIC_TOKEN']) {
    const r = validateReleaseEnv({ ...GOOD, EXPO_PUBLIC_AI_PUBLIC_TOKEN: v }, 'production');
    assert.equal(r.errors.length, 0, v);
    assert.equal(r.warnings.length, 1, v);
    assert.match(r.warnings[0], /EXPO_PUBLIC_AI_PUBLIC_TOKEN/);
  }
});
test('공백만 있는 값은 없는 것과 같다', () => {
  assert.deepEqual(validateReleaseEnv({ ...GOOD, EXPO_PUBLIC_AI_PUBLIC_TOKEN: '   ' }, 'production'), { errors: [], warnings: [] });
});
test('앞뒤 공백이 있는 주소는 거절 — 런타임은 원본 값에 정규식을 적용한다', () => {
  for (const key of ['EXPO_PUBLIC_API_BASE_URL', 'EXPO_PUBLIC_AI_BASE_URL']) {
    for (const padded of [' https://x.example.com/api/v1', 'https://x.example.com/api/v1 ', '\thttps://x.example.com/api/v1\n']) {
      const r = validateReleaseEnv({ ...GOOD, [key]: padded }, 'production');
      assert.equal(r.errors.length, 1, `${key}=${JSON.stringify(padded)}`);
      assert.match(r.errors[0], /공백/);
    }
  }
});
test('공백 없는 정상 주소는 그대로 통과한다(위 거절이 정상 값을 막지 않는다)', () => {
  assert.deepEqual(validateReleaseEnv(GOOD, 'production'), { errors: [], warnings: [] });
});
test('약관 주소가 없으면 오류', () => {
  const rest = { ...GOOD };
  delete rest.EXPO_PUBLIC_TERMS_URL;
  assert.equal(validateReleaseEnv(rest, 'production').errors.length, 1);
});
test('개발용 값이 켜져 있으면 오류(Metro 프록시·캡처 모드·포트)', () => {
  const r = validateReleaseEnv(
    { ...GOOD, EXPO_PUBLIC_API_VIA_METRO: '1', EXPO_PUBLIC_FAST_CAPTURE: '1', EXPO_PUBLIC_AI_PORT: '18000' },
    'production',
  );
  assert.equal(r.errors.length, 3);
});
test('AI 주소가 /api/v1 로 끝나지 않으면 오류가 아니라 주의', () => {
  const r = validateReleaseEnv({ ...GOOD, EXPO_PUBLIC_AI_BASE_URL: 'https://ai.example.com' }, 'production');
  assert.equal(r.errors.length, 0);
  assert.equal(r.warnings.length, 1);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
