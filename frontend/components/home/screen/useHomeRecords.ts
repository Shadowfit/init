import type { CalendarProps } from 'react-native-calendars';
import { reportService } from '@/services/reportService';
import { queryKeys, STALE } from '@/lib/queryClient';
import { useFocusQuery } from '@/lib/useFocusQuery';
import { COLORS } from '@/constants/Colors';
import { SYNC_LEVEL_LABEL, syncColor, syncLevel } from '@/constants/sync';
import type { CalendarDay } from '@/types/report';

/** 색을 못 보아도 단계를 가르는 달력 기호(#1549). */
export const SYNC_LEVEL_SYMBOL = { good: '●', warn: '▲', risk: '■' } as const;
export const NO_SCORE_SYMBOL = '○';

export type HomeMarking = NonNullable<CalendarProps['markedDates']>[string] & { symbol?: string };

// 백엔드 records 를 react-native-calendars 의 markedDates 형식으로 변환
export function buildMarkedDates(records: CalendarDay[]): Record<string, HomeMarking> {
  const marked: Record<string, HomeMarking> = {};
  for (const r of records) {
    if (!r.hasRecord) continue;
    // 정석(≥ 80) 라임 / 교정 필요(≥ 60) 주황 / 위험 빨강 — 기록만 있고 점수가 없는 날은 라임
    const sync = r.dailyAvgSyncRate;
    const dotColor = sync == null ? COLORS.record : syncColor(sync);
    marked[r.date] = {
      marked: true,
      dotColor,
      symbol: sync == null ? NO_SCORE_SYMBOL : SYNC_LEVEL_SYMBOL[syncLevel(sync)],
      // 점 색을 못 보아도 같은 것을 알게 한다. 없으면 «You have entries for this day» 라고 영어로 읽는다(#1422)
      accessibilityLabel: sync == null
        ? '운동 기록 있음'
        : `운동 기록 있음, 평균 싱크로율 ${Math.round(sync)}%, ${SYNC_LEVEL_LABEL[syncLevel(sync)]}`,
    };
  }
  return marked;
}

// 지금보다 «이전 달» 인가 — 캐시해도 되는 달인지 가른다. 이번 달·미래 달은 false.
function isPastMonth(year: number, month: number, now: Date = new Date()): boolean {
  return year * 12 + month < now.getFullYear() * 12 + (now.getMonth() + 1);
}

// «오늘» 은 로컬 날짜로 만든다 — toISOString() 은 UTC 라 한국 밤 9시 이후엔 내일로 잡힌다
export function localDateString(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 달력 한 달치(GET /reports/calendar) — 상단 통계 카드와 달력 점이 같이 쓴다 */
export function useCalendarMonth(viewYear: number, viewMonth: number) {
  // 지난 달은 한번 생기면 안 바뀌어 30분, 이번 달은 30초. 운동을 끝내거나 지우면 invalidateRecords() 가 바로 낡게 한다.
  const { data, failed, reload } = useFocusQuery({
    queryKey: queryKeys.calendar(viewYear, viewMonth),
    queryFn: () => reportService.getCalendar(viewYear, viewMonth).then((res) => res.data),
    staleTime: isPastMonth(viewYear, viewMonth) ? STALE.immutable : STALE.records,
  });
  return { data, calendarError: failed, reloadCalendar: reload };
}

/** 선택한 날(없으면 오늘)의 운동 목록 — GET /reports/daily */
export function useDailyActivity(selectedDate: string, today: string) {
  const targetDate = selectedDate || today;
  // 날짜 문자열(YYYY-MM-DD)은 사전순 = 시간순이다. 날짜마다 키가 달라 늦게 온 앞 날짜 응답이 뒤 날짜를 덮지 않는다.
  const { data, loading, failed, reload } = useFocusQuery({
    queryKey: queryKeys.daily(targetDate),
    queryFn: () => reportService.getDaily(targetDate).then((res) => res.data),
    staleTime: targetDate < today ? STALE.immutable : STALE.records,
  });
  return { daily: data, dailyLoading: loading, dailyError: failed, reloadDaily: reload };
}
