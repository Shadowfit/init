/** 알림함 — 캐시 먼저 보여 주기, 첫 페이지만 새로 받기, 다음 페이지 실패·재시도, 읽음 표시. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockList = jest.fn();
const mockRead = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useRouter: () => ({ back: jest.fn() }), useFocusEffect: (cb: () => void) => useEffect(cb, [cb]) };
});
jest.mock('@/components/ui/CommunityRoute', () => ({ __esModule: true, default: ({ children }: { children: unknown }) => children }));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: () => {} }));
jest.mock('@/services/notificationService', () => ({
  notificationService: { list: (p: number, s: number) => mockList(p, s), markRead: (id: number) => mockRead(id) },
}));

import NotificationsScreen from '@/app/notifications';
import { queryClient } from '@/lib/queryClient';

const noti = (id: number, over: object = {}) => ({
  id, type: 'CHEER', senderUsername: `보낸이${id}`, message: `응원${id}`, createdAt: '2026-12-24T09:00:00', read: false, ...over,
});
const page = (content: object[], totalPages = 1) => ({ data: { content, totalPages } });
const reachEnd = (text: string) => fireEvent(screen.getByText(text), 'endReached', { distanceFromEnd: 0 });

beforeEach(() => { jest.clearAllMocks(); mockRead.mockResolvedValue({}); });
afterEach(async () => { await cleanup(); queryClient.clear(); });

it('처음에는 첫 페이지를 한 번만 받는다', async () => {
  mockList.mockResolvedValue(page([noti(1)]));
  await render(<NotificationsScreen />);
  await waitFor(() => expect(screen.getByText('응원1')).toBeTruthy());
  expect(mockList.mock.calls).toEqual([[0, 20]]);
});

it('다시 들어오면 지난 목록을 먼저 보여 주고 첫 페이지만 새로 받는다', async () => {
  mockList.mockImplementation((p: number) => Promise.resolve(page([noti(p + 1)], 2)));
  await render(<NotificationsScreen />);
  await waitFor(() => expect(screen.getByText('응원1')).toBeTruthy());
  await reachEnd('응원1');
  await waitFor(() => expect(screen.getByText('응원2')).toBeTruthy());
  await cleanup();
  mockList.mockClear();

  let arrive: (v: unknown) => void = () => {};
  mockList.mockReturnValueOnce(new Promise((r) => { arrive = r; }));
  await render(<NotificationsScreen />);
  expect(screen.getByText('응원1')).toBeTruthy();
  await act(async () => arrive(page([noti(9)], 1)));
  await waitFor(() => expect(screen.getByText('응원9')).toBeTruthy());
  expect(screen.queryByText('응원1')).toBeNull();
  expect(mockList.mock.calls).toEqual([[0, 20]]);
});

it('다음 페이지를 못 받으면 보이던 것은 두고, 다시 시도하면 그 페이지부터 받는다', async () => {
  mockList.mockResolvedValueOnce(page([noti(1)], 2)).mockRejectedValueOnce({ response: { status: 500 } }).mockResolvedValueOnce(page([noti(2)], 2));
  await render(<NotificationsScreen />);
  await waitFor(() => expect(screen.getByText('응원1')).toBeTruthy());
  await reachEnd('응원1');
  await waitFor(() => expect(screen.getByText('알림을 더 불러오지 못했어요.')).toBeTruthy());
  await reachEnd('응원1'); // 실패한 뒤에는 스크롤만으로 다시 부르지 않는다
  expect(mockList).toHaveBeenCalledTimes(2);

  await fireEvent.press(screen.getByText('다시 시도'));
  await waitFor(() => expect(screen.getByText('응원2')).toBeTruthy());
  expect(screen.getByText('응원1')).toBeTruthy();
  expect(mockList.mock.calls.map((c) => c[0])).toEqual([0, 1, 1]);
});

it('처음부터 못 받은 것과 비어 있는 것을 구분한다', async () => {
  mockList.mockRejectedValueOnce({ response: { status: 500 } }).mockResolvedValueOnce(page([]));
  await render(<NotificationsScreen />);
  await waitFor(() => expect(screen.getByText('알림을 불러오지 못했어요. 네트워크를 확인해주세요.')).toBeTruthy());
  expect(screen.queryByText('아직 받은 알림이 없어요')).toBeNull();
  await fireEvent.press(screen.getByText('다시 시도'));
  await waitFor(() => expect(screen.getByText('아직 받은 알림이 없어요')).toBeTruthy());
});

it('누른 알림은 늦게 온 옛 목록이 와도 읽음으로 남고, 실패하면 되돌린다', async () => {
  mockList.mockResolvedValueOnce(page([noti(1)]));
  await render(<NotificationsScreen />);
  await waitFor(() => expect(screen.getByLabelText('읽지 않음')).toBeTruthy());
  await cleanup();

  let arrive: (v: unknown) => void = () => {};
  mockList.mockReturnValueOnce(new Promise((r) => { arrive = r; }));
  await render(<NotificationsScreen />);
  await fireEvent.press(screen.getByText('응원1'));
  await waitFor(() => expect(screen.queryByLabelText('읽지 않음')).toBeNull());
  await act(async () => arrive(page([noti(1), noti(2)])));
  await waitFor(() => expect(screen.getByText('응원2')).toBeTruthy());
  expect(screen.getAllByLabelText('읽지 않음')).toHaveLength(1);

  mockRead.mockRejectedValueOnce({ response: { status: 500 } });
  await fireEvent.press(screen.getByText('응원2'));
  await waitFor(() => expect(mockRead).toHaveBeenLastCalledWith(2));
  await waitFor(() => expect(screen.getAllByLabelText('읽지 않음')).toHaveLength(1));
});
