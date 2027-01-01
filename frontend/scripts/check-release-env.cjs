/* 릴리스 빌드(preview·production)에 필요한 EXPO_PUBLIC_* 가 들어 있는지 빌드 단계에서 확인한다.
 *
 * 왜 필요한가 — 이 값들이 없으면 앱은 **에러 없이** 뜬다(frontend/.env.example 맨 위 경고). 카메라도 켜지고 화면도 정상인데
 * 서버 주소가 비어 있거나 AI 토큰이 없어 실시간 분석만 조용히 안 돈다. 베타 사용자에게 나간 뒤에야 알게 되는 실패라, 빌드에서 끊는다.
 *
 * 쓰는 곳:
 *  - EAS Build 가 npm install 뒤에 `eas-build-post-install` 훅(package.json)으로 부른다. 프로파일은 EAS_BUILD_PROFILE 로 온다.
 *    development(dev client)는 로컬 서버를 쓰므로 검사하지 않고 preview·production 만 본다.
 *  - 손으로:  EAS_BUILD_PROFILE=production EXPO_PUBLIC_API_BASE_URL=https://… node scripts/check-release-env.cjs
 *
 * ⚠️ EAS 가 이 훅을 실제로 부르는지는 이 저장소에서 EAS 빌드를 돌려 본 적이 없어 **확인하지 못했다**(계정·프로젝트가 아직 없다).
 *    훅 이름은 EAS 문서의 npm 훅 규칙을 따랐다. 첫 빌드 로그에서 «릴리스 설정 점검» 줄이 보이는지 꼭 확인할 것.
 */
const CHECKED_PROFILES = new Set(['preview', 'production']);

// 릴리스에 있으면 안 되는 개발·시험용 값 — 켜진 채 나가면 실서버 대신 개발 프록시를 쓰거나 시험 모드로 동작한다.
const FORBIDDEN = {
  EXPO_PUBLIC_API_VIA_METRO: 'Metro 개발 프록시 경유 — 릴리스에는 Metro 가 없다',
  EXPO_PUBLIC_FAST_CAPTURE: '프레임 캡처 시험 모드',
  EXPO_PUBLIC_BACKEND_PORT: '개발용 포트 지정(격리 스택용)',
  EXPO_PUBLIC_AI_PORT: '개발용 포트 지정(격리 스택용)',
  EXPO_PUBLIC_E2E: '화면 흐름 시험(Maestro) 모드 — 경고 상자를 숨긴다',
  E2E_ANDROID_PACKAGE: '화면 흐름 시험용 패키지 이름(com.shadowfit.e2e) — 이 값이 ANDROID_PACKAGE 보다 앞선다',
};

// 스토어 식별자 모양 — 역도메인(점으로 나뉜 두 칸 이상, 각 칸은 글자로 시작). Android 는 밑줄을 받고 iOS 는 하이픈을 받는다 —
// 둘 다 받는 넓은 규칙으로 «분명히 틀린 값» 만 거른다. 시험용 값은 따로 막는다.
const STORE_ID = /^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z][A-Za-z0-9_-]*)+$/;
const TEST_IDS = new Set(['com.shadowfit.e2e', 'com.shadowfit.simulator']);

/** @returns {{errors: string[], warnings: string[]}} 프로파일이 검사 대상이 아니면 둘 다 빈 배열. */
function validateReleaseEnv(env, profile) {
  const errors = [];
  const warnings = [];
  if (!CHECKED_PROFILES.has(profile)) return { errors, warnings };

  // 앞뒤 공백이 있는 값은 «비어 있지 않다» 로 승인하지 않고 따로 거절한다 — 앱 런타임(api.ts·aiService.ts)은 **원본 값**에
  // 정규식을 적용하므로 ' https://…' 는 여기서 trim 해 통과시키면 릴리스에서 모든 요청이 설정 오류로 실패한다.
  const padded = new Set();
  const get = (k) => {
    const raw = env[k] ?? '';
    if (raw !== raw.trim() && raw.trim() !== '') padded.add(k);
    return raw.trim();
  };

  // 서버 주소 둘 — 릴리스는 https 만 받는다(api.ts·aiService.ts 가 같은 규칙으로 거절한다. 거기서 거절하면 앱이 «설정 오류» 로만 뜬다).
  for (const key of ['EXPO_PUBLIC_API_BASE_URL', 'EXPO_PUBLIC_AI_BASE_URL']) {
    const v = get(key);
    if (!v) errors.push(`${key} 가 비어 있다 — 릴리스는 https 주소를 빌드에 주입해야 한다`);
    else if (!/^https:\/\/[^/\s?#]+/.test(v)) errors.push(`${key} 가 올바른 https 주소가 아니다(=${v}) — 평문 HTTP 는 앱에서 차단된다`);
  }
  const ai = get('EXPO_PUBLIC_AI_BASE_URL');
  if (ai.startsWith('https://') && !/\/api\/v1\/?$/.test(ai)) {
    warnings.push(`EXPO_PUBLIC_AI_BASE_URL 이 /api/v1 로 끝나지 않는다(=${ai}) — 예시는 .env.example 의 http://…:8000/api/v1 모양이다. 의도한 것이 맞는지 확인`);
  }

  // 옛 AI 공개 토큰 — 이제 쓰지 않는다(B-4). 남아 있으면 그 값이 번들에 들어가 «비밀처럼 보이는 공개값» 이 된다.
  // get() 을 쓰지 않는다 — 쓰지 않는 값의 앞뒤 공백까지 «오류» 로 잡을 이유가 없다.
  if ((env.EXPO_PUBLIC_AI_PUBLIC_TOKEN ?? '').trim()) {
    warnings.push('EXPO_PUBLIC_AI_PUBLIC_TOKEN 이 남아 있다 — 앱은 더 이상 이 값을 쓰지 않는다(AI 인증은 세션으로 한다). 빌드 환경에서 지울 것');
  }

  // 약관·처리방침 주소 — 비어 있으면 동의 화면의 «보기» 가 «문서가 아직 게시되지 않았어요» 만 보여 준다. 동의가 의미가 없어진다.
  for (const key of ['EXPO_PUBLIC_TERMS_URL', 'EXPO_PUBLIC_PRIVACY_URL']) {
    const v = get(key);
    if (!v) errors.push(`${key} 가 비어 있다 — 동의 화면에서 문서를 볼 수 없다`);
    else if (!/^https?:\/\//.test(v)) errors.push(`${key} 가 http(s) 주소가 아니다(=${v})`);
  }

  // 문의 메일(utils/support.ts) — 스토어 등록·처리방침의 문의 창구. 주소가 아직 정해지지 않아 비어 있으면 «주의» 만(production).
  // 값이 있는데 메일 주소 모양이 아니면 «문의하기» 가 깨진 mailto 를 열므로 «오류».
  const support = get('EXPO_PUBLIC_SUPPORT_EMAIL');
  if (support && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(support)) errors.push(`EXPO_PUBLIC_SUPPORT_EMAIL 이 메일 주소가 아니다(=${support})`);
  else if (!support && profile === 'production') {
    warnings.push('EXPO_PUBLIC_SUPPORT_EMAIL 이 비어 있다 — 로그인할 수 없는 사람이 연락할 길이 없다(로그인 화면의 «메일로 문의하기» 가 안 보인다). 문의 메일을 정해 넣을 것');
  }

  // 크래시 리포팅(A8) — 계정이 생기기 전에도 빌드는 돼야 하므로 비어 있으면 «주의» 만. production 에서만 본다
  // (preview 는 내부 시험용이라 리포팅이 없어도 된다). 값이 있는데 https 가 아니면 SDK 가 못 보내므로 «오류».
  const dsn = get('EXPO_PUBLIC_SENTRY_DSN');
  if (dsn && !/^https:\/\/[^/\s?#]+/.test(dsn)) errors.push(`EXPO_PUBLIC_SENTRY_DSN 이 https 주소가 아니다(=${dsn})`);
  else if (!dsn && profile === 'production') {
    warnings.push('EXPO_PUBLIC_SENTRY_DSN 이 비어 있다 — 크래시가 나도 알 수 없다(lib/sentry.ts). Sentry 프로젝트를 만들고 넣을 것');
  }

  // 스토어 식별자(결정 D-2) — app.config.ts 가 ANDROID_PACKAGE·IOS_BUNDLE_IDENTIFIER 로 읽는다. 없으면 EAS 가 빌드 중에 묻거나
  // 엉뚱한 값으로 서명된다. 한 번 스토어에 올리면 못 바꾼다. EAS_BUILD_PLATFORM 이 있으면 그 플랫폼 것만 본다.
  const platform = (env.EAS_BUILD_PLATFORM ?? '').trim();
  const ids = [['android', 'ANDROID_PACKAGE'], ['ios', 'IOS_BUNDLE_IDENTIFIER']];
  for (const [p, key] of ids) {
    if (platform && platform !== p) continue;
    const v = get(key);
    if (!v) errors.push(`${key} 가 비어 있다 — 스토어 식별자(${p}). 한 번 올리면 못 바꾸니 정해서 넣을 것(docs/20-eas-build-guide.md)`);
    else if (!STORE_ID.test(v)) errors.push(`${key} 가 역도메인 모양이 아니다(=${v}) — 예: com.example.app`);
    else if (TEST_IDS.has(v)) errors.push(`${key} 가 시험용 값이다(=${v})`);
  }

  // 업데이트(expo-updates) — 프로젝트 id 가 없으면 app.config.ts 가 업데이트를 끈 채 빌드한다. 출시 뒤 JS 수정을 못 내보낸다.
  if (!get('EAS_PROJECT_ID')) errors.push('EAS_PROJECT_ID 가 비어 있다 — 업데이트가 꺼진 채 빌드된다(app.config.ts). eas.json 프로파일 env 에 넣을 것');

  // Google Analytics — 스위치와 설정 파일은 같이 있어야 한다. 하나만 있으면 에러 없이 안 보내거나, 쓰지 않는 모듈이 들어간다.
  const ga4 = get('EXPO_PUBLIC_GA4') === '1';
  if (platform !== 'ios' && ga4 !== Boolean(get('GOOGLE_SERVICES_JSON'))) {
    errors.push('EXPO_PUBLIC_GA4=1 과 GOOGLE_SERVICES_JSON 은 둘 다 있거나 둘 다 없어야 한다(constants/features.ts)');
  }
  if (ga4) warnings.push('Google Analytics 가 켜진 빌드다 — 처리방침·동의·스토어 신고를 먼저 고쳤는지 확인(docs/decisions/app-usage-events.md 9절)');

  // 커뮤니티 — 첫 출시 범위에서 뺐다(constants/features.ts, 2026-12-16). 신고·차단·운영 정책 없이 켜진 채 나가면 스토어 UGC 요건에 걸린다.
  if (profile === 'production' && get('EXPO_PUBLIC_FEATURE_COMMUNITY') === '1') {
    errors.push('EXPO_PUBLIC_FEATURE_COMMUNITY=1 — 커뮤니티는 첫 출시에서 뺐다(신고·차단 없이 내보내면 스토어 UGC 요건에 걸린다)');
  }

  for (const [key, why] of Object.entries(FORBIDDEN)) {
    if (get(key)) errors.push(`${key} 가 설정돼 있다 — ${why}. 릴리스에서는 지울 것`);
  }

  for (const key of padded) {
    if (!(key in FORBIDDEN)) errors.push(`${key} 의 앞뒤에 공백이 있다 — 런타임은 원본 값을 그대로 쓰므로 주소·토큰이 깨진다. 공백을 지울 것`);
  }

  return { errors, warnings };
}

module.exports = { validateReleaseEnv, CHECKED_PROFILES };

if (require.main === module) {
  const profile = process.env.EAS_BUILD_PROFILE || '';
  if (!CHECKED_PROFILES.has(profile)) {
    console.log(`[릴리스 설정 점검] 프로파일 '${profile || '(없음)'}' 은 검사 대상이 아니다 — 건너뜀 (대상: ${[...CHECKED_PROFILES].join(', ')})`);
    process.exit(0);
  }
  const { errors, warnings } = validateReleaseEnv(process.env, profile);
  for (const w of warnings) console.warn(`[릴리스 설정 점검] 주의: ${w}`);
  if (errors.length) {
    console.error(`[릴리스 설정 점검] '${profile}' 빌드를 중단한다 — ${errors.length}건:`);
    for (const e of errors) console.error(`  ✗ ${e}`);
    console.error('값은 eas.json 의 프로파일 env 또는 EAS 환경 변수에서 넣는다(docs/20-eas-build-guide.md).');
    process.exit(1);
  }
  console.log(`[릴리스 설정 점검] '${profile}' 통과`);
}
