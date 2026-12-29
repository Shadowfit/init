// 모임 상세 화면의 작은 도우미 — 출석 칸 색, 피드 시각, 서버 오류 문구.
import { COLORS } from '@/constants/Colors';
import { errorShape } from '@/utils/apiError';

// 출석 비율(0~1) → 칸 배경. 레퍼런스의 «농도» 를 라임 알파로 옮겼다. 0 이면 표시 없음
export function attendanceStyle(ratio: number) {
  if (ratio <= 0) return undefined;
  const alpha = 0.25 + 0.75 * Math.min(ratio, 1);
  return {
    customStyles: {
      container: { backgroundColor: `rgba(202, 255, 0, ${alpha.toFixed(2)})`, borderRadius: 6 },
      text: { color: ratio >= 0.5 ? COLORS.black : COLORS.text, fontWeight: '700' as const },
    },
  };
}

export function formatFeedTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${hh}:${mm}`;
}

// 에러 응답은 {status, message, timestamp} — code 필드가 없어 서버 message(한국어, 예: «그룹장은 다른 멤버에게 양도한 뒤…»)를 그대로 보여준다
export function errorText(e: unknown, fallback: string): string {
  return errorShape(e).response?.data?.message ?? fallback;
}
