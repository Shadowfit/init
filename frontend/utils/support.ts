import { Linking } from 'react-native';
import { Alert } from '@/utils/alert';

/**
 * 메일 문의. 로그인한 회원은 앱 안의 1:1 문의(app/inquiry.tsx)를 쓰고, 이쪽은 로그인할 수 없는 사람을 위한 길이다. 받을 메일 주소가 아직 정해지지 않아(docs/legal/README.md «문의 연락처 [미정]») 빌드 환경변수로 받는다.
 * 약관 주소(LEGAL_URL)와 같은 방식 — 비어 있으면 없는 주소를 지어내지 않고 «준비 중» 이라고 알린다.
 *
 * 정지됐거나 이메일을 잊은 사람이 연락할 유일한 길이고, 처리방침의 «앱을 쓸 수 없을 때의 삭제 요청» 창구이기도 하다.
 */
export const SUPPORT_EMAIL: string | undefined = process.env.EXPO_PUBLIC_SUPPORT_EMAIL?.trim() || undefined;

const SUBJECT = '[Shadowpose 문의]';

export function supportMailto(email: string): string {
  return `mailto:${email}?subject=${encodeURIComponent(SUBJECT)}`;
}

/** 메일 앱을 연다. 메일 앱이 없으면 주소를 보여 줘서 직접 보낼 수 있게 한다. */
export async function openSupportEmail(email: string | undefined = SUPPORT_EMAIL): Promise<void> {
  if (!email) {
    Alert.alert('문의하기', '문의 창구를 준비하고 있어요.');
    return;
  }
  try {
    await Linking.openURL(supportMailto(email));
  } catch {
    Alert.alert('문의하기', `메일 앱을 열 수 없어요.\n아래 주소로 보내 주세요.\n\n${email}`);
  }
}
