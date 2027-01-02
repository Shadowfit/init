import * as AppleAuthentication from 'expo-apple-authentication';
import type { SocialProvider } from '@/types/auth';

// iOS 구현. 지금은 Apple 만 연다 — 카카오·구글은 iOS 콘솔 등록과 URL 설정이 아직 없다.
// 서버의 APPLE_CLIENT_IDS 에 이 앱의 번들 id 가 있어야 한다(.env.example).
const ENABLED = process.env.EXPO_PUBLIC_APPLE_LOGIN === '1';

export function availableSocialProviders(): SocialProvider[] {
  return ENABLED ? ['APPLE'] : [];
}

/** identity token 을 받는다. 사용자가 닫으면 null. */
export async function socialSignIn(provider: SocialProvider): Promise<string | null> {
  if (provider !== 'APPLE') throw new Error('이 기기에서는 Apple 로그인만 지원해요');
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
    });
    if (!credential.identityToken) throw new Error('Apple 로그인 응답에 토큰이 없어요');
    return credential.identityToken;
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return null;
    throw e;
  }
}

/** Apple 은 앱에 남겨 두는 로그인 상태가 없다. */
export async function socialSignOut(): Promise<void> {}
