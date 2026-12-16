import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { LogBox } from 'react-native';
import 'react-native-reanimated';
import { COLORS } from '@/constants/Colors';
import { useAuthStore } from '@/stores/authStore';
import OfflineBanner from '@/components/ui/OfflineBanner';
import { ErrorBoundary as RouterErrorBoundary, type ErrorBoundaryProps } from 'expo-router';
import { initSentry, Sentry } from '@/lib/sentry';
import { COMMUNITY_ENABLED } from '@/constants/features';
import { configureForegroundNotifications, listenNotificationTaps, registerPushToken } from '@/lib/push';

// 크래시·에러 리포팅(A8). DSN 이 없으면 아무것도 하지 않는다 — lib/sentry.ts.
initSentry();
configureForegroundNotifications();

// 화면 흐름 시험(.maestro/, CI 의 app-e2e.yml) 빌드에서는 개발용 경고 띠(LogBox)를 끈다 — 디버그 빌드에서 화면 아래를 덮어
// 탭 버튼을 가리면 시험이 앱 결함이 아닌 이유로 깨진다. 값은 Metro 가 번들에 박으므로 일반 개발·릴리스 빌드에는 없다.
const IS_E2E = process.env.EXPO_PUBLIC_E2E === '1';
if (IS_E2E) LogBox.ignoreAllLogs();

/**
 * 화면 렌더 중 오류 — expo-router 의 기본 화면(다시 시도)을 그대로 쓰되 Sentry 에도 보낸다.
 * 경계가 오류를 삼키므로 Sentry 의 전역 오류 처리기까지 가지 않는다. 여기서 직접 보내야 남는다.
 */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  useEffect(() => {
    Sentry.captureException(props.error);
  }, [props.error]);
  return <RouterErrorBoundary {...props} />;
}

export const unstable_settings = {
  initialRouteName: '(auth)',
};

SplashScreen.preventAutoHideAsync();

// ShadowFit 다크 테마
const ShadowFitTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: COLORS.primary,
    background: COLORS.background,
    card: COLORS.surface,
    text: COLORS.text,
    border: COLORS.border,
  },
};

function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) SplashScreen.hideAsync();
  }, [loaded]);

  if (!loaded) return null;

  return <RootLayoutNav />;
}

function RootLayoutNav() {
  const router = useRouter();
  const segments = useSegments();
  const { isAuthenticated, isLoading, onboardingCompleted, consentMissing, restoreSession } =
    useAuthStore();

  useEffect(() => {
    restoreSession();
  }, []);

  // 푸시(lib/push.ts) — 로그인·동의·온보딩이 다 끝난 뒤에만 권한을 묻고 토큰을 등록한다.
  // 가입 도중에 권한 창부터 띄우지 않기 위해서다. 알림을 누르면 알림함으로 간다(로그인 상태에서만 열 수 있다).
  const readyForApp = isAuthenticated && consentMissing?.length === 0 && onboardingCompleted === true;
  useEffect(() => {
    // 지금 오는 푸시는 응원·재촉(커뮤니티)뿐이다 — 커뮤니티를 끄면 알림 권한을 묻지도, 토큰을 등록하지도 않는다.
    // 쓰지 않는 권한을 묻는 건 심사 거절 사유이기도 하다. 운동 알림 같은 다른 푸시가 생기면 이 조건을 다시 본다.
    if (!readyForApp || !COMMUNITY_ENABLED) return;
    void registerPushToken();
    return listenNotificationTaps(() => router.push('/notifications' as any));
  }, [readyForApp, router]);

  useEffect(() => {
    if (isLoading) return;

    const inAuth = segments[0] === '(auth)';
    const inOnboarding = segments[0] === '(onboarding)';
    const inConsent = segments[0] === 'consent';

    // 1. 비로그인 + 인증 화면 외 다른 곳 → 로그인으로
    //    개발 빌드는 로그인 없이 화면을 둘러볼 수 있게 건너뛴다. 단 E2E(Maestro)는 개발 빌드로 돌지만
    //    출시 빌드와 같은 흐름을 봐야 한다 — 건너뛰면 «/» 가 온보딩 첫 화면으로 열려 로그인 화면이 안 나온다.
    if (!isAuthenticated) {
      if (!inAuth && (!__DEV__ || IS_E2E)) {
        router.replace('/(auth)/login');
      }
      return;
    }

    // 1-1. 동의 현황 조회 중이면 대기. 필수 약관에 현재 버전으로 동의하지 않았다면(약관 개정·동의 화면 이전 가입)
    //      재동의 화면으로 보낸다 — 온보딩보다 먼저다. 조회가 실패하면 consentMissing 이 빈 배열이라 막지 않는다.
    if (consentMissing === null) return;
    if (consentMissing.length > 0) {
      if (!inConsent) {
        router.replace('/consent' as any);
      }
      return;
    }

    // 2. 로그인 상태인데 온보딩 조회 중이면 대기
    if (onboardingCompleted === null) return;

    // 3. 온보딩 미완료 → 인증 화면이든 어디든 (onboarding) 로 강제
    //    단 (onboarding) 자체엔 머물 수 있어야 함
    if (!onboardingCompleted) {
      if (!inOnboarding) {
        router.replace('/(onboarding)');
      }
      return;
    }

    // 4. 온보딩 완료 + 로그인 화면 → 메인 탭으로
    //    (onboarding) 화면은 마이페이지 수정 진입을 허용해야 하므로 막지 않음 — 단 **뒤로 갈 곳이 없는** 온보딩은 수정 진입이
    //    아니다. «/» 는 (onboarding)/index 와 (tabs)/index 가 같이 잡는 주소라, 로그인된 채 앱을 다시 켜면 «/» 가 온보딩 첫
    //    화면으로 열린다(위 1번 주석과 같은 사정). 예전엔 여기서 안 빠져나가서 온보딩을 마친 사용자가 앱을 켤 때마다 1단계를
    //    다시 봤다 — 화면 흐름 시험 03(권한을 바꿔 앱을 다시 띄운 직후)이 잡았다. 마이페이지는 push 로 들어오므로 뒤로 갈 곳이 있다.
    if (inAuth || (inOnboarding && !router.canGoBack())) {
      router.replace('/(tabs)');
    }
  }, [isAuthenticated, isLoading, onboardingCompleted, consentMissing, segments]);

  return (
    <ThemeProvider value={ShadowFitTheme}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(onboarding)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="consent" />
        <Stack.Screen name="report/[id]" />
        <Stack.Screen name="group/[id]" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="compare/[id]" />
        <Stack.Screen name="board/notice" />
        <Stack.Screen name="board/qna" />
        <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
      </Stack>
      <OfflineBanner />
    </ThemeProvider>
  );
}

// 네이티브 크래시·처리되지 않은 오류를 잡는 Sentry 래퍼. 초기화 전(DSN 없음)이면 아무 일도 안 한다.
export default Sentry.wrap(RootLayout);
