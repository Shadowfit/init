/**
 * 모임 피드가 길어도 보이는 근처만 그리고, 글 하나를 바꾸면 그 글만 다시 그리는지(#1419).
 * 글 500개를 한 번에 받은 상태로 본다. 스크롤 끊김과 메모리는 휴대폰에서만 잴 수 있다.
 */
import React from 'react';
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react-native';

const mockGetFeed = jest.fn();
const mockRendered: string[] = [];

jest.mock('expo-router', () => {
  const React = require('react');
  const router = { back: jest.fn(), replace: jest.fn(), push: jest.fn() };
  return {
    useRouter: () => router,
    useLocalSearchParams: () => ({ id: '3' }),
    useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]),
  };
});
jest.mock('@/constants/features', () => ({ COMMUNITY_ENABLED: true }));
jest.mock('react-native-calendars', () => ({ Calendar: () => null }));
jest.mock('@/utils/alert', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: jest.fn() }));
jest.mock('@/stores/authStore', () => ({
  useAuthStore: (sel: (s: { user: { memberId: number }; communityAgreed: boolean }) => unknown) => sel({ user: { memberId: 1 }, communityAgreed: true }),
}));
jest.mock('@/components/social/CheerModal', () => () => null);
jest.mock('@/components/social/FriendStatusList', () => () => null);
// 글 하나가 그려질 때마다 시각을 한 번 만든다 — 그걸로 어느 글이 다시 그려졌는지 센다.
jest.mock('@/components/group/screen/groupText', () => ({
  ...jest.requireActual('@/components/group/screen/groupText'),
  formatFeedTime: (iso: string) => { mockRendered.push(iso); return '2026.12.09 08:00'; },
}));
jest.mock('@/services/moderationService', () => ({
  moderationService: { listBlocked: jest.fn(() => Promise.resolve({ data: [] })) },
}));
jest.mock('@/services/groupService', () => ({
  groupService: {
    getDetail: jest.fn(() => Promise.resolve({ data: { name: '모임', description: '', inviteCode: 'ABC123', members: [] } })),
    getMemberStatuses: jest.fn(() => Promise.resolve({ data: [] })),
    getAttendance: jest.fn(() => Promise.resolve({ data: { activeMemberCount: 0, days: [] } })),
    getFeed: () => mockGetFeed(),
    addReaction: jest.fn(() => Promise.resolve({ data: { reactions: { HEART: 1 }, myReactions: ['HEART'] } })),
  },
}));

import GroupDetailScreen from '@/app/group/[id]';
import { queryClient } from '@/lib/queryClient';

const post = (n: number) => ({
  id: 1000 + n, seq: 1000 - n, senderId: 2, type: 'SESSION_SHARED', occurredAt: `글${n}`,
  payload: JSON.stringify({ memberId: 2, username: '두리', exerciseName: '스쿼트', totalReps: 12, workoutMinutes: 5, caption: `글 ${n}` }),
  cheers: [], reactionSummary: { reactions: {}, myReactions: [] },
});

beforeEach(async () => {
  queryClient.clear();
  mockGetFeed.mockResolvedValue({ data: { items: Array.from({ length: 500 }, (_, n) => post(n)), nextBeforeSeq: null } });
  await render(<GroupDetailScreen />);
  await waitFor(() => expect(screen.getByText('글 0')).toBeTruthy());
});
afterEach(() => queryClient.clear());

it('글 500개를 받아도 처음에는 일부만 그린다', () => {
  expect(screen.getAllByText('응원보내기').length).toBeLessThan(50);
  expect(screen.queryByText('글 499')).toBeNull();
});

it('글 하나에 리액션을 누르면 그 글만 다시 그린다', async () => {
  mockRendered.length = 0;
  await act(async () => { fireEvent.press(screen.getAllByLabelText('하트 0개')[0]); });
  await waitFor(() => expect(screen.getByLabelText('하트 1개, 내가 누름')).toBeTruthy());
  expect(new Set(mockRendered)).toEqual(new Set(['글0']));
});
