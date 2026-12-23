// 기록 탭의 주 계산 — 주는 월요일에 시작한다(백엔드 WeeklySummaryService 와 같은 경계).

/**
 * 몇 주 전까지 넘겨 볼 수 있나.
 * Claude 선택(사용자 미확정): 12주. 처음 여는 주마다 서버가 AI 총평 생성을 한 건씩 걸기 때문에 끝없이 넘기지 못하게 막는다.
 */
export const MAX_WEEKS_BACK = 12;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** weeksAgo 주 전의 월요일. 로컬 날짜로 «YYYY-MM-DD» — toISOString() 은 UTC 라 한국 오전 9시 전엔 하루 밀린다. */
export function weekStartOf(weeksAgo: number, now: Date = new Date()): string {
  const sinceMonday = (now.getDay() + 6) % 7;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday - weeksAgo * 7);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** «2026-12-14» → «12.14» */
export function shortDate(date: string): string {
  const [, m, day] = date.split('-');
  return `${m}.${day}`;
}

/** 월요일 날짜 → «12월 14일 - 20일» (달이 바뀌면 «12월 28일 - 1월 3일»). 서버의 이번 주 dateRange 와 같은 모양이다. */
export function weekLabel(weekStart: string): string {
  const [y, m, day] = weekStart.split('-').map(Number);
  const end = new Date(y, m - 1, day + 6);
  const endMonth = end.getMonth() + 1;
  return `${m}월 ${day}일 - ${endMonth === m ? '' : `${endMonth}월 `}${end.getDate()}일`;
}
