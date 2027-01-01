import { Platform } from 'react-native';

/**
 * 기능 스위치 — 출시 범위에서 뺀 기능을 앱에서 가린다.
 *
 * <b>커뮤니티(모임·친구 현황·응원/재촉 알림·피드 공유)는 첫 출시에서 뺀다</b>(2026-12-16 결정). 스토어는 사용자끼리
 * 글을 주고받는 앱에 신고·차단·운영 정책을 따로 요구하는데, 첫 출시는 «혼자 하는 AI 자세 교정» 으로 좁혀 그 부담을
 * 지지 않는다. 서버 API 는 그대로 두고 앱의 진입점·라우트만 막는다 — 켜면 바로 돌아온다.
 *
 * 켜는 법: `EXPO_PUBLIC_FEATURE_COMMUNITY=1`(빌드 때 박힌다). 개발 빌드도 기본은 꺼짐이다 — 화면 흐름 시험(Maestro)이
 * 출시 빌드와 같은 화면을 봐야 해서다. 커뮤니티를 손볼 때만 켠다.
 */
export const COMMUNITY_ENABLED = process.env.EXPO_PUBLIC_FEATURE_COMMUNITY === '1';

/**
 * 이용 기록을 Google Analytics 에도 보낼지(2026-12-31 결정: 만들되 꺼 둔다). 켜려면 `EXPO_PUBLIC_GA4=1` 과
 * `GOOGLE_SERVICES_JSON`(Firebase 설정 파일 경로)이 둘 다 있어야 한다. 켜기 전에 처리방침부터 고친다 —
 * docs/decisions/app-usage-events.md 9절. 웹과 iOS 에는 넣지 않았다.
 */
export const GA4_ENABLED = process.env.EXPO_PUBLIC_GA4 === '1' && Platform.OS === 'android';

/** 켰을 때 이용 기록 동의 문구 뒤에 붙는다. Claude 가 쓴 초안(사용자 미확정, 법률 검토 전). */
export const GA4_NOTICE = ' 이 기록은 Google Analytics로도 보내요. Google로 보낸 기록은 동의를 거둬도 바로 지워지지 않아요.';
