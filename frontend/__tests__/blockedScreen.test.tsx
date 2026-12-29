/** 차단한 사용자 목록 (문서 40 §5) — 목록·해제·실패·빈 상태, 커뮤니티를 끈 빌드에서는 열리지 않음. */
import React from 'react';
import { cleanup, render, screen, waitFor, fireEvent } from '@testing-library/react-native';

const mockList = jest.fn();
const mockUnblock = jest.fn();
const mockAlert = jest.fn();
const mockCommunity = { on: true };

jest.mock('expo-router', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    useRouter: () => ({ back: jest.fn() }),
    useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]),
    Redirect: ({ href }: { href: string }) => <Text>{`이동:${href}`}</Text>,
  };
});
jest.mock('@/constants/features', () => ({ get COMMUNITY_ENABLED() { return mockCommunity.on; } }));
jest.mock('@/components/social/CommunityConsentGate', () => ({ children }: { children: unknown }) => children); // 동의 문은 communityConsent.test.tsx 가 본다
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: jest.fn() }));
jest.mock('@/services/moderationService', () => ({
  moderationService: { listBlocked: () => mockList(), unblock: (id: number) => mockUnblock(id) },
}));

import BlockedScreen from '@/app/blocked';
import { queryClient, queryKeys } from '@/lib/queryClient';

const ROWS = [
  { memberId: 2, username: '두리', profileImageUrl: null, blockedAt: '2026-12-24T09:00:00' },
  { memberId: 3, username: '세찬', profileImageUrl: null, blockedAt: '2026-12-20T09:00:00' },
];

afterEach(async () => { await cleanup(); queryClient.clear(); });

beforeEach(() => {
  jest.clearAllMocks();
  mockCommunity.on = true;
  mockList.mockResolvedValue({ data: ROWS });
  mockUnblock.mockResolvedValue({});
});

it('해제하면 그 사람만 목록에서 빠진다', async () => {
  await render(<BlockedScreen />);
  await waitFor(() => expect(screen.getByText('두리')).toBeTruthy());
  expect(screen.getByText('2026.12.24 차단')).toBeTruthy();

  await fireEvent.press(screen.getByLabelText('두리님 차단 해제'));
  await waitFor(() => expect(screen.queryByText('두리')).toBeNull());
  expect(mockUnblock).toHaveBeenCalledWith(2);
  expect(screen.getByText('세찬')).toBeTruthy();
});

it('해제에 실패하면 목록에 남기고 알린다', async () => {
  mockUnblock.mockRejectedValueOnce({ response: { status: 500 } });
  await render(<BlockedScreen />);
  await waitFor(() => expect(screen.getByText('두리')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('두리님 차단 해제'));
  await waitFor(() => expect(mockAlert).toHaveBeenCalledWith('차단을 풀지 못했어요', expect.any(String)));
  expect(screen.getByText('두리')).toBeTruthy();
});

it('못 불러온 것과 비어 있는 것을 구분한다', async () => {
  mockList.mockRejectedValueOnce({ response: { status: 500 } }).mockResolvedValueOnce({ data: [] });
  await render(<BlockedScreen />);
  await waitFor(() => expect(screen.getByText('차단한 사용자를 불러오지 못했어요.')).toBeTruthy());
  expect(screen.queryByText('차단한 사용자가 없어요.')).toBeNull();
  await fireEvent.press(screen.getByText('다시 시도'));
  await waitFor(() => expect(screen.getByText('차단한 사용자가 없어요.')).toBeTruthy());
});

it('커뮤니티를 끈 빌드에서는 홈으로 돌려보내고 조회도 하지 않는다', async () => {
  mockCommunity.on = false;
  await render(<BlockedScreen />);
  expect(screen.getByText('이동:/(tabs)')).toBeTruthy();
  expect(mockList).not.toHaveBeenCalled();
});

it('다시 들어오면 캐시를 보여 주고, 푼 사람은 다시 나타나지 않는다', async () => {
  queryClient.setQueryData(queryKeys.notifications, { pages: [], pageParams: [] });
  await render(<BlockedScreen />);
  await waitFor(() => expect(screen.getByText('두리')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('두리님 차단 해제'));
  await waitFor(() => expect(screen.queryByText('두리')).toBeNull());
  expect(queryClient.getQueryData(queryKeys.notifications)).toBeUndefined();
  await cleanup();

  await render(<BlockedScreen />);
  expect(screen.getByText('세찬')).toBeTruthy();
  expect(screen.queryByText('두리')).toBeNull();
  expect(mockList).toHaveBeenCalledTimes(1);
});
