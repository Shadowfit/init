/** 색과 막대로만 보이던 것을 화면 읽기가 말로 읽는지(#1422). */
import { trendDescription } from '@/components/report/screen/sections';
import { buildMarkedDates } from '@/components/home/screen/useHomeRecords';
import type { CalendarDay, RepSyncRate } from '@/types/report';

it('회차 막대를 번호·점수·단계로 읽고, 세지 않은 시도를 구분한다', () => {
  const reps = [
    { repNumber: 1, syncRate: 91.6, counted: true },
    { repNumber: 2, syncRate: 59, counted: true },
    { repNumber: null, attemptNumber: 3, syncRate: 40, counted: false },
  ] as unknown as RepSyncRate[];
  expect(trendDescription(reps, { good: 80, warn: 60 }))
    .toBe('회차별 싱크로율 그래프. 1회차 92% 좋아요, 2회차 59% 다시 보기, 횟수 제외 40%');
});

it('달력 점을 점수와 단계로 읽는다. 점수가 없으면 기록만 말한다', () => {
  const marked = buildMarkedDates([
    { date: '2026-12-01', hasRecord: true, dailyAvgSyncRate: 72 },
    { date: '2026-12-02', hasRecord: true, dailyAvgSyncRate: null },
    { date: '2026-12-03', hasRecord: false, dailyAvgSyncRate: null },
  ] as unknown as CalendarDay[]);
  expect(marked['2026-12-01'].accessibilityLabel).toBe('운동 기록 있음, 평균 싱크로율 72%, 조금 더');
  expect(marked['2026-12-02'].accessibilityLabel).toBe('운동 기록 있음');
  expect(marked['2026-12-03']).toBeUndefined();
  // 흑백에서도 갈리는 기호(#1549)
  expect([marked['2026-12-01'].symbol, marked['2026-12-02'].symbol]).toEqual(['▲', '○']);
});
