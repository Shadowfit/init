/**
 * 화면의 네 상태(받는 중·비어 있음·실패·예전 값)와 조회 횟수 — #1493, #1416.
 *
 * - 실패를 «없어요» 로 보이지 않고, 이미 받은 값은 실패해도 지우지 않는다
 * - 짧게 끝나는 조회에는 빙글이를 보이지 않는다
 * - 신선한 값이면 돌아와도 다시 받지 않고, 로그아웃하면 앞 회원의 값이 남지 않는다
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
let mockFocus: Set<() => void> = new Set();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
  useFocusEffect: (cb: () => void | (() => void)) => require('react').useEffect(() => {
    mockFocus.add(cb);
    const stop = cb();
    return () => { mockFocus.delete(cb); stop?.(); };
  }, [cb]),
}));
jest.mock('@/constants/features', () => ({ COMMUNITY_ENABLED: true }));
jest.mock('@/components/ui/CommunityRoute', () => ({ children }: { children: React.ReactNode }) => children);
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: jest.fn() }));
const mockAlert = jest.fn();
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@react-native-community/slider', () => () => null);
jest.mock('@/lib/noticeSeen', () => ({ hasNewNotice: jest.fn(() => Promise.resolve(false)) }));
let mockEmail = 'a@test.dev';
jest.mock('@/stores/authStore', () => ({
  useAuthStore: (sel: (s: object) => unknown) => sel({ user: { email: mockEmail }, logout: jest.fn(), deleteAccount: jest.fn() }),
}));
jest.mock('@/services/friendService', () => ({
  friendService: { getStatuses: jest.fn(), getNudgedToday: jest.fn(), nudge: jest.fn() },
}));
jest.mock('@/services/groupService', () => ({
  groupService: { listMine: jest.fn(), listMyInvitations: jest.fn(), acceptInvitation: jest.fn(), declineInvitation: jest.fn() },
}));
jest.mock('@/services/memberService', () => ({ memberService: { getOnboarding: jest.fn() } }));
jest.mock('@/services/preferenceService', () => ({ preferenceService: { getTts: jest.fn(), updateTts: jest.fn() } }));
jest.mock('@/services/inquiryService', () => ({ inquiryService: { unreadCount: jest.fn() } }));
jest.mock('@/services/noticeService', () => ({ noticeService: { list: jest.fn() } }));
jest.mock('@/services/notificationService', () => ({ notificationService: { unreadCount: jest.fn() } }));

import GroupsScreen from '@/app/(tabs)/groups';
import MyPageScreen from '@/app/(tabs)/mypage';
import { FriendsSection } from '@/components/home/screen/sections';
import Loading, { LOADING_DELAY_MS } from '@/components/ui/Loading';
import { bumpSessionVersion } from '@/services/sessionVersion';
import { queryClient } from '@/lib/queryClient';

const { friendService } = require('@/services/friendService');
const { groupService } = require('@/services/groupService');
const { memberService } = require('@/services/memberService');
const { preferenceService } = require('@/services/preferenceService');
const { inquiryService } = require('@/services/inquiryService');
const { noticeService } = require('@/services/noticeService');

const ok = <T,>(data: T) => Promise.resolve({ data });
const focus = () => act(async () => { mockFocus.forEach((cb) => cb()); });
const friend = { memberId: 2, username: '친구A', attendedToday: false, streak: 0 };
const profile = { username: '회원A', workoutLevel: 'BEGINNER', height: 170, weight: 60, selectedPersona: 'DIET' };

beforeEach(() => {
  jest.clearAllMocks(); // resetAllMocks 는 jest-expo 가 채워 둔 Switch 까지 비운다
  mockFocus = new Set();
  mockEmail = 'a@test.dev';
  friendService.getStatuses.mockImplementation(() => ok([friend]));
  friendService.getNudgedToday.mockImplementation(() => ok([]));
  friendService.nudge.mockImplementation(() => ok({}));
  groupService.listMine.mockImplementation(() => ok([{ id: 1, name: '아침 모임' }]));
  groupService.listMyInvitations.mockImplementation(() => ok([{ id: 5, groupName: '저녁 모임', status: 'PENDING' }]));
  memberService.getOnboarding.mockImplementation(() => ok(profile));
  preferenceService.getTts.mockImplementation(() => ok({ ttsEnabled: true, ttsSpeed: 1.2 }));
  inquiryService.unreadCount.mockImplementation(() => ok({ count: 1 }));
  noticeService.list.mockResolvedValue([]);
  require('@/lib/noticeSeen').hasNewNotice.mockResolvedValue(false);
});
// 화면을 먼저 내린다 — 떠 있는 채로 캐시를 비우면 정리 타이머(gcTime)가 남아 jest 가 끝나지 않는다.
afterEach(async () => { await cleanup(); queryClient.clear(); jest.useRealTimers(); });

describe('받는 중', () => {
  it('짧게 끝나면 빙글이를 보이지 않고, 길어지면 보인다', async () => {
    jest.useFakeTimers();
    await render(<Loading />);
    await act(async () => { jest.advanceTimersByTime(LOADING_DELAY_MS - 1); });
    expect(screen.queryByLabelText('불러오는 중')).toBeNull();
    await act(async () => { jest.advanceTimersByTime(1); });
    expect(screen.getByLabelText('불러오는 중')).toBeTruthy();
  });
});

describe('홈 — 모임 친구 현황', () => {
  it('실패를 «친구가 없어요» 로 보이지 않고, 다시 시도하면 받는다', async () => {
    friendService.getStatuses.mockImplementationOnce(() => Promise.reject(new Error('500')));
    await render(<FriendsSection />);
    await waitFor(() => expect(screen.getByText('친구들의 운동 현황을 불러오지 못했어요.')).toBeTruthy());
    expect(screen.queryByText('아직 모임 친구가 없어요')).toBeNull();
    await fireEvent.press(screen.getByText('다시 시도'));
    await waitFor(() => expect(screen.getByText('친구A')).toBeTruthy());
  });

  it('정말 없으면 다음에 할 일을 알려 준다', async () => {
    friendService.getStatuses.mockImplementation(() => ok([]));
    await render(<FriendsSection />);
    await waitFor(() => expect(screen.getByText('아직 모임 친구가 없어요')).toBeTruthy());
    await fireEvent.press(screen.getByText('모임 만들기·참여하기'));
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/groups');
    expect(friendService.getNudgedToday).not.toHaveBeenCalled(); // 보여 줄 친구가 없으면 묻지 않는다
  });

  it('돌아왔을 때 실패해도 받은 현황은 남고, 재촉한 표시도 남는다', async () => {
    await render(<FriendsSection />);
    await waitFor(() => expect(screen.getByLabelText('친구A님 재촉하기')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('친구A님 재촉하기'));
    await waitFor(() => expect(screen.getByLabelText('친구A님 재촉함')).toBeTruthy());
    friendService.getStatuses.mockImplementation(() => Promise.reject(new Error('500')));
    friendService.getNudgedToday.mockImplementation(() => ok([2]));
    await focus();
    await waitFor(() => expect(screen.getByText('새로 불러오지 못해 전에 받은 현황을 보여드려요.')).toBeTruthy());
    expect(screen.getByLabelText('친구A님 재촉함')).toBeTruthy();
    expect(mockAlert).not.toHaveBeenCalled();
  });
});

describe('모임 탭', () => {
  it('열 때 한 번씩만 받고, 돌아왔을 때 실패해도 목록을 지우지 않는다', async () => {
    await render(<GroupsScreen />);
    await waitFor(() => expect(screen.getByText('아침 모임')).toBeTruthy());
    expect(groupService.listMine).toHaveBeenCalledTimes(1);
    expect(groupService.listMyInvitations).toHaveBeenCalledTimes(1);
    groupService.listMine.mockImplementation(() => Promise.reject(new Error('500')));
    await focus();
    await waitFor(() => expect(screen.getByText('새로 불러오지 못해 전에 받은 목록을 보여드려요.')).toBeTruthy());
    expect(screen.getByText('아침 모임')).toBeTruthy();
    expect(groupService.listMine).toHaveBeenCalledTimes(2);
  });

  it('첫 조회가 실패하면 «모임이 없어요» 가 아니라 다시 시도를 보인다', async () => {
    groupService.listMine.mockImplementationOnce(() => Promise.reject(new Error('500')));
    await render(<GroupsScreen />);
    await waitFor(() => expect(screen.getByText('모임을 불러오지 못했어요. 네트워크를 확인해주세요.')).toBeTruthy());
    expect(screen.queryByText('아직 참여한 모임이 없어요')).toBeNull();
    await fireEvent.press(screen.getByText('다시 시도'));
    await waitFor(() => expect(screen.getByText('아침 모임')).toBeTruthy());
  });

  it('초대 조회만 실패하면 내 모임은 보인다', async () => {
    groupService.listMyInvitations.mockImplementation(() => Promise.reject(new Error('500')));
    await render(<GroupsScreen />);
    await waitFor(() => expect(screen.getByText('받은 초대를 불러오지 못했어요.')).toBeTruthy());
    expect(screen.getByText('아침 모임')).toBeTruthy();
  });

  it('초대를 수락하면 모임과 초대를 다시 받는다', async () => {
    groupService.acceptInvitation.mockImplementation(() => ok({}));
    await render(<GroupsScreen />);
    await waitFor(() => expect(screen.getByLabelText('저녁 모임 초대 수락')).toBeTruthy());
    groupService.listMyInvitations.mockImplementation(() => ok([]));
    await fireEvent.press(screen.getByLabelText('저녁 모임 초대 수락'));
    await waitFor(() => expect(screen.queryByLabelText('저녁 모임 초대 수락')).toBeNull());
    expect(groupService.listMine).toHaveBeenCalledTimes(2);
    expect(groupService.listMyInvitations).toHaveBeenCalledTimes(2);
  });
});

describe('마이페이지', () => {
  it('못 받은 값을 «미설정» 이라고 하지 않고, 소리 스위치도 그리지 않는다', async () => {
    memberService.getOnboarding.mockImplementation(() => Promise.reject(new Error('500')));
    preferenceService.getTts.mockImplementation(() => Promise.reject(new Error('500')));
    await render(<MyPageScreen />);
    await waitFor(() => expect(screen.getByText('소리 설정을 불러오지 못했어요.')).toBeTruthy());
    expect(screen.getByText('내 운동 설정을 불러오지 못했어요. 네트워크를 확인해주세요.')).toBeTruthy();
    expect(screen.queryByText('미설정')).toBeNull();
    expect(screen.queryByLabelText('음성 · 효과음 안내')).toBeNull(); // 켜짐인지 모르면서 켜짐으로 보이지 않는다
  });

  it('정말 비어 있는 값은 «미설정» 이다', async () => {
    memberService.getOnboarding.mockImplementation(() => ok({ ...profile, height: null }));
    await render(<MyPageScreen />);
    await waitFor(() => expect(screen.getByText('60kg')).toBeTruthy());
    expect(screen.getByText('미설정')).toBeTruthy();
  });

  it('돌아와도 프로필·소리·공지는 5분 동안 다시 받지 않고, 문의 답변만 새로 센다', async () => {
    await render(<MyPageScreen />);
    await waitFor(() => expect(screen.getByText('170cm')).toBeTruthy());
    await focus();
    await waitFor(() => expect(inquiryService.unreadCount).toHaveBeenCalledTimes(2));
    expect(memberService.getOnboarding).toHaveBeenCalledTimes(1);
    expect(preferenceService.getTts).toHaveBeenCalledTimes(1);
    expect(noticeService.list).toHaveBeenCalledTimes(1);
  });

  it('소리 설정 저장이 실패하면 원래 값으로 되돌린다', async () => {
    preferenceService.updateTts.mockImplementation(() => Promise.reject(new Error('500')));
    const set = jest.spyOn(queryClient, 'setQueryData');
    await render(<MyPageScreen />);
    await waitFor(() => expect(screen.getByText('1.2x')).toBeTruthy());
    await fireEvent(screen.getByLabelText('음성 · 효과음 안내'), 'valueChange', false);
    await waitFor(() => expect(mockAlert).toHaveBeenCalledWith('소리 안내를 바꾸지 못했어요', expect.any(String)));
    expect(preferenceService.updateTts).toHaveBeenCalledWith({ ttsEnabled: false });
    expect(set.mock.calls.map((c) => (c[1] as { ttsEnabled: boolean }).ttsEnabled)).toEqual([false, true]); // 먼저 끄고, 실패해서 되돌린다
    expect(screen.getByText('1.2x')).toBeTruthy();
    set.mockRestore();
  });

  it('로그아웃하고 다른 회원이 들어오면 앞 회원의 값이 보이지 않는다', async () => {
    const first = await render(<MyPageScreen />);
    await waitFor(() => expect(screen.getByText('회원A')).toBeTruthy());
    await first.unmount();
    bumpSessionVersion();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    mockEmail = 'b@test.dev';
    memberService.getOnboarding.mockImplementation(() => new Promise(() => {}));
    await render(<MyPageScreen />);
    expect(screen.queryByText('회원A')).toBeNull();
    expect(screen.queryByText('170cm')).toBeNull();
  });
});
