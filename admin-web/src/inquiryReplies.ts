import type { InquiryCause } from './types';

export const CAUSE: Record<InquiryCause, string> = {
  USAGE: '사용 방법', BUG: '버그', REQUEST: '요청', ACCOUNT: '계정', UNKNOWN: '알 수 없음',
};

/** 자주 쓰는 답변(#1472). 〔 〕 안은 보내는 사람이 고쳐 쓸 자리다 — 남아 있으면 보낼 수 없다. */
export const REPLIES: { title: string; cause: InquiryCause; text: string }[] = [
  {
    title: '횟수가 안 세져요', cause: 'USAGE',
    text: '머리부터 발끝까지 화면에 들어오도록 휴대폰을 조금 더 멀리 세워 주세요. 스쿼트는 몸의 정면에서, 런지는 완전한 옆에서 찍어야 횟수를 셀 수 있어요.\n\n〔회원이 적은 상황에 맞는 말〕\n\n그래도 안 되면 운동 종류와 시각을 알려 주세요.',
  },
  {
    title: '오류를 확인했어요', cause: 'BUG',
    text: '알려 주신 문제를 확인했어요. 〔어떤 문제인지〕 고치고 있고, 고쳐지면 이 답변을 바꿔 다시 알려 드릴게요.\n\n그때까지는 〔대신 할 수 있는 방법〕',
  },
  {
    title: '제안을 받았어요', cause: 'REQUEST',
    text: '의견 고마워요. 〔제안 내용〕은 아직 만들 계획이 정해지지 않았어요. 다음에 만들 것을 정할 때 함께 볼게요.',
  },
  {
    title: '더 알려 주세요', cause: 'UNKNOWN',
    text: '아직 원인을 찾지 못했어요. 〔더 필요한 정보: 언제, 어떤 화면, 무엇을 눌렀는지〕를 새 문의로 알려 주시면 다시 볼게요.',
  },
];

export const hasBlank = (text: string) => /[〔〕]/.test(text);

/** 분을 사람이 읽는 길이로. */
export function howLong(minutes: number | null | undefined): string {
  if (minutes == null) return '—';
  if (minutes < 60) return `${minutes}분`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 6) / 10}시간`;
  return `${Math.round(minutes / 144) / 10}일`;
}
