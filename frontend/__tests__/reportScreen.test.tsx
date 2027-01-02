/**
 * 리포트 상세 화면 — 화면을 나눈 뒤에도(2026-12-09) 섹션이 모두 그대로 그려지는지.
 *
 * - 리포트가 아직 만들어지는 중(404)이면 «정리하고 있어요» 를 보이고 다시 묻는다
 * - 리포트가 오면 요약·채점 축·싱크로율·회차별 추이·교정 집계·Worst·AI 안전 리포트가 모두 보인다
 * - 끝까지 못 찾으면(404) «찾을 수 없어요» 를 보인다
 *
 * 라우터·서버는 가짜로 대체한다. 파일 위치가 app/ 밖인 이유는 exerciseBack.test.tsx 참고.
 */
import React from 'react';
import { cleanup, render, screen, waitFor, act } from '@testing-library/react-native';

const mockGetReport = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ id: '7' }),
  useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]),
}));
jest.mock('expo-print', () => ({ printAsync: jest.fn(), printToFileAsync: jest.fn() }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock('@/utils/alert', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: jest.fn() }));
jest.mock('@/lib/motion/recorder', () => ({ motionRecorder: { hasRepsFor: () => false, clear: jest.fn() } }));
jest.mock('@/components/social/ShareSessionSheet', () => () => null);
jest.mock('@/components/report/FeedbackTimeline', () => () => null);
jest.mock('@/components/report/PoseSnapshot', () => () => null);
jest.mock('@/services/reportService', () => ({
  reportService: { getSessionReport: (...a: unknown[]) => mockGetReport(...a) },
}));
jest.mock('@/services/exercisesService', () => ({
  exercisesService: {
    getSessionFeedbackSummary: jest.fn(() => Promise.resolve({
      data: { totalCount: 3, byType: [{ feedbackType: 'KNEE_VALGUS', count: 3, avgSyncRate: 61.2, minSyncRate: 55 }] },
    })),
    deleteSession: jest.fn(),
  },
}));

import { queryClient } from '@/lib/queryClient';
import ReportScreen from '@/app/report/[id]';

const REPORT = {
  sessionId: 7,
  startTime: '2026-12-09T10:00:00',
  avgSyncRate: 72,
  totalReps: 3,
  rejectedReps: 1,
  rejectedRepsByReason: { NO_BOTTOM: 1 },
  workoutMinutes: 4,
  caloriesBurned: 12.4,
  scoreAvailable: true,
  measurementStatus: 'MEASURED',
  completedWithoutAi: false,
  comparisonWithPrevious: { syncRateDiff: 2.5, workoutMinutesDiff: -1, caloriesDiff: null },
  syncRateDetails: [{ exerciseId: 1, name: '스쿼트', setInfo: '1세트 · 3회', syncRate: 72 }],
  sets: [{ setNo: 1, reps: 3, avgSyncRate: 72 }],
  repTrend: [
    { repNumber: 1, syncRate: 80, timeStamp: '00:05', counted: true },
    { repNumber: 2, syncRate: 63, timeStamp: '00:10', counted: true },
    { repNumber: null, attemptNumber: 1, syncRate: 40, timeStamp: '00:12', counted: false, rejectReason: 'NO_BOTTOM' },
  ],
  squatDepthAnalysis: { depthScore: 82, depthGrade: 'GOOD', narrative: ['깊이가 충분했어요'], repDepths: [], targetKneeDeg: 95 },
  lungeDepthAnalysis: null,
  lungeStepLengthAnalysis: null,
  worstSection: { repNumber: 2, exerciseName: '스쿼트', timeStamp: '00:10', reason: '무릎이 안쪽으로 모였어요', jointCoordinates: null },
  aiSafetyReport: '무릎 정렬에 주의하세요',
};

// 화면을 먼저 내린다 — 떠 있는 채로 캐시를 비우면 정리 타이머(gcTime)가 남아 jest 가 끝나지 않는다.
afterEach(async () => { await cleanup(); queryClient.clear(); });
beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
});

it('리포트의 섹션을 모두 그린다', async () => {
  mockGetReport.mockResolvedValue({ data: REPORT });
  await render(<ReportScreen />);

  await waitFor(() => expect(screen.getByText('평균 싱크로율')).toBeTruthy());
  expect(screen.getByText('센 횟수 · 횟수 제외 1')).toBeTruthy();
  expect(screen.getByText(/^1회는 횟수에서 뺐어요/)).toBeTruthy();
  expect(screen.getByText('지난번 대비 싱크로율')).toBeTruthy();
  expect(screen.getByText('스쿼트 깊이 정확도')).toBeTruthy();
  expect(screen.getByText('82점')).toBeTruthy();
  // 종목도 세트도 하나면 평균을 다시 보여 주지 않는다
  expect(screen.queryByText('종목별 싱크로율')).toBeNull();
  expect(screen.getByText('오늘의 코칭')).toBeTruthy();
  expect(screen.getByText('회차별 싱크로율')).toBeTruthy();
  expect(screen.getByText(/가장 낮았던 2회차\(63%\)/)).toBeTruthy();
  expect(screen.getByText(/회색 ✕ = 횟수 제외/)).toBeTruthy();
  await waitFor(() => expect(screen.getByText(/자세 교정 알림 · 총 3회/)).toBeTruthy());
  expect(screen.getByText('가장 낮았던 구간')).toBeTruthy();
  expect(screen.getByText('무릎이 안쪽으로 모였어요')).toBeTruthy();
  expect(screen.getByText('무릎 정렬에 주의하세요')).toBeTruthy();
  expect(screen.getByText('이 운동 기록 삭제')).toBeTruthy();
});

it('리포트가 만들어지는 중(404)이면 기다렸다가 다시 묻는다', async () => {
  jest.useFakeTimers();
  mockGetReport
    .mockRejectedValueOnce({ response: { status: 404 } })
    .mockResolvedValueOnce({ data: REPORT });
  await render(<ReportScreen />);

  await waitFor(() => expect(screen.getByText(/정리하고 있어요/)).toBeTruthy());
  await act(async () => { jest.advanceTimersByTime(1500); });
  await waitFor(() => expect(screen.getByText('회차별 싱크로율')).toBeTruthy());
  expect(mockGetReport).toHaveBeenCalledTimes(2);
});

it('끝까지 못 찾으면 «찾을 수 없어요» 와 «다시 시도» 를 보인다', async () => {
  jest.useFakeTimers();
  mockGetReport.mockRejectedValue({ response: { status: 404 } });
  await render(<ReportScreen />);

  for (let i = 0; i < 12; i++) {
    await act(async () => { jest.advanceTimersByTime(1500); });
  }
  await waitFor(() => expect(screen.getByText(/보고서를 아직 찾을 수 없어요/)).toBeTruthy());
  expect(mockGetReport).toHaveBeenCalledTimes(12);
  expect(screen.getByLabelText('다시 시도')).toBeTruthy();
});
