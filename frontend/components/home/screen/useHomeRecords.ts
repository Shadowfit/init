import type { CalendarProps } from 'react-native-calendars';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { devError, devWarn } from '@/utils/devLog';
import { useReloadOnReconnect } from '@/utils/network';
import { reportService } from '@/services/reportService';
import { queryClient, queryKeys, STALE } from '@/lib/queryClient';
import { currentRecordsVersion } from '@/utils/recordsVersion';
import { COLORS } from '@/constants/Colors';
import { syncColor } from '@/constants/sync';
import type { CalendarMainResponse, CalendarDay, DailyActivityResponse } from '@/types/report';

// 백엔드 records 를 react-native-calendars 의 markedDates 형식으로 변환
export function buildMarkedDates(records: CalendarDay[]): NonNullable<CalendarProps['markedDates']> {
  const marked: NonNullable<CalendarProps['markedDates']> = {};
  for (const r of records) {
    if (!r.hasRecord) continue;
    // 정석(≥ 80) 라임 / 교정 필요(≥ 60) 주황 / 위험 빨강 — 기록만 있고 점수가 없는 날은 라임
    const sync = r.dailyAvgSyncRate;
    const dotColor = sync == null ? COLORS.progress : syncColor(sync);
    marked[r.date] = { marked: true, dotColor };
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
  const [data, setData] = useState<CalendarMainResponse | null>(null);
  // 달력 조회 실패 — 실패한 달력이 «기록 없는 달» 과 똑같이 보이면 사용자가 기록이 지워진 줄 안다(F2).
  const [calendarError, setCalendarError] = useState(false);
  const [calendarReload, setCalendarReload] = useState(0);

  // 화면 포커스 / 연·월 변경마다 캘린더 데이터 조회. **지난 달은 캐시를 쓴다**(30분) — 한번 생기면
  // 안 바뀌는데 포커스·◀▶ 때마다 다시 받고 있었다. 이번 달은 운동을 끝내고 돌아오면 바뀌므로
  // staleTime 0 = 예전처럼 매번 받는다.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      setCalendarError(false);
      queryClient
        .fetchQuery({
          queryKey: queryKeys.calendar(viewYear, viewMonth),
          queryFn: () => reportService.getCalendar(viewYear, viewMonth).then((res) => res.data),
          staleTime: isPastMonth(viewYear, viewMonth) ? STALE.immutable : 0,
        })
        .then((cal) => {
          if (!cancelled) setData(cal);
        })
        .catch((e) => {
          devError('[calendar] status=', e.response?.status, 'data=', e.response?.data);
          if (!cancelled) setCalendarError(true);
        });
      return () => {
        cancelled = true;
      };
      // calendarReload 는 «다시 시도» 트리거라 본문에서 읽지 않아도 의존성에 둔다.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [viewYear, viewMonth, calendarReload]),
  );
  const reloadCalendar = useCallback(() => setCalendarReload((n) => n + 1), []);
  // 끊겨서 실패했다면 연결이 돌아올 때 한 번 다시 받는다.
  useReloadOnReconnect(calendarError, reloadCalendar);

  return { data, calendarError, reloadCalendar };
}

/** 선택한 날(없으면 오늘)의 운동 목록 — GET /reports/daily */
export function useDailyActivity(selectedDate: string, today: string) {
  const [daily, setDaily] = useState<DailyActivityResponse | null>(null);
  const [dailyLoading, setDailyLoading] = useState(false);
  // 일별 기록 조회 실패 — «운동 기록이 없습니다» 로 오해되지 않게 따로 든다. dailyReload 는 «다시 시도» 용 트리거
  const [dailyError, setDailyError] = useState(false);
  const [dailyReload, setDailyReload] = useState(0);

  // 리포트에서 기록을 지우고 돌아오면(utils/recordsVersion) 일별 목록을 다시 받는다 — 이 목록은 날짜를 바꿀 때만 받아서,
  // 안 받으면 지운 세션이 남아 있다가 누르면 «보고서를 찾을 수 없어요» 가 된다. 캘린더는 포커스마다 받으니 따로 안 건드린다.
  const seenRecordsVersion = useRef(currentRecordsVersion());
  useFocusEffect(
    useCallback(() => {
      const v = currentRecordsVersion();
      if (v !== seenRecordsVersion.current) {
        seenRecordsVersion.current = v;
        setDailyReload((n) => n + 1);
      }
    }, []),
  );

  // 선택 날짜 변경 시 그 날의 운동 목록 조회 (없으면 오늘 자동 조회)
  useEffect(() => {
    const targetDate = selectedDate || today;
    // 날짜 문자열(YYYY-MM-DD)은 사전순 = 시간순이다. 지난 날짜만 캐시(30분), 오늘은 예전처럼 매번.
    const isPastDate = targetDate < today;
    // 날짜를 빠르게 바꾸면 늦게 도착한 앞 날짜 응답이 뒤 날짜 화면을 덮어쓴다 — 캐시가 응답을 빠르게
    // 만들어 이 순서 뒤바뀜이 더 잘 보이므로 여기서 막는다.
    let cancelled = false;
    setDailyLoading(true);
    setDailyError(false);
    queryClient
      .fetchQuery({
        queryKey: queryKeys.daily(targetDate),
        queryFn: () => reportService.getDaily(targetDate).then((res) => res.data),
        staleTime: isPastDate ? STALE.immutable : 0,
      })
      .then((res) => {
        if (!cancelled) setDaily(res);
      })
      .catch((e) => {
        if (cancelled) return;
        setDailyError(true);
        devWarn('[daily] 에러 status=', e?.response?.status, 'data=', JSON.stringify(e?.response?.data));
        setDaily(null);
      })
      .finally(() => {
        if (!cancelled) setDailyLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDate, today, dailyReload]);

  const reloadDaily = useCallback(() => setDailyReload((n) => n + 1), []);

  // 운동 일지(메모·기분)를 저장한 직후 — 지금 보고 있는 그 날짜의 화면 상태만 새 값으로 바꾼다(다시 받지 않는다).
  // 캐시는 부르는 쪽(saveDailyLog)이 고친다.
  const patchDaily = useCallback((date: string, patch: Pick<DailyActivityResponse, 'memo' | 'mood'>) => {
    setDaily((d) => (d && d.date === date ? { ...d, ...patch } : d));
  }, []);

  return { daily, dailyLoading, dailyError, reloadDaily, patchDaily };
}
