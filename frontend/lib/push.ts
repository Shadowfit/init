import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import api from '@/services/api';
import { devWarn } from '@/utils/devLog';

/**
 * 푸시 알림 — 기기 토큰을 서버(`POST /push-tokens`)에 등록하고, 알림을 누르면 알림함으로 보낸다.
 *
 * 서버 쪽(발송 `PushDispatchService`, 토큰 저장 `PushTokenService`)은 이미 있었고 앱이 토큰을 등록하지 않아
 * 알림이 하나도 가지 않았다. 서버 규칙:
 * - 등록은 멱등이라 **앱을 켤 때마다** 불러도 된다. 같은 토큰을 다른 계정이 등록하면 소유자가 옮겨간다.
 * - 삭제 API 는 없다 — 로그아웃이 계정 단위로 지우고, 죽은 토큰은 발송 결과(DeviceNotRegistered)로 지운다.
 * - 알림 data 는 `{ notificationId, type }` — 알림함이 실제 내용을 보여 준다.
 *
 * 토큰을 못 얻는 경우(웹·시뮬레이터·EAS 프로젝트 없음·권한 거부)는 조용히 넘어간다 — 푸시는 부가 기능이라
 * 앱 사용을 막지 않는다. 안드로이드는 EAS 에 FCM 자격 증명이 있어야 토큰이 나온다(사람이 할 일).
 */

export type PushRegisterResult = 'registered' | 'unsupported' | 'no-project' | 'denied' | 'failed';

/** 앱이 켜져 있을 때 온 알림도 배너로 보여 준다(기본값은 조용히 버림). */
export function configureForegroundNotifications(): void {
  if (Platform.OS === 'web') return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

function easProjectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? undefined;
}

/**
 * 권한을 확인(처음이면 묻기)하고 토큰을 서버에 등록한다. 로그인·동의·온보딩이 끝난 뒤 부른다.
 * 이미 거부했으면 다시 묻지 않는다(OS 가 두 번째 요청을 막기도 한다) — 설정에서 켜면 다음 실행 때 등록된다.
 */
export async function registerPushToken(): Promise<PushRegisterResult> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return 'unsupported';
  const projectId = easProjectId();
  if (!projectId) return 'no-project';

  try {
    if (Platform.OS === 'android') {
      // 안드로이드 13+ 는 채널이 있어야 권한 창이 뜬다.
      await Notifications.setNotificationChannelAsync('default', {
        name: '기본',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }

    let { status, canAskAgain } = await Notifications.getPermissionsAsync();
    if (status !== 'granted' && canAskAgain) {
      ({ status } = await Notifications.requestPermissionsAsync());
    }
    if (status !== 'granted') return 'denied';

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.post('/push-tokens', { token, platform: Platform.OS === 'ios' ? 'IOS' : 'ANDROID' });
    return 'registered';
  } catch (e) {
    // 시뮬레이터(토큰 없음)·FCM 미설정·네트워크 — 다음 실행 때 다시 시도한다.
    devWarn('[push] 등록 실패', e);
    return 'failed';
  }
}

/** 알림을 누르면 알림함으로. 앱이 꺼져 있다가 알림으로 켜진 경우도 처리한다. 해제 함수를 돌려준다. */
export function listenNotificationTaps(openInbox: () => void): () => void {
  if (Platform.OS === 'web') return () => {};
  let handled: string | null = null;
  const open = (response: Notifications.NotificationResponse | null) => {
    if (!response) return;
    const id = response.notification.request.identifier;
    if (handled === id) return; // 콜드 스타트 응답과 리스너가 같은 알림을 두 번 줄 수 있다
    handled = id;
    openInbox();
  };
  Notifications.getLastNotificationResponseAsync().then(open).catch(() => {});
  const sub = Notifications.addNotificationResponseReceivedListener(open);
  return () => sub.remove();
}
