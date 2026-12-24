import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Notice } from '@/types/notice';

/**
 * 이 휴대폰에서 어디까지 본 공지인지. 마이페이지 «새 공지» 표시에만 쓰여 서버에 두지 않는다 — 다른 기기에서는 다시 뜬다.
 * 게시 시각으로 비교한다: 내렸다가 다시 게시한 글은 새 공지이고, 게시 중에 고친 글은 새 공지가 아니다.
 */
export const NOTICE_SEEN_KEY = 'shadowfit.noticeSeenAt';

const latest = (notices: Notice[]) => notices.reduce((max, n) => (n.publishedAt > max ? n.publishedAt : max), '');

/** 저장소를 읽지 못하면 «새 공지 없음» 으로 본다 — 지울 수 없는 표시가 계속 남는 것보다 낫다. */
export async function hasNewNotice(notices: Notice[]): Promise<boolean> {
  const at = latest(notices);
  if (!at) return false;
  try {
    return at > ((await AsyncStorage.getItem(NOTICE_SEEN_KEY)) ?? '');
  } catch {
    return false;
  }
}

export async function markNoticesSeen(notices: Notice[]): Promise<void> {
  const at = latest(notices);
  if (!at) return;
  try {
    // 최신 글을 내리면 at 이 뒤로 갈 수 있다 — 이미 본 데까지는 지킨다
    if (at > ((await AsyncStorage.getItem(NOTICE_SEEN_KEY)) ?? '')) await AsyncStorage.setItem(NOTICE_SEEN_KEY, at);
  } catch {
    // 다음에 열 때 다시 적는다
  }
}
