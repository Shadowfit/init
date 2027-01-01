import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from '@/utils/alert';
import { trackEvent } from '@/lib/appEvents';

/**
 * 건강 관련 안내(면책). 약관 제3조(docs/legal/terms-of-service.md)와 같은 내용을 앱 안에서 보여 준다.
 *
 * 약관은 가입 때 한 번 동의하고 잊기 쉽다. 운동·건강 앱은 스토어 심사에서 «의료 기기가 아니다» 는 안내를 앱 안에서
 * 볼 수 있는지를 자주 본다. 그래서 **첫 운동 시작 전 한 번** 확인을 받고, 마이페이지에서 언제든 다시 볼 수 있게 한다.
 */
export const HEALTH_NOTICE_TITLE = '건강 관련 안내';
export const HEALTH_NOTICE_TEXT =
  'Shadowpose 는 운동 자세를 돕는 보조 도구이며, 의료·진단·치료·재활 처방이 아닙니다.\n\n' +
  '분석 결과는 촬영 각도·조명·가림에 따라 정확하지 않을 수 있어요.\n\n' +
  '통증이 있거나 부상 중이거나 질환이 있다면 운동 전에 전문가와 상담하세요. 운동 중 통증이나 어지러움이 느껴지면 바로 멈추세요.';

/** 문구를 크게 바꾸면 판을 올려 다시 확인받는다. */
export const HEALTH_NOTICE_KEY = 'shadowfit.healthNotice.v1';

/** 마이페이지 «건강 관련 안내» — 확인 기록과 상관없이 보여 준다. */
export function showHealthNotice(): void {
  Alert.alert(HEALTH_NOTICE_TITLE, HEALTH_NOTICE_TEXT);
}

/**
 * 운동 시작 전에 부른다. 이미 확인했으면 바로 true.
 * 처음이면 안내를 띄우고 «확인했어요» 를 누르면 기록하고 true, «취소» 면 false(운동을 시작하지 않는다).
 * 저장소를 읽거나 쓰지 못해도 운동을 막지 않는다 — 그 경우 안내를 다시 보여 줄 뿐이다.
 */
export async function ensureHealthNoticeAcknowledged(): Promise<boolean> {
  try {
    if ((await AsyncStorage.getItem(HEALTH_NOTICE_KEY)) === '1') return true;
  } catch {
    // 읽기 실패 — 안내를 한 번 더 보여 주는 쪽이 안전하다.
  }
  const ok = await new Promise<boolean>((resolve) => {
    Alert.alert(
      HEALTH_NOTICE_TITLE,
      HEALTH_NOTICE_TEXT,
      [
        { text: '취소', style: 'cancel', onPress: () => resolve(false) },
        { text: '확인했어요', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
  trackEvent('health_notice_result', ok ? 'accepted' : 'cancelled');
  if (ok) {
    try {
      await AsyncStorage.setItem(HEALTH_NOTICE_KEY, '1');
    } catch {
      // 저장 실패 — 다음 운동 때 다시 묻는다.
    }
  }
  return ok;
}
