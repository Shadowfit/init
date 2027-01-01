/**
 * 모임 화면의 신고·차단 (문서 40 R1~R3) — 시트를 실제로 열어 서버에 무엇을 보내고 화면에서 무엇이 빠지는지.
 * 글 id(501)와 seq(11)를 일부러 다르게 둔다 — seq 를 보내면 남의 글이 신고된다.
 */
import React from 'react';
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react-native';

const mockGetFeed = jest.fn();
const mockReport = jest.fn();
const mockBlock = jest.fn();
const mockUnblock = jest.fn();
const mockListBlocked = jest.fn();
const mockTransfer = jest.fn();
const mockMe = { memberId: 1 };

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
  useAuthStore: (sel: (s: { user: { memberId: number }; communityAgreed: boolean }) => unknown) => sel({ user: mockMe, communityAgreed: true }),
}));
jest.mock('@/components/social/CheerModal', () => () => null);
jest.mock('@/components/social/FriendStatusList', () => {
  const { Text } = require('react-native');
  return ({ statuses }: { statuses: { memberId: number }[] }) => <Text>{`현황:${statuses.map((s) => s.memberId).join(',')}`}</Text>;
});
jest.mock('@/services/moderationService', () => ({
  moderationService: {
    report: (d: unknown) => mockReport(d),
    block: (id: number) => mockBlock(id),
    unblock: (id: number) => mockUnblock(id),
    listBlocked: () => mockListBlocked(),
  },
}));
jest.mock('@/services/groupService', () => ({
  groupService: {
    getDetail: jest.fn(() => Promise.resolve({
      data: {
        name: '아침 스쿼트', description: '', inviteCode: 'ABC123',
        members: [
          { memberId: 1, username: '나나', role: 'OWNER', status: 'ACTIVE' },
          { memberId: 2, username: '두리', role: 'MEMBER', status: 'ACTIVE' },
          { memberId: 3, username: '세찬', role: 'MEMBER', status: 'ACTIVE' },
        ],
      },
    })),
    getMemberStatuses: jest.fn(() => Promise.resolve({ data: [{ memberId: 2 }, { memberId: 3 }] })),
    getAttendance: jest.fn(() => Promise.resolve({ data: { activeMemberCount: 3, days: [] } })),
    getFeed: () => mockGetFeed(),
    transferOwnership: (...a: unknown[]) => mockTransfer(...a),
  },
}));

import GroupDetailScreen from '@/app/group/[id]';
import { queryClient } from '@/lib/queryClient';

const post = (id: number, seq: number, memberId: number, username: string, caption: string, cheers: unknown[]) => ({
  id, seq, senderId: memberId, type: 'SESSION_SHARED', occurredAt: '2026-12-09T08:00:00',
  payload: JSON.stringify({ memberId, username, exerciseName: '스쿼트', totalReps: 12, workoutMinutes: 5, caption }),
  cheers, reactionSummary: { reactions: {}, myReactions: [] },
});
const cheer = (id: number, memberId: number, username: string) => ({ id, memberId, username, message: `${username} 화이팅` });

beforeEach(() => {
  jest.clearAllMocks();
  queryClient.clear();
  mockMe.memberId = 1;
  mockGetFeed.mockResolvedValue({
    data: {
      items: [
        post(501, 11, 2, '두리', '두리의 글', [cheer(91, 3, '세찬')]),
        post(502, 12, 1, '나나', '내 글', [cheer(92, 2, '두리')]),
      ],
      nextBeforeSeq: null,
    },
  });
  mockListBlocked.mockResolvedValue({ data: [] });
  for (const m of [mockReport, mockBlock, mockUnblock, mockTransfer]) m.mockResolvedValue({});
});
afterEach(() => queryClient.clear());

async function open() {
  await render(<GroupDetailScreen />);
  await waitFor(() => expect(screen.getByText('두리의 글')).toBeTruthy());
}

it('글 신고 — 사유를 골라야 보낼 수 있고, 글 id 로 보내며, 그 글만 사라진다', async () => {
  await open();
  expect(screen.queryByLabelText('나나님 글 신고·차단')).toBeNull(); // 내 글에는 없다
  await fireEvent.press(screen.getByLabelText('두리님 글 신고·차단'));
  await fireEvent.press(screen.getByText('이 글 신고하기'));
  expect(screen.getByRole('button', { name: '신고 보내기', disabled: true })).toBeTruthy();

  await fireEvent.press(screen.getByRole('radio', { name: '욕설·괴롭힘' }));
  await fireEvent.changeText(screen.getByLabelText('자세한 내용(선택)'), '  심한 말  ');
  await fireEvent.press(screen.getByRole('button', { name: '신고 보내기' }));

  await waitFor(() => expect(screen.getByText('신고했어요')).toBeTruthy());
  expect(mockReport).toHaveBeenCalledWith({ targetType: 'FEED_POST', targetId: 501, reason: 'ABUSE', detail: '심한 말' });
  expect(screen.queryByText('두리의 글')).toBeNull();
  expect(screen.getByText('내 글')).toBeTruthy();
});

it('응원 신고 — 그 응원만 사라지고 글은 남는다', async () => {
  await open();
  await fireEvent.press(screen.getByText('세찬 화이팅'));
  await fireEvent.press(screen.getByText('이 응원 신고하기'));
  await fireEvent.press(screen.getByRole('radio', { name: '스팸·광고' }));
  await fireEvent.press(screen.getByRole('button', { name: '신고 보내기' }));

  await waitFor(() => expect(mockReport).toHaveBeenCalledWith({ targetType: 'CHEER', targetId: 91, reason: 'SPAM' }));
  await waitFor(() => expect(screen.queryByText('세찬 화이팅')).toBeNull());
  expect(screen.getByText('두리의 글')).toBeTruthy();
});

it('신고가 실패하면 글을 남기고 서버 문구를 창 안에 보인다', async () => {
  mockReport.mockRejectedValueOnce({ response: { data: { message: '신고 대상을 찾을 수 없습니다.' } } });
  await open();
  await fireEvent.press(screen.getByLabelText('두리님 글 신고·차단'));
  await fireEvent.press(screen.getByText('이 글 신고하기'));
  await fireEvent.press(screen.getByRole('radio', { name: '기타' }));
  await fireEvent.press(screen.getByRole('button', { name: '신고 보내기' }));
  await waitFor(() => expect(screen.getByText('신고 대상을 찾을 수 없습니다.')).toBeTruthy());
  expect(screen.getByText('두리의 글')).toBeTruthy();
});

it('차단 — 그 사람의 글·응원·현황이 빠지고, 멤버 줄에는 «차단함» 으로 남는다', async () => {
  queryClient.setQueryData(['group', 99, 'feed'], { items: [], nextBeforeSeq: null }); // 보고 있지 않은 다른 모임
  await open();
  await fireEvent.press(screen.getByLabelText('두리님 글 신고·차단'));
  await fireEvent.press(screen.getByText('이 사용자 차단하기'));
  expect(mockBlock).not.toHaveBeenCalled(); // 확인 전에는 보내지 않는다
  await fireEvent.press(screen.getByRole('button', { name: '차단하기' }));

  await waitFor(() => expect(screen.getByText('차단했어요')).toBeTruthy());
  expect(mockBlock).toHaveBeenCalledWith(2);
  expect(screen.queryByText('두리의 글')).toBeNull();
  expect(screen.queryByText('두리 화이팅')).toBeNull(); // 내 글에 달린 두리의 응원
  expect(screen.getByText('내 글')).toBeTruthy();
  expect(screen.getByText('현황:3')).toBeTruthy();
  expect(screen.getByLabelText('두리, 차단함')).toBeTruthy();
  expect(queryClient.getQueryData(['group', 99, 'feed'])).toBeUndefined(); // 다른 모임에 남은 그 사람 글도 지운다
});

it('이미 차단한 멤버는 해제할 수 있고, 풀면 피드를 다시 받는다', async () => {
  mockListBlocked.mockResolvedValueOnce({ data: [{ memberId: 2, username: '두리' }] });
  await open();
  await fireEvent.press(await screen.findByLabelText('두리, 차단함'));
  expect(screen.queryByText('이 사용자 차단하기')).toBeNull();
  await fireEvent.press(screen.getByText('차단 해제'));
  await waitFor(() => expect(mockUnblock).toHaveBeenCalledWith(2));
  await waitFor(() => expect(mockGetFeed).toHaveBeenCalledTimes(2));
  expect(screen.getByLabelText('두리')).toBeTruthy();
});

it('차단 목록을 못 받아도 모임 화면은 그대로 열린다', async () => {
  mockListBlocked.mockRejectedValueOnce({ response: { status: 500 } });
  await open();
  await act(async () => {});
  expect(screen.getByText('내 글')).toBeTruthy();
});

it('그룹장 넘기기는 그룹장의 멤버 메뉴에만 있고, 확인해야 넘어간다', async () => {
  await open();
  await fireEvent.press(screen.getByLabelText('두리'));
  await fireEvent.press(screen.getByText('그룹장 넘기기'));
  expect(mockTransfer).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '넘기기' }));
  await waitFor(() => expect(mockTransfer).toHaveBeenCalledWith(3, 2));
});

it('일반 멤버의 메뉴에는 그룹장 넘기기가 없다', async () => {
  mockMe.memberId = 3;
  await open();
  await fireEvent.press(screen.getByLabelText('두리'));
  expect(screen.getByText('이 사용자 신고하기')).toBeTruthy();
  expect(screen.queryByText('그룹장 넘기기')).toBeNull();
});
