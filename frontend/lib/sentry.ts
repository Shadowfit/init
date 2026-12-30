import * as Sentry from '@sentry/react-native';
import { prepareEvent } from '@/utils/sentryEvent';
import { scrubBreadcrumb } from '@/utils/sentryScrub';

/**
 * 크래시·에러 리포팅(문서 38 A8). 2026-12-02 결정: **익명 에러만** 보낸다.
 *
 * - `EXPO_PUBLIC_SENTRY_DSN` 이 없으면 아무것도 하지 않는다 — 계정이 생기기 전 빌드·개발 환경은 그대로 돈다.
 * - 사용자 식별 없음(`sendDefaultPii: false`, `user` 를 지움), 성능 추적 끔(`tracesSampleRate: 0`),
 *   세션 추적 끔(기기별 사용 기록이 남지 않게), **화면 캡처·뷰 계층 첨부 끔** — 운동 화면에는 카메라 영상이 있다.
 * - 나가기 직전에 utils/sentryScrub 가 요청 본문·토큰·이메일·사진(base64)을 지운다.
 * - 연결 끊김·로그인 만료는 보내지 않고, 서버 요청 번호(`request_id`)를 붙인다 — utils/sentryEvent(#1421).
 *   앱 버전·기기·무선 업데이트 번호(`ota_updates`)는 SDK 가 붙인다.
 * - 개발 빌드(`__DEV__`)에서는 보내지 않는다 — 개발 중 에러가 운영 대시보드를 채우지 않게.
 *
 * 처리방침의 위탁·국외이전 항목에 Sentry 가 들어간다(문서 39 D-7) — 보내는 것은 «에러 정보(기기·OS·앱 버전, 에러 위치)».
 *
 * @returns 초기화했으면 true
 */
export function initSentry(): boolean {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn) return false;
  Sentry.init({
    dsn,
    enabled: !__DEV__,
    environment: process.env.EXPO_PUBLIC_APP_ENV?.trim() || (__DEV__ ? 'development' : 'production'),
    sendDefaultPii: false,
    tracesSampleRate: 0,
    enableAutoSessionTracking: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    maxBreadcrumbs: 50,
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
    beforeSend: (event, hint) => prepareEvent(event, hint),
  });
  return true;
}

export { Sentry };
