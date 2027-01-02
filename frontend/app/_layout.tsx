import { DarkTheme, Stack, ThemeProvider, useGlobalSearchParams, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { AppState, LogBox } from 'react-native';
import 'react-native-reanimated';
import '@/constants/calendarLocale';
import { COLORS } from '@/constants/Colors';
import { decideAuthRoute } from '@/utils/authGuard';
import { useAuthStore } from '@/stores/authStore';
import { useReduceMotion } from '@/utils/useReduceMotion';
import OfflineBanner from '@/components/ui/OfflineBanner';
import UpdateRequired from '@/components/UpdateRequired';
import { useUpdateRequired } from '@/lib/appVersionGate';
import { useServiceStatusWatcher } from '@/lib/serviceStatus';
import { API_BASE_URL } from '@/services/api';
import { ErrorBoundary as RouterErrorBoundary, type ErrorBoundaryProps } from 'expo-router';
import { initSentry, Sentry } from '@/lib/sentry';
import { COMMUNITY_ENABLED } from '@/constants/features';
import { flushAppEvents } from '@/lib/appEvents';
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

// Shadowpose 다크 테마
const ShadowposeTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: COLORS.action,
    background: COLORS.background,
    card: COLORS.surface,
    text: COLORS.text,
    border: COLORS.border,
  },
};

function RootLayout() {
  // 첫 화면이 그려지면 스플래시를 내린다(따로 읽을 폰트가 없다).
  useEffect(() => {
    SplashScreen.hideAsync();
  }, []);

  return <RootLayoutNav />;
}

function RootLayoutNav() {
  const router = useRouter();
  useServiceStatusWatcher(API_BASE_URL);
  const reduceMotion = useReduceMotion();
  const segments = useSegments();
  const updateRequired = useUpdateRequired(API_BASE_URL);
  // 하던 운동을 잃지 않게 운동 탭에서는 덮지 않는다. 나오면 덮는다.
  const onExercise = (segments as string[])[1] === 'exercise';
  // 마이페이지 «정보 수정» 은 `/(onboarding)?edit=1` 로 들어온다 — 그 표시가 있을 때만 온보딩에 머문다(아래 4번).
  const { edit: onboardingEdit } = useGlobalSearchParams<{ edit?: string }>();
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
    return listenNotificationTaps(() => router.push('/notifications'));
  }, [readyForApp, router]);

  // 모아 둔 이용 기록(#1452)은 앱을 열 때 보낸다. 동의하지 않았으면 보낼 것이 없다.
  useEffect(() => {
    if (!readyForApp) return;
    void flushAppEvents();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void flushAppEvents(); });
    return () => sub.remove();
  }, [readyForApp]);

  useEffect(() => {
    // 판정은 utils/authGuard.ts 의 순수 함수에 있다 — 앱을 다시 켜는 경우처럼 e2e 로만 드러나던 갈래를 단위 시험으로 잡으려고.
    const target = decideAuthRoute({
      isLoading, isAuthenticated, consentMissing, onboardingCompleted,
      firstSegment: segments[0], onboardingEdit, requireLogin: !__DEV__ || IS_E2E,
    });
    if (target) router.replace(target);
  }, [isAuthenticated, isLoading, onboardingCompleted, consentMissing, segments, onboardingEdit]);

  return (
    <ThemeProvider value={ShadowposeTheme}>
      <Stack screenOptions={{ headerShown: false, animation: reduceMotion ? 'none' : 'default' }}>
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(onboarding)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="consent" />
        <Stack.Screen name="report/[id]" />
        <Stack.Screen name="group/[id]" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="blocked" />
        <Stack.Screen name="inquiry" />
        <Stack.Screen name="ask" />
        <Stack.Screen name="compare/[id]" />
        <Stack.Screen name="notices" />
        <Stack.Screen name="legal/[doc]" />
        <Stack.Screen name="licenses" />
        <Stack.Screen name="routine" />
      </Stack>
      <OfflineBanner />
      {updateRequired && !onExercise ? <UpdateRequired /> : null}
    </ThemeProvider>
  );
}

// 네이티브 크래시·처리되지 않은 오류를 잡는 Sentry 래퍼. 초기화 전(DSN 없음)이면 아무 일도 안 한다.
export default Sentry.wrap(RootLayout);
