/**
 * 홈 화면 — 화면을 나눈 뒤에도(2026-12-09) 섹션이 그대로 그려지고 동작하는지.
 *
 * - 통계 카드·운동 약속·친구 현황·알림 배지·오늘의 운동 목록이 보인다
 * - 일별 목록 조회가 실패하면 «기록 없음» 이 아니라 다시 시도를 보이고, 누르면 다시 받는다
 * - 목표가 없으면 2·3·4회를 고를 수 있고, 고르면 저장된 목표가 보인다
 *
 * 라우터·서버는 가짜로 대체한다. 파일 위치가 app/ 밖인 이유는 exerciseBack.test.tsx 참고.
 */
import React from 'react';
import { act, cleanup, render, screen, waitFor, fireEvent } from '@testing-library/react-native';

const mockGetDaily = jest.fn();
const mockGetGoals = jest.fn();
const mockCreateGoal = jest.fn();
const mockDeleteGoal = jest.fn();
const mockAlert = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ back: jest.fn(), replace: jest.fn(), push: jest.fn() }),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
// 커뮤니티 스위치(constants/features.ts) — 출시 빌드는 꺼짐이다. 시험마다 켜고 끈다.
const mockCommunity = { on: true };
jest.mock('@/constants/features', () => ({
  get COMMUNITY_ENABLED() {
    return mockCommunity.on;
  },
}));
jest.mock('react-native-calendars', () => ({ Calendar: () => null }));
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: jest.fn() }));
jest.mock('@/stores/authStore', () => ({
  useAuthStore: (sel: (s: { isAuthenticated: boolean }) => unknown) => sel({ isAuthenticated: true }),
}));
jest.mock('@/components/home/NextSessionCard', () => () => null);
jest.mock('@/components/social/FriendStatusList', () => {
  const { Text } = require('react-native');
  return ({ statuses }: { statuses: { nickname: string }[] }) => <Text>{statuses.map((s) => s.nickname).join(',')}</Text>;
});
jest.mock('@/services/reportService', () => ({
  reportService: {
    getCalendar: jest.fn(() => Promise.resolve({
      data: { monthlyExerciseDays: 5, totalAvgSyncRate: 77, consecutiveDays: 2, records: [] },
    })),
    getDaily: (...a: unknown[]) => mockGetDaily(...a),
  },
}));
jest.mock('@/services/goalService', () => ({
  goalService: {
    getGoals: (...a: unknown[]) => mockGetGoals(...a),
    createWeeklySessionsGoal: (...a: unknown[]) => mockCreateGoal(...a),
    updateGoal: jest.fn(),
    deleteGoal: (...a: unknown[]) => mockDeleteGoal(...a),
  },
}));
jest.mock('@/services/friendService', () => ({
  friendService: { getStatuses: jest.fn(() => Promise.resolve({ data: [{ nickname: '친구A' }] })) },
}));
jest.mock('@/services/notificationService', () => ({
  notificationService: { unreadCount: jest.fn(() => Promise.resolve({ data: { count: 12 } })) },
}));

import HomeScreen from '@/app/(tabs)/index';
import { queryClient } from '@/lib/queryClient';
import { invalidateRecords } from '@/utils/recordsVersion';

const DAILY = {
  totalWorkouts: 1,
  sessions: [{ sessionId: 7, exerciseName: '스쿼트', setSummary: '1세트 · 10회', syncRate: 81.4, scoreAvailable: true, measured: true }],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockCommunity.on = true;
  queryClient.clear();
  mockGetGoals.mockResolvedValue({ data: [] });
  mockGetDaily.mockResolvedValue({ data: DAILY });
});

// 쿼리 캐시가 남기는 정리 타이머가 jest 를 붙잡지 않게 시험마다 비운다.
// 화면을 먼저 내린다 — 떠 있는 채로 캐시를 비우면 정리 타이머(gcTime)가 남아 jest 가 끝나지 않는다.
afterEach(async () => { await cleanup(); queryClient.clear(); });

it('섹션을 모두 그린다', async () => {
  await render(<HomeScreen />);

  await waitFor(() => expect(screen.getByText('77%')).toBeTruthy());
  expect(screen.getByText('5일')).toBeTruthy();
  expect(screen.getByText('9+')).toBeTruthy();
  expect(screen.getByText('친구A')).toBeTruthy();
  expect(screen.getByText('최근 7일 목표를 정해볼까요?')).toBeTruthy();
  await waitFor(() => expect(screen.getByText('총 1개의 운동')).toBeTruthy());
  expect(screen.getByText('스쿼트')).toBeTruthy();
  expect(screen.getByLabelText('싱크로율 81%, 좋아요')).toBeTruthy(); // 색 말고 말로도 단계를 안다(#1549)
  expect(screen.getByText('운동 촬영 가이드')).toBeTruthy();
});

it('그날 목록은 서버가 준 종목 기준으로 말한다(#1549)', async () => {
  const session = { ...DAILY.sessions[0], syncRate: 72, syncGoodThreshold: 70, syncWarnThreshold: 50 };
  mockGetDaily.mockResolvedValue({ data: { ...DAILY, sessions: [session] } });
  await render(<HomeScreen />);

  await waitFor(() => expect(screen.getByLabelText('싱크로율 72%, 좋아요')).toBeTruthy()); // 기본 기준이면 «조금 더»
});

it('커뮤니티를 끄면 친구 현황·알림 종을 그리지 않고 서버에도 묻지 않는다', async () => {
  mockCommunity.on = false;
  const { friendService } = require('@/services/friendService');
  const { notificationService } = require('@/services/notificationService');

  await render(<HomeScreen />);

  await waitFor(() => expect(screen.getByText('77%')).toBeTruthy());
  await waitFor(() => expect(screen.getByText('총 1개의 운동')).toBeTruthy());
  expect(screen.queryByText('최신 모임 운동 현황')).toBeNull();
  expect(screen.queryByText('친구A')).toBeNull();
  expect(screen.queryByText('9+')).toBeNull();
  expect(friendService.getStatuses).not.toHaveBeenCalled();
  expect(notificationService.unreadCount).not.toHaveBeenCalled();
});

it('일별 목록이 실패하면 다시 시도를 보이고, 누르면 다시 받는다', async () => {
  mockGetDaily.mockRejectedValueOnce({ response: { status: 500 } });
  await render(<HomeScreen />);

  await waitFor(() => expect(screen.getByText('운동 기록을 불러오지 못했어요.')).toBeTruthy());
  expect(screen.queryByText('운동 기록이 없어요')).toBeNull();
  fireEvent.press(screen.getByText('다시 시도'));
  await waitFor(() => expect(screen.getByText('총 1개의 운동')).toBeTruthy());
  expect(mockGetDaily).toHaveBeenCalledTimes(2);
});

it('기록이 바뀌면(운동 종료·삭제) 떠 있는 홈이 달력과 목록을 한 번씩 다시 받고, 받은 목록은 지우지 않는다', async () => {
  const { reportService } = require('@/services/reportService');
  await render(<HomeScreen />);
  await waitFor(() => expect(screen.getByText('총 1개의 운동')).toBeTruthy());
  await waitFor(() => expect(screen.getByText('77%')).toBeTruthy());
  expect(mockGetDaily).toHaveBeenCalledTimes(1);
  expect(reportService.getCalendar).toHaveBeenCalledTimes(1);

  mockGetDaily.mockRejectedValueOnce({ response: { status: 500 } });
  await act(async () => { invalidateRecords(); });
  await waitFor(() => expect(screen.getByText('새로 불러오지 못해 전에 받은 기록을 보여드려요.')).toBeTruthy());
  expect(screen.getByText('스쿼트')).toBeTruthy();
  expect(mockGetDaily).toHaveBeenCalledTimes(2);
  expect(reportService.getCalendar).toHaveBeenCalledTimes(2);
});

it('목표를 고르면 저장하고 진행 상황을 보인다', async () => {
  mockCreateGoal.mockResolvedValue({
    data: { id: 1, goalType: 'WEEKLY_SESSIONS', currentValue: 1, targetValue: 3, status: 'IN_PROGRESS' },
  });
  await render(<HomeScreen />);

  await waitFor(() => expect(screen.getByText('3회')).toBeTruthy());
  fireEvent.press(screen.getByText('3회'));
  await waitFor(() => expect(screen.getByText('최근 7일 1 / 3회 완료')).toBeTruthy());
  expect(screen.getByText(/^2회 남았어요\./)).toBeTruthy();
  expect(mockCreateGoal).toHaveBeenCalledWith(3);
  expect(screen.getByText('목표 변경')).toBeTruthy();

  // 바꾸지 않고 닫을 수 있다
  await fireEvent.press(screen.getByText('목표 변경'));
  await fireEvent.press(screen.getByLabelText('목표 변경 취소'));
  await waitFor(() => expect(screen.getByText('목표 변경')).toBeTruthy());
  expect(mockCreateGoal).toHaveBeenCalledTimes(1);
});

it('통계를 받기 전에는 0일·0% 가 아니라 - 를 보인다', async () => {
  const { reportService } = require('@/services/reportService');
  reportService.getCalendar.mockReturnValueOnce(new Promise(() => {}));
  await render(<HomeScreen />);

  expect(screen.getAllByText('-')).toHaveLength(3);
  expect(screen.queryByText('0일')).toBeNull();
  expect(screen.queryByText('0%')).toBeNull();
});

it('목표는 묻지 않고 지우고, «되돌리기» 로 같은 횟수를 되살린다', async () => {
  const goal = { id: 1, goalType: 'WEEKLY_SESSIONS', currentValue: 1, targetValue: 4, status: 'IN_PROGRESS' };
  mockGetGoals.mockResolvedValue({ data: [goal] });
  mockDeleteGoal.mockResolvedValue({});
  mockCreateGoal.mockResolvedValue({ data: { ...goal, id: 2 } });
  await render(<HomeScreen />);

  await waitFor(() => expect(screen.getByText('목표 삭제')).toBeTruthy());
  await fireEvent.press(screen.getByText('목표 삭제'));
  await waitFor(() => expect(screen.getByText('일주일 4회 목표를 지웠어요.')).toBeTruthy());
  expect(mockAlert).not.toHaveBeenCalled();
  expect(mockDeleteGoal).toHaveBeenCalledWith(1);

  await fireEvent.press(screen.getByLabelText('목표 삭제 되돌리기'));
  await waitFor(() => expect(screen.getByText('최근 7일 1 / 4회 완료')).toBeTruthy());
  expect(mockCreateGoal).toHaveBeenCalledWith(4);
  expect(screen.queryByText('되돌리기')).toBeNull();
});
