import type { SocialProvider } from '@/types/auth';
import { devWarn } from '@/utils/devLog';

// 안드로이드 구현. 키가 없는 빌드에서는 그 수단의 버튼이 안 나온다(.env.example).
// SDK 는 누를 때 require 한다 — 네이티브 모듈이 없는 옛 개발 빌드가 앱을 켜다 죽지 않게.

// 구글은 «웹» 클라이언트 ID 를 넣는다(안드로이드 클라이언트 ID 가 아니다). 서버의 GOOGLE_CLIENT_IDS 에 같은 값이 있어야 한다.
const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const KAKAO_NATIVE_APP_KEY = process.env.EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY;

const google = () => require('react-native-nitro-google-signin') as typeof import('react-native-nitro-google-signin');
const kakaoCore = () => require('@react-native-kakao/core') as typeof import('@react-native-kakao/core');
const kakaoUser = () => require('@react-native-kakao/user') as typeof import('@react-native-kakao/user');

let kakaoReady: Promise<unknown> | null = null;
function initKakao(): Promise<unknown> {
  kakaoReady ??= Promise.resolve(kakaoCore().initializeKakaoSDK(KAKAO_NATIVE_APP_KEY!));
  return kakaoReady;
}

export function availableSocialProviders(): SocialProvider[] {
  const providers: SocialProvider[] = [];
  if (GOOGLE_WEB_CLIENT_ID) providers.push('GOOGLE');
  if (KAKAO_NATIVE_APP_KEY) providers.push('KAKAO');
  return providers;
}

export async function socialSignIn(provider: SocialProvider): Promise<string | null> {
  if (provider === 'GOOGLE') {
    const { GoogleOneTapSignIn } = google();
    GoogleOneTapSignIn.configure({ webClientId: GOOGLE_WEB_CLIENT_ID! });
    await GoogleOneTapSignIn.checkPlayServices();
    const response = await GoogleOneTapSignIn.presentExplicitSignIn();
    if (response.type === 'cancelled') return null;
    if (response.type !== 'success' || !response.data) throw new Error(`구글 로그인 응답: ${response.type}`);
    return response.data.idToken;
  }
  await initKakao();
  try {
    return (await kakaoUser().login()).accessToken;
  } catch (e) {
    if (isKakaoCancel(e)) return null;
    throw e;
  }
}

/** 카카오 SDK 는 사용자가 창을 닫아도 거절(reject)한다. 코드 이름이 문서에 없어 이름·메시지의 cancel 로 가린다. */
function isKakaoCancel(e: unknown): boolean {
  const { code, message } = (e ?? {}) as { code?: unknown; message?: unknown };
  return /cancel/i.test(`${String(code ?? '')} ${String(message ?? '')}`);
}

export async function socialSignOut(): Promise<void> {
  if (GOOGLE_WEB_CLIENT_ID) {
    try {
      const { GoogleOneTapSignIn } = google();
      GoogleOneTapSignIn.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
      await GoogleOneTapSignIn.signOut();
    } catch (e) {
      devWarn('[social] 구글 로그아웃 실패', (e as Error)?.message);
    }
  }
  if (KAKAO_NATIVE_APP_KEY) {
    try {
      await initKakao();
      await kakaoUser().logout();
    } catch (e) {
      // 구글이나 비밀번호로 들어온 사람은 카카오에 로그인한 적이 없어 여기로 온다
      devWarn('[social] 카카오 로그아웃 실패', (e as Error)?.message);
    }
  }
}
