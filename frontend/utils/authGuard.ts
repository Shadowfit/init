import type { Href } from 'expo-router';
/**
 * 루트 가드의 판정 — 지금 상태에서 어디로 보내야 하는지(보낼 필요 없으면 null). app/_layout.tsx 가 부른다.
 *
 * 화면 밖으로 뗀 이유: «로그인된 채 앱을 다시 켜면 온보딩 첫 화면» 버그는 화면 흐름 시험(e2e) 03 에서만 드러났고,
 * 첫 수정(canGoBack 으로 가리기)도 e2e 를 한 번 더 돌고서야 틀린 걸 알았다. 판정만 떼면 단위 시험으로 잡힌다.
 */
export type AuthRouteInput = {
  isLoading: boolean;
  isAuthenticated: boolean;
  /** 필수 약관 중 현재 버전으로 동의 안 한 것. null = 조회 중. 조회 실패면 빈 배열이라 막지 않는다. */
  consentMissing: readonly unknown[] | null;
  /** null = 조회 중 */
  onboardingCompleted: boolean | null;
  /** useSegments()[0] — '(auth)'·'(onboarding)'·'(tabs)'·'consent' … */
  firstSegment: string | undefined;
  /** 마이페이지 «정보 수정» 은 `/(onboarding)?edit=1` 로 들어온다 */
  onboardingEdit: string | undefined;
  /** 비로그인이면 로그인으로 보낼지 — 개발 빌드는 둘러보기용으로 끄고, 출시·E2E 빌드는 켠다 */
  requireLogin: boolean;
};

export function decideAuthRoute(i: AuthRouteInput): Href | null {
  if (i.isLoading) return null;
  // 약관 초안은 가입 전·재동의 전에도 읽을 수 있어야 한다.
  if (i.firstSegment === 'legal') return null;

  const inAuth = i.firstSegment === '(auth)';
  const inOnboarding = i.firstSegment === '(onboarding)';
  const inConsent = i.firstSegment === 'consent';

  // 1. 비로그인 + 인증 화면 외 다른 곳 → 로그인으로.
  //    E2E 는 개발 빌드로 돌지만 출시 빌드와 같은 흐름을 봐야 한다 — 건너뛰면 «/» 가 온보딩 첫 화면으로 열려 로그인이 안 나온다.
  if (!i.isAuthenticated) {
    return !inAuth && i.requireLogin ? '/(auth)/login' : null;
  }

  // 1-1. 동의 현황 조회 중이면 대기. 필수 약관에 현재 버전으로 동의하지 않았다면 재동의 화면으로 — 온보딩보다 먼저다.
  if (i.consentMissing === null) return null;
  if (i.consentMissing.length > 0) return inConsent ? null : '/consent';

  // 2. 온보딩 조회 중이면 대기
  if (i.onboardingCompleted === null) return null;

  // 3. 온보딩 미완료 → 어디든 온보딩으로(온보딩 안에선 머문다)
  if (!i.onboardingCompleted) return inOnboarding ? null : '/(onboarding)';

  // 4. 온보딩 완료인데 로그인 화면이거나, 수정 표시 없이 온보딩 화면 → 메인 탭으로.
  //    «/» 는 (onboarding)/index 와 (tabs)/index 가 같이 잡는 주소라, 로그인된 채 앱을 다시 켜면 «/» 가 온보딩 첫 화면으로
  //    열린다. 처음엔 «뒤로 갈 곳이 없으면» 으로 가렸는데 안 됐다 — unstable_settings.initialRouteName='(auth)' 때문에
  //    앱을 켜자마자 스택 밑에 로그인 화면이 깔려 canGoBack() 이 늘 참이다. 그래서 추측 대신 진입 쪽이 표시(?edit=1)를 단다.
  if (inAuth || (inOnboarding && i.onboardingEdit !== '1')) return '/(tabs)';
  return null;
}
