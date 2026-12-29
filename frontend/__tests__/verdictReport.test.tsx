/**
 * «이 판정이 틀렸어요» (docs/decisions/verdict-report.md).
 * - 회차와 이유를 고르면 그대로 보내고, 보낸 회차에 «알림» 이 붙는다
 * - 세지 않은 시도에는 «세지 않았어요» 만 나온다 · 관리자가 확인한 회차는 다시 못 보낸다
 * - 실패하면 이유를 창 안에 보이고 고른 것을 남긴다 · 목록을 못 받으면(옛 서버) 버튼이 없다
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockList = jest.fn();
const mockSend = jest.fn();
jest.mock('expo-router', () => ({
  useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]),
}));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: jest.fn() }));
jest.mock('@/services/reportService', () => ({
  reportService: {
    getVerdictReports: (...a: unknown[]) => mockList(...a),
    reportVerdict: (...a: unknown[]) => mockSend(...a),
  },
}));

import { queryClient } from '@/lib/queryClient';
import VerdictReport from '@/components/report/VerdictReport';

const REPS = [
  { repNumber: 1, syncRate: 80, timeStamp: '00:05', counted: true },
  { repNumber: null, attemptNumber: 1, syncRate: 40, timeStamp: '00:12', counted: false },
] as any;

const openSheet = async () => {
  await render(<VerdictReport sessionId={7} reps={REPS} />);
  await fireEvent.press(await screen.findByText(/이 판정이 틀렸어요/));
};

afterEach(async () => { await cleanup(); queryClient.clear(); });
beforeEach(() => {
  jest.clearAllMocks();
  mockList.mockResolvedValue({ data: [] });
  mockSend.mockImplementation((_id, body) => Promise.resolve({ data: { ...body, reviewed: false } }));
});

it('회차와 이유를 골라 보내면 그 회차에 «알림» 이 붙는다', async () => {
  await openSheet();
  await fireEvent.press(screen.getByLabelText('1회차, 80%'));
  await fireEvent.press(screen.getByText('보내기')); // 이유를 고르기 전에는 안 보낸다
  expect(mockSend).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('한 회가 아닌데 셌어요'));
  await fireEvent.press(screen.getByText('보내기'));
  await waitFor(() => expect(screen.getByText('알려 주셔서 고마워요')).toBeTruthy());
  expect(mockSend).toHaveBeenCalledWith(7, { counted: true, repNo: 1, reason: 'NOT_A_REP' });

  await fireEvent.press(screen.getByText('닫기'));
  await fireEvent.press(await screen.findByText('이 판정이 틀렸어요 · 1개 알림'));
  expect(screen.getByLabelText('1회차, 80%, 이미 알림')).toBeTruthy();
});

it('세지 않은 시도에는 «세지 않았어요» 만 나오고 바로 보낼 수 있다', async () => {
  await openSheet();
  await fireEvent.press(screen.getByLabelText('횟수 제외 1, 40%'));
  expect(screen.queryByText('자세가 괜찮았는데 점수가 낮아요')).toBeNull();
  await fireEvent.press(screen.getByText('보내기'));
  await waitFor(() => expect(mockSend).toHaveBeenCalledWith(7, { counted: false, repNo: 1, reason: 'SHOULD_COUNT' }));
});

it('관리자가 확인한 회차는 다시 보낼 수 없다', async () => {
  mockList.mockResolvedValue({ data: [{ counted: true, repNo: 1, reason: 'NOT_A_REP', reviewed: true }] });
  await openSheet();
  await fireEvent.press(screen.getByLabelText('1회차, 80%, 이미 알림'));
  expect(screen.getByText('이미 확인한 회차예요.')).toBeTruthy();
  await fireEvent.press(screen.getByText('보내기'));
  expect(mockSend).not.toHaveBeenCalled();
});

it('실패하면 이유를 보이고 다시 보낼 수 있다', async () => {
  mockSend.mockRejectedValueOnce({ message: 'network' });
  await openSheet();
  await fireEvent.press(screen.getByLabelText('1회차, 80%'));
  await fireEvent.press(screen.getByText('자세가 괜찮았는데 점수가 낮아요'));
  await fireEvent.press(screen.getByText('보내기'));
  await waitFor(() => expect(screen.getByText(/보내지 못했어요/)).toBeTruthy());
  await fireEvent.press(screen.getByText('보내기'));
  await waitFor(() => expect(screen.getByText('알려 주셔서 고마워요')).toBeTruthy());
});

it('보낸 목록을 못 받으면(옛 서버) 버튼이 없다', async () => {
  mockList.mockRejectedValue({ response: { status: 404 } });
  await render(<VerdictReport sessionId={7} reps={REPS} />);
  await waitFor(() => expect(mockList).toHaveBeenCalled());
  expect(screen.queryByText(/이 판정이 틀렸어요/)).toBeNull();
});
