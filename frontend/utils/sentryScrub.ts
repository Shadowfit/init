/**
 * Sentry 로 나가기 전에 개인정보·민감값을 지운다(문서 38 A8, 2026-12-02 결정: «익명 에러만»).
 *
 * React Native 를 import 하지 않는 순수 함수라 node 로 바로 시험된다(`node utils/sentryScrub.test.cjs`).
 * Sentry 의 타입도 import 하지 않는다 — 이벤트를 «문자열이 들어 있을 수 있는 트리» 로만 다룬다.
 *
 * 무엇을 지우나
 * - **사용자**: `user` 필드 전부. 회원 번호도 안 보낸다(결정 — 처리방침의 위탁 항목을 «에러 정보» 로 한정).
 * - **요청**: 본문·헤더·쿠키·쿼리. 운동 프레임(base64 사진)과 인증 토큰이 여기 실린다.
 * - **콘솔 빵부스러기**: 통째로. 개발 로그가 서버 응답 본문을 찍는 자리가 있었다(문서 38 F3).
 * - **문자열 어디에 있든**: 이메일, JWT·Bearer 토큰, 긴 base64(사진). URL 경로에 이메일이 들어가는 API 가 있다
 *   (`/member/onboarding/{email}`).
 *
 * 남기는 것: 에러 종류·메시지(위 패턴을 지운 뒤)·스택, 기기·OS·앱 버전, 요청의 메서드·상태 코드·경로.
 */

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// JWT(헤더.페이로드.서명) — 헤더가 base64url 로 «{"» 이면 eyJ 로 시작한다.
const JWT = /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const BEARER = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi;
// 운동 프레임은 base64 JPEG(수십 KB). 짧은 식별자는 건드리지 않게 200자 이상만 본다.
const LONG_BASE64 = /(?:data:[a-z/+.-]+;base64,)?[A-Za-z0-9+/]{200,}={0,2}/g;

/** 문자열 하나에서 민감 패턴을 지운다. */
export function redactString(s: string): string {
  return s
    .replace(LONG_BASE64, '[base64 제거]')
    .replace(JWT, '[토큰 제거]')
    .replace(BEARER, 'Bearer [토큰 제거]')
    .replace(EMAIL, '[이메일 제거]');
}

/** URL 에서 쿼리·조각을 떼고 경로의 민감 패턴을 지운다. */
export function redactUrl(url: string): string {
  const cut = url.split(/[?#]/, 1)[0];
  return redactString(cut);
}

const MAX_DEPTH = 12;

/** 객체·배열을 따라가며 문자열을 전부 redactString 한다. 원본을 고치지 않고 새 값을 돌려준다. */
export function deepRedact<T>(value: T, depth = 0): T {
  if (depth > MAX_DEPTH) return value;
  if (typeof value === 'string') return redactString(value) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => deepRedact(v, depth + 1)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = deepRedact(v, depth + 1);
    return out as T;
  }
  return value;
}

// Sentry 의 Breadcrumb·Event 는 인터페이스라 Record<string, unknown> 에 안 들어간다.
// oxlint-disable-next-line typescript/no-explicit-any
type Dict = Record<string, any>;

const HTTP_CATEGORIES = new Set(['xhr', 'fetch', 'http']);

/**
 * 빵부스러기 하나. 콘솔은 버리고(null), HTTP 는 메서드·상태·경로만 남긴다.
 * Sentry 의 `beforeBreadcrumb` 에 그대로 넣는다(null 을 돌려주면 버린다).
 */
export function scrubBreadcrumb<B extends Dict | null | undefined>(crumb: B): B | null {
  if (!crumb) return crumb;
  if (crumb.category === 'console') return null;
  if (HTTP_CATEGORIES.has(crumb.category)) {
    const d = (crumb.data ?? {}) as Dict;
    const data: Dict = {};
    if (typeof d.method === 'string') data.method = d.method;
    if (typeof d.status_code === 'number') data.status_code = d.status_code;
    if (typeof d.url === 'string') data.url = redactUrl(d.url);
    return { ...crumb, message: crumb.message ? redactString(String(crumb.message)) : crumb.message, data } as B;
  }
  return deepRedact(crumb);
}

/**
 * 이벤트 하나. Sentry 의 `beforeSend` 에 그대로 넣는다.
 */
export function scrubEvent<E extends Dict | null | undefined>(event: E): E {
  if (!event) return event;
  const e: Dict = { ...event };
  delete e.user;
  if (e.request) {
    const r: Dict = {};
    if (typeof e.request.method === 'string') r.method = e.request.method;
    if (typeof e.request.url === 'string') r.url = redactUrl(e.request.url);
    e.request = r; // data·headers·cookies·query_string 은 버린다
  }
  if (Array.isArray(e.breadcrumbs)) {
    e.breadcrumbs = e.breadcrumbs.map((b: Dict) => scrubBreadcrumb(b)).filter(Boolean);
  }
  return deepRedact(e) as E;
}
