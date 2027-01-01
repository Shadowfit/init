/**
 * 회원 탈퇴 — 되돌릴 수 없는 조치라, 확인 창을 거치기 전에는 아무것도 지우지 않아야 한다(#1461, A-07).
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
const mockAlert = jest.fn();
const mockDeleteAccount = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: mockReplace }),
  useFocusEffect: (cb: () => void | (() => void)) => require('react').useEffect(cb, [cb]),
}));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: jest.fn() }));
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@react-native-community/slider', () => () => null);
jest.mock('@/lib/noticeSeen', () => ({ hasNewNotice: jest.fn(() => Promise.resolve(false)) }));
jest.mock('@/stores/authStore', () => ({
  useAuthStore: (sel: (s: object) => unknown) =>
    sel({ user: { email: 'a@test.dev' }, logout: jest.fn(), deleteAccount: mockDeleteAccount }),
}));
jest.mock('@/services/memberService', () => ({ memberService: { getOnboarding: jest.fn(() => Promise.resolve({ data: {} })) } }));
jest.mock('@/services/preferenceService', () => ({
  preferenceService: { getTts: jest.fn(() => Promise.resolve({ data: { ttsEnabled: true, ttsSpeed: 1 } })), updateTts: jest.fn() },
}));
jest.mock('@/services/inquiryService', () => ({ inquiryService: { unreadCount: jest.fn(() => Promise.resolve({ data: { count: 0 } })) } }));
jest.mock('@/services/noticeService', () => ({ noticeService: { list: jest.fn(() => Promise.resolve([])) } }));

import MyPageScreen from '@/app/(tabs)/mypage';
import { queryClient } from '@/lib/queryClient';

type Button = { text: string; onPress?: () => void | Promise<void> };
const buttonsOf = (title: string): Button[] => mockAlert.mock.calls.find((c) => c[0] === title)?.[2] ?? [];

async function openConfirm() {
  await render(<MyPageScreen />);
  await fireEvent.press(screen.getByText('회원 탈퇴'));
  return buttonsOf('회원 탈퇴');
}
const confirm = (buttons: Button[]) => act(async () => { await buttons.find((b) => b.text === '탈퇴하기')!.onPress!(); });

beforeEach(() => {
  jest.clearAllMocks();
  mockDeleteAccount.mockResolvedValue(undefined);
});
afterEach(async () => { await cleanup(); queryClient.clear(); });

it('누르기만 해서는 지우지 않고, 되돌릴 수 없다고 먼저 알린다', async () => {
  const buttons = await openConfirm();
  expect(mockAlert.mock.calls[0][1]).toContain('되돌릴 수 없어요');
  expect(buttons.map((b) => b.text)).toEqual(['취소', '탈퇴하기']);
  expect(buttons[0].onPress).toBeUndefined();
  expect(mockDeleteAccount).not.toHaveBeenCalled();
});

it('확인하면 한 번 지우고 로그인 화면으로 간다', async () => {
  await confirm(await openConfirm());
  expect(mockDeleteAccount).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(auth)/login'));
});

it('서버가 거절하면 이유를 그대로 보이고 화면에 남는다', async () => {
  mockDeleteAccount.mockRejectedValue({ response: { data: { message: '그룹장을 넘긴 뒤에 탈퇴할 수 있어요.' } } });
  await confirm(await openConfirm());
  expect(mockAlert).toHaveBeenCalledWith('탈퇴할 수 없어요', '그룹장을 넘긴 뒤에 탈퇴할 수 있어요.');
  expect(mockReplace).not.toHaveBeenCalled();
});
