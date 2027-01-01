import type { SocialProvider } from '@/types/auth';

// 구글·카카오 SDK 를 부르는 곳. 지금 소셜 로그인은 **안드로이드만** 연다(2026-12 결정) — 실제 구현은 socialSdk.android.ts 이고,
// 이 파일은 웹·iOS 용 빈 자리다. 쓸 수 있는 수단이 없다고 답하므로 화면에는 버튼이 안 나온다.

/** 이 빌드에서 쓸 수 있는 로그인 수단 */
export function availableSocialProviders(): SocialProvider[] {
  return [];
}

/** 계정 고르기 창을 띄우고 서버에 보낼 토큰을 받는다. 사용자가 닫으면 null. */
export async function socialSignIn(_provider: SocialProvider): Promise<string | null> {
  throw new Error('이 기기에서는 구글·카카오 로그인을 지원하지 않아요');
}

/** SDK 에 남은 로그인 상태를 지운다. 실패해도 던지지 않는다 — 앱 로그아웃을 막으면 안 된다. */
export async function socialSignOut(): Promise<void> {}
