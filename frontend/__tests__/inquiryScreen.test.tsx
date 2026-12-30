/** 1:1 문의(문서 42) — 보내기, 실패하면 쓴 내용 유지, 답변 보기와 읽음 처리, 불러오기 실패. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockList = jest.fn();
const mockCreate = jest.fn();
const mockRead = jest.fn();
const mockAlert = jest.fn();
const mockCollect = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useRouter: () => ({ back: jest.fn() }), useFocusEffect: (cb: () => void) => useEffect(cb, [cb]) };
});
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: () => {} }));
jest.mock('@/services/inquiryService', () => ({
  inquiryService: { list: () => mockList(), create: (d: unknown) => mockCreate(d), markRead: (t: string) => mockRead(t) },
}));

jest.mock('@/lib/diagnostics', () => ({
  collectDiagnostics: () => mockCollect(),
  diagnosticLines: (d: { device: string }) => [`기기: ${d.device}`],
}));

import InquiryScreen from '@/app/inquiry';
import { queryClient } from '@/lib/queryClient';

afterEach(async () => { await cleanup(); queryClient.clear(); });

const inquiry = (over: object) => ({
  id: 1, category: 'BUG', content: '횟수가 안 세져요', createdAt: '2026-12-24T09:00:00', answer: null, answeredAt: null, unread: false, ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockRead.mockResolvedValue({});
  mockCollect.mockRejectedValue(new Error('못 모음')); // 못 모아도 문의는 보낸다
});

it('처음이면 바로 쓸 수 있고, 종류와 내용을 채워야 보내진다', async () => {
  mockList.mockResolvedValue({ data: [] });
  mockCreate.mockResolvedValue({ data: inquiry({}) });
  await render(<InquiryScreen />);
  await waitFor(() => expect(screen.getByTestId('inquiry-content')).toBeTruthy());

  await fireEvent.changeText(screen.getByTestId('inquiry-content'), '  횟수가 안 세져요 ');
  await fireEvent.press(screen.getByTestId('inquiry-send'));
  expect(mockCreate).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole('radio', { name: '오류 신고' }));
  await fireEvent.press(screen.getByTestId('inquiry-send'));
  await waitFor(() => expect(screen.getByText('답변 대기')).toBeTruthy());
  expect(mockCreate).toHaveBeenCalledWith({ category: 'BUG', content: '횟수가 안 세져요' });
  expect(screen.queryByTestId('inquiry-content')).toBeNull();
  expect(mockRead).not.toHaveBeenCalled();
});

it('보내지 못하면 서버가 준 이유를 보여 주고 쓴 내용을 남긴다', async () => {
  mockList.mockResolvedValue({ data: [] });
  mockCreate.mockRejectedValue({ response: { status: 409, data: { code: 'IQ001', message: '답변을 기다리는 문의가 많아요' } } });
  await render(<InquiryScreen />);
  await waitFor(() => expect(screen.getByTestId('inquiry-content')).toBeTruthy());
  await fireEvent.changeText(screen.getByTestId('inquiry-content'), '문의 내용');
  await fireEvent.press(screen.getByRole('radio', { name: '계정' }));
  await fireEvent.press(screen.getByTestId('inquiry-send'));
  await waitFor(() => expect(mockAlert).toHaveBeenCalledWith('문의를 보내지 못했어요', '답변을 기다리는 문의가 많아요'));
  expect(screen.getByTestId('inquiry-content').props.value).toBe('문의 내용');
});

it('답변을 보여 주고, 보인 것 중 가장 늦은 답변까지만 읽음으로 보낸다', async () => {
  mockList.mockResolvedValue({ data: [
    inquiry({ id: 3 }),
    inquiry({ id: 2, answer: '두 번째 답', answeredAt: '2026-12-24T11:00:00', unread: true }),
    inquiry({ id: 1, answer: '첫 번째 답', answeredAt: '2026-12-24T10:00:00', unread: true }),
  ] });
  await render(<InquiryScreen />);
  await waitFor(() => expect(screen.getByText('두 번째 답')).toBeTruthy());
  expect(screen.getAllByText('새 답변')).toHaveLength(2);
  expect(mockRead).toHaveBeenCalledTimes(1);
  expect(mockRead).toHaveBeenCalledWith('2026-12-24T11:00:00');
  expect(screen.queryByTestId('inquiry-content')).toBeNull(); // 이미 문의가 있으면 «문의 쓰기» 를 눌러야 열린다
  await fireEvent.press(screen.getByTestId('inquiry-write'));
  expect(screen.getByTestId('inquiry-content')).toBeTruthy();
});

it('불러오지 못하면 «문의가 없다» 로 보이지 않고 다시 시도할 수 있다', async () => {
  mockList.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ data: [inquiry({})] });
  await render(<InquiryScreen />);
  await waitFor(() => expect(screen.getByText('문의 내역을 불러오지 못했어요.')).toBeTruthy());
  await fireEvent.press(screen.getByText('다시 시도'));
  await waitFor(() => expect(screen.getByText('횟수가 안 세져요')).toBeTruthy());
});

it('다시 들어오면 지난 목록을 먼저 보여 주고 새로 받는다. 읽음은 새로 받은 답변에만 보낸다', async () => {
  mockList.mockResolvedValueOnce({ data: [inquiry({ answer: '첫 답', answeredAt: '2026-12-24T10:00:00', unread: true })] });
  await render(<InquiryScreen />);
  await waitFor(() => expect(screen.getByText('첫 답')).toBeTruthy());
  expect(mockRead).toHaveBeenCalledTimes(1);
  await cleanup();

  let arrive: (v: unknown) => void = () => {};
  mockList.mockReturnValueOnce(new Promise((r) => { arrive = r; }));
  await render(<InquiryScreen />);
  expect(screen.getByText('첫 답')).toBeTruthy();
  expect(mockList).toHaveBeenCalledTimes(2);
  await act(async () => arrive({ data: [inquiry({ answer: '고친 답', answeredAt: '2026-12-24T10:00:00' })] }));
  await waitFor(() => expect(screen.getByText('고친 답')).toBeTruthy());
  expect(mockRead).toHaveBeenCalledTimes(1);
});

it('기기 정보를 보여 준 대로 보내고, 체크를 풀면 보내지 않는다 (#1507)', async () => {
  mockList.mockResolvedValue({ data: [] });
  mockCreate.mockRejectedValue({}); // 화면을 그대로 두고 두 번 보낸다
  mockCollect.mockResolvedValue({ device: 'SM-S918N' });
  await render(<InquiryScreen />);
  await waitFor(() => expect(screen.getByText('기기: SM-S918N')).toBeTruthy());
  await fireEvent.changeText(screen.getByTestId('inquiry-content'), '안 돼요');
  await fireEvent.press(screen.getByRole('radio', { name: '오류 신고' }));
  await fireEvent.press(screen.getByTestId('inquiry-send'));
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
  expect(mockCreate).toHaveBeenLastCalledWith({ category: 'BUG', content: '안 돼요', diagnostics: { device: 'SM-S918N' } });

  await fireEvent.press(screen.getByTestId('inquiry-attach'));
  await fireEvent.press(screen.getByTestId('inquiry-send'));
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2));
  expect(mockCreate).toHaveBeenLastCalledWith({ category: 'BUG', content: '안 돼요' });
});

it('«운동·자세 분석» 을 고르면 스스로 풀 방법을 먼저 보여 주고, 그대로 보낼 수도 있다 (#1472)', async () => {
  mockList.mockResolvedValue({ data: [] });
  mockCreate.mockResolvedValue({ data: inquiry({ category: 'WORKOUT' }) });
  await render(<InquiryScreen />);
  await waitFor(() => expect(screen.getByTestId('inquiry-content')).toBeTruthy());
  await fireEvent.press(screen.getByRole('radio', { name: '오류 신고' }));
  expect(screen.queryByTestId('inquiry-tips')).toBeNull();
  await fireEvent.press(screen.getByRole('radio', { name: '운동·자세 분석' }));
  expect(screen.getByText(/런지는 완전한 옆에서/)).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('inquiry-content'), '그래도 안 세져요');
  await fireEvent.press(screen.getByTestId('inquiry-send'));
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
});
