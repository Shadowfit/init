/** 공지사항(문서 43) — 목록·펼치기, 불러오기 실패, 마이페이지 «새 공지» 판정. */
import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockList = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn() }),
  useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]),
}));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: () => {} }));
jest.mock('@/services/noticeService', () => ({ noticeService: { list: () => mockList() } }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

import NoticesScreen from '@/app/notices';
import { hasNewNotice, markNoticesSeen } from '@/lib/noticeSeen';
import { queryClient } from '@/lib/queryClient';

const notice = (id: number, day: string, over = {}) => ({
  id, title: `공지 ${id}`, content: `본문 ${id}`, pinned: false, publishedAt: `2026-12-${day}T09:00:00`, ...over,
});

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
});
afterEach(async () => {
  await cleanup();
  queryClient.clear();
});

it('제목을 누르면 본문이 펼쳐지고, 열어 본 뒤에는 새 공지가 아니다', async () => {
  const list = [notice(1, '01', { pinned: true }), notice(2, '20')];
  mockList.mockResolvedValue(list);
  expect(await hasNewNotice(list)).toBe(true);
  await render(<NoticesScreen />);
  await waitFor(() => expect(screen.getByText('공지 2')).toBeTruthy());
  expect(screen.queryByText('본문 1')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '고정된 공지, 공지 1' }));
  expect(screen.getByText('본문 1')).toBeTruthy();
  await waitFor(async () => expect(await hasNewNotice(list)).toBe(false));
  expect(await hasNewNotice([...list, notice(3, '21')])).toBe(true);
});

it('최신 글을 내려도 이미 본 데까지는 지켜진다', async () => {
  await markNoticesSeen([notice(1, '01'), notice(2, '20')]);
  await markNoticesSeen([notice(1, '01')]);
  expect(await hasNewNotice([notice(2, '20')])).toBe(false);
  expect(await hasNewNotice([])).toBe(false);
});

it('불러오지 못하면 «공지가 없다» 로 보이지 않고 다시 시도할 수 있다', async () => {
  mockList.mockRejectedValue(new Error('network'));
  await render(<NoticesScreen />);
  await waitFor(() => expect(screen.getByText('공지사항을 불러오지 못했어요.')).toBeTruthy(), { timeout: 8000 });
  expect(screen.queryByText('공지사항이 없어요.')).toBeNull();
  mockList.mockResolvedValue([notice(5, '22')]);
  await fireEvent.press(screen.getByText('다시 시도'));
  await waitFor(() => expect(screen.getByText('공지 5')).toBeTruthy());
}, 15000);
