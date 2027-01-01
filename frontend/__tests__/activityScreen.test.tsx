/**
 * 기록 탭 — 지난 주 넘겨 보기 · 최근 4주 싱크로율 · AI 총평 (2026-12-23).
 *
 * - 이번 주에서는 «다음 주» 가 꺼져 있고, «이전 주» 를 누르면 그 주 월요일로 리포트를 묻는다
 * - AI 총평은 LLM 일 때만 보이고, 준비 중이면 규칙 문장을 보이다가 다시 물어 바꾼다
 * - 점수 없는 주는 0% 가 아니라 «기록 없음», 조회 실패는 «기록 없음» 이 아니라 다시 시도
 */
import React from 'react';
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react-native';

const mockWeekly = jest.fn();
const mockReport = jest.fn();
const mockTrend = jest.fn();
const mockAskStatus = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ push: jest.fn() }),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: jest.fn() }));
jest.mock('@/services/recordQuestionService', () => ({ recordQuestionService: { status: () => mockAskStatus() } }));
jest.mock('@/services/reportService', () => ({
  reportService: {
    getWeeklySummary: (...a: unknown[]) => mockWeekly(...a),
    getWeeklyReport: (...a: unknown[]) => mockReport(...a),
    getIntensityTrend: (...a: unknown[]) => mockTrend(...a),
  },
}));

import ActivityScreen from '@/app/(tabs)/activity';
import { queryClient } from '@/lib/queryClient';
import { invalidateRecords } from '@/utils/recordsVersion';
import { MAX_WEEKS_BACK, weekLabel, weekStartOf } from '@/components/activity/week';

const totals = { activeDays: 3, sessions: 4, totalReps: 52, repWeightedSyncRate: 78.4, sessionWeightedSyncRate: 77, empty: false };
const report = (over: object = {}) => ({
  data: {
    periodStart: weekStartOf(1), periodEnd: weekStartOf(0),
    summary: { thisWeek: totals, lastWeek: totals, sentences: ['이번 주 3일 동안 4번 운동했어요.'] },
    aiSummary: null, aiSummarySource: 'TEMPLATE_FALLBACK', aiGeneratedAt: null, ...over,
  },
});
const trend = (rates: (number | null)[], sufficientData = true) => ({
  data: { sufficientData, weeklyTrend: rates.map((r, i) => ({ weekStart: weekStartOf(3 - i), avgSyncRate: r, totalMinutes: r == null ? 0 : 20 })) },
});

beforeEach(() => {
  jest.clearAllMocks();
  queryClient.clear();
  mockWeekly.mockResolvedValue({ data: { dateRange: '이번 주 범위', totalWorkouts: 2, totalMinutes: 30, totalCalories: 100, dailyLogs: [], todayDetails: [] } });
  mockReport.mockResolvedValue(report());
  mockTrend.mockResolvedValue(trend([null, 64.2, 71, 80.6]));
  mockAskStatus.mockResolvedValue({ data: { enabled: false } });
});
afterEach(() => {
  jest.useRealTimers();
  queryClient.clear();
});

it('«내 기록에 묻기» 는 서버가 켰을 때만 보인다 — 못 물어봤을 때도 숨긴다', async () => {
  await render(<ActivityScreen />);
  await waitFor(() => expect(screen.getByText('운동일지')).toBeTruthy());
  expect(screen.queryByTestId('ask-records')).toBeNull();

  for (const [answer, shown] of [[Promise.reject(new Error('x')), false], [Promise.resolve({ data: { enabled: true } }), true]] as const) {
    answer.catch(() => {});
    mockAskStatus.mockReturnValue(answer);
    await act(async () => { await queryClient.resetQueries({ queryKey: ['record-question'] }).catch(() => {}); });
    await waitFor(() => expect(!!screen.queryByTestId('ask-records')).toBe(shown));
  }
});

async function openLastWeek() {
  await render(<ActivityScreen />);
  await waitFor(() => expect(screen.getByText('이번 주 범위')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('이전 주'));
}

it('주 계산: 월요일 시작, 일요일은 앞 주에 속하고, 해가 바뀌어도 맞다', () => {
  expect(weekStartOf(0, new Date(2026, 11, 23))).toBe('2026-12-21');
  expect(weekStartOf(0, new Date(2026, 11, 27, 23, 59))).toBe('2026-12-21');
  expect(weekStartOf(0, new Date(2026, 11, 21, 0, 0))).toBe('2026-12-21');
  expect(weekStartOf(1, new Date(2027, 0, 5))).toBe('2026-12-28');
  expect(weekLabel('2026-12-14')).toBe('12월 14일 - 20일');
  expect(weekLabel('2026-12-28')).toBe('12월 28일 - 1월 3일');
});

it('4주 추세를 보이고, 점수 없는 주는 0% 가 아니라 기록 없음이다', async () => {
  await render(<ActivityScreen />);
  await waitFor(() => expect(screen.getByText('81%')).toBeTruthy());
  expect(screen.getByText('64%')).toBeTruthy();
  expect(screen.getByText('기록 없음')).toBeTruthy();
  expect(screen.queryByText('0%')).toBeNull();
  expect(screen.getByLabelText('이번 주, 평균 싱크로율 81%, 좋아요, 20분 운동')).toBeTruthy();
});

it('추세 조회가 실패하면 다시 시도를 보이고, 누르면 다시 받는다', async () => {
  mockTrend.mockRejectedValueOnce(new Error('500'));
  await render(<ActivityScreen />);
  await waitFor(() => expect(screen.getByText('싱크로율 추세를 불러오지 못했어요.')).toBeTruthy());
  await fireEvent.press(screen.getByText('다시 시도'));
  await waitFor(() => expect(screen.getByText('81%')).toBeTruthy());
});

it('이전 주를 누르면 그 주를 묻고, 다음 주로 돌아온다', async () => {
  await openLastWeek();
  await waitFor(() => expect(screen.getByText('52회')).toBeTruthy());
  expect(mockReport).toHaveBeenCalledWith(weekStartOf(1));
  expect(screen.getByText(weekLabel(weekStartOf(1)))).toBeTruthy();
  expect(screen.getByText('78%')).toBeTruthy();
  expect(screen.getByText('이번 주 3일 동안 4번 운동했어요.')).toBeTruthy();
  expect(screen.queryByText('AI 총평')).toBeNull();

  await fireEvent.press(screen.getByLabelText('다음 주'));
  await waitFor(() => expect(screen.getByText('이번 주 범위')).toBeTruthy());
  expect(screen.getByLabelText('다음 주').props.accessibilityState.disabled).toBe(true);
  // 30초 안에 돌아오면 다시 받지 않는다.
  await waitFor(() => expect(screen.getByText('81%')).toBeTruthy());
  expect(mockTrend).toHaveBeenCalledTimes(1);
  // 운동을 끝내거나 지우면 바로 다시 받는다.
  await act(async () => { invalidateRecords(); });
  await waitFor(() => expect(mockTrend).toHaveBeenCalledTimes(2));
});

it('이번 주에서는 끝난 주 리포트를 묻지 않는다', async () => {
  await render(<ActivityScreen />);
  await waitFor(() => expect(screen.getByText('81%')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('다음 주'));
  expect(mockReport).not.toHaveBeenCalled();
});

it(`${MAX_WEEKS_BACK}주 전까지만 넘어간다`, async () => {
  await render(<ActivityScreen />);
  await waitFor(() => expect(screen.getByText('이번 주 범위')).toBeTruthy());
  for (let i = 0; i < MAX_WEEKS_BACK + 2; i += 1) await fireEvent.press(screen.getByLabelText('이전 주'));
  await waitFor(() => expect(screen.getByText(weekLabel(weekStartOf(MAX_WEEKS_BACK)))).toBeTruthy());
  expect(screen.getByLabelText('이전 주').props.accessibilityState.disabled).toBe(true);
  expect(mockReport).toHaveBeenCalledTimes(MAX_WEEKS_BACK);
});

it('AI 총평이 준비 중이면 규칙 문장을 보이다가, 다시 물어 총평을 보인다', async () => {
  mockReport
    .mockResolvedValueOnce(report({ aiSummarySource: 'PENDING' }))
    .mockResolvedValue(report({ aiSummarySource: 'LLM', aiSummary: '지난주보다 꾸준해졌어요.' }));
  jest.useFakeTimers();
  await openLastWeek();
  await waitFor(() => expect(screen.getByText('AI 총평을 준비하고 있어요.')).toBeTruthy());
  expect(screen.getByText('이번 주 3일 동안 4번 운동했어요.')).toBeTruthy();
  await act(async () => { await jest.advanceTimersByTimeAsync(5100); });
  await waitFor(() => expect(screen.getByText('지난주보다 꾸준해졌어요.')).toBeTruthy());
  expect(screen.queryByText('AI 총평을 준비하고 있어요.')).toBeNull();
  await act(async () => { await jest.advanceTimersByTimeAsync(60_000); });
  expect(mockReport).toHaveBeenCalledTimes(2);
});

it('AI 총평이 끝내 안 오면 30초 뒤 그만 묻는다', async () => {
  mockReport.mockResolvedValue(report({ aiSummarySource: 'PENDING' }));
  jest.useFakeTimers();
  await openLastWeek();
  await waitFor(() => expect(screen.getByText('AI 총평을 준비하고 있어요.')).toBeTruthy());
  await act(async () => { await jest.advanceTimersByTimeAsync(120_000); });
  expect(mockReport).toHaveBeenCalledTimes(7);
});

it('기록 없는 주와 조회 실패를 구분한다', async () => {
  mockReport.mockRejectedValueOnce(new Error('500'));
  await openLastWeek();
  await waitFor(() => expect(screen.getByText('이 주의 기록을 불러오지 못했어요. 네트워크를 확인해주세요.')).toBeTruthy());
  mockReport.mockResolvedValue(report({ summary: { thisWeek: { ...totals, empty: true }, lastWeek: totals, sentences: [] } }));
  await fireEvent.press(screen.getByText('다시 시도'));
  await waitFor(() => expect(screen.getByText('이 주에는 완료한 운동이 없어요')).toBeTruthy());
});
