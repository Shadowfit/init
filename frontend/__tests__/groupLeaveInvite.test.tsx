/**
 * 모임 나가기와 초대 코드 재발급 — 둘 다 확인 창을 거치고, 그룹장은 멤버가 남아 있으면 못 나간다(#1461, E-11·E-12).
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockBack = jest.fn();
const mockAlert = jest.fn();
const mockLeave = jest.fn();
const mockRegenerate = jest.fn();
const mockMe = { memberId: 2 };

jest.mock('expo-router', () => {
  const React = require('react');
  const router = { back: (...a: unknown[]) => mockBack(...a), replace: jest.fn(), push: jest.fn() };
  return {
    useRouter: () => router,
    useLocalSearchParams: () => ({ id: '3' }),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
jest.mock('@/constants/features', () => ({ COMMUNITY_ENABLED: true }));
jest.mock('react-native-calendars', () => ({ Calendar: () => null }));
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: jest.fn() }));
jest.mock('@/stores/authStore', () => ({
  useAuthStore: (sel: (s: object) => unknown) => sel({ user: mockMe, communityAgreed: true }),
}));
jest.mock('@/components/social/CheerModal', () => () => null);
jest.mock('@/components/social/FriendStatusList', () => () => null);
jest.mock('@/services/moderationService', () => ({
  moderationService: { listBlocked: jest.fn(() => Promise.resolve({ data: [] })) },
}));
jest.mock('@/services/groupService', () => ({
  groupService: {
    getDetail: jest.fn(() => Promise.resolve({
      data: {
        name: '아침 스쿼트', description: null, inviteCode: 'ABC123',
        members: [
          { memberId: 1, username: '나나', role: 'OWNER', status: 'ACTIVE' },
          { memberId: 2, username: '두리', role: 'MEMBER', status: 'ACTIVE' },
        ],
      },
    })),
    getMemberStatuses: jest.fn(() => Promise.resolve({ data: [] })),
    getAttendance: jest.fn(() => Promise.resolve({ data: { activeMemberCount: 2, days: [] } })),
    getFeed: jest.fn(() => Promise.resolve({ data: { items: [], nextBeforeSeq: null } })),
    leave: (id: number) => mockLeave(id),
    regenerateInviteCode: (id: number) => mockRegenerate(id),
  },
}));

import GroupDetailScreen from '@/app/group/[id]';
import { queryClient } from '@/lib/queryClient';

type Button = { text: string; onPress?: () => void | Promise<void> };
const buttonsOf = (title: string): Button[] => mockAlert.mock.calls.find((c) => c[0] === title)?.[2] ?? [];
const press = (title: string, text: string) =>
  act(async () => { await buttonsOf(title).find((b) => b.text === text)!.onPress?.(); });

async function open(memberId: number) {
  mockMe.memberId = memberId;
  await render(<GroupDetailScreen />);
  await waitFor(() => expect(screen.getByText('ABC123')).toBeTruthy());
}

beforeEach(() => {
  jest.clearAllMocks();
  mockLeave.mockResolvedValue({});
  mockRegenerate.mockResolvedValue({ data: { inviteCode: 'NEW999' } });
});
afterEach(async () => { await cleanup(); queryClient.clear(); });

describe('모임 나가기', () => {
  it('멤버는 확인을 눌러야 나가고, 나가면 앞 화면으로 돌아간다', async () => {
    await open(2);
    await fireEvent.press(screen.getByLabelText('모임 나가기'));
    expect(mockLeave).not.toHaveBeenCalled();
    await press('모임 탈퇴', '탈퇴');
    expect(mockLeave).toHaveBeenCalledWith(3);
    expect(mockBack).toHaveBeenCalled();
  });

  it('서버가 거절하면 이유를 보이고 화면에 남는다', async () => {
    mockLeave.mockRejectedValue({ response: { data: { message: '지금은 나갈 수 없어요.' } } });
    await open(2);
    await fireEvent.press(screen.getByLabelText('모임 나가기'));
    await press('모임 탈퇴', '탈퇴');
    expect(mockAlert).toHaveBeenCalledWith('모임에서 나가지 못했어요', '지금은 나갈 수 없어요.');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('멤버가 남은 그룹장은 나가는 버튼 대신 넘기라는 안내를 본다', async () => {
    await open(1);
    await fireEvent.press(screen.getByLabelText('모임 나가기'));
    expect(mockAlert.mock.calls[0][0]).toBe('그룹장은 바로 탈퇴할 수 없어요');
    expect(mockAlert.mock.calls[0][2]).toBeUndefined();
    expect(mockLeave).not.toHaveBeenCalled();
  });
});

describe('초대 코드 재발급', () => {
  it('그룹장이 아니면 버튼이 없다', async () => {
    await open(2);
    expect(screen.queryByLabelText('초대 코드 재발급')).toBeNull();
  });

  it('옛 코드를 못 쓰게 된다고 알린 뒤, 확인해야 새 코드로 바꾼다', async () => {
    await open(1);
    await fireEvent.press(screen.getByLabelText('초대 코드 재발급'));
    expect(mockAlert.mock.calls[0][1]).toContain('이전 코드는 바로 쓸 수 없게 돼요');
    expect(mockRegenerate).not.toHaveBeenCalled();
    await press('초대 코드 재발급', '재발급');
    await waitFor(() => expect(screen.getByText('NEW999')).toBeTruthy());
  });

  it('실패하면 옛 코드를 그대로 두고 알린다', async () => {
    mockRegenerate.mockRejectedValue({ response: { status: 500 } });
    await open(1);
    await fireEvent.press(screen.getByLabelText('초대 코드 재발급'));
    await press('초대 코드 재발급', '재발급');
    expect(screen.getByText('ABC123')).toBeTruthy();
    expect(mockAlert).toHaveBeenCalledWith('초대 코드를 다시 만들지 못했어요', '초대 코드를 재발급하지 못했어요.');
  });
});
