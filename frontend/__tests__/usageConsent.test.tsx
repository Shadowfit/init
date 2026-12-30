/** 이용 기록 수집 선택 동의(#1452) — 가입할 때 묻되 필수와 섞지 않고, 마이페이지에서 켜고 끈다. */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockStatus = jest.fn();
const mockRecord = jest.fn();
const mockWithdraw = jest.fn();
const mockAlert = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), router: { replace: jest.fn() }, useFocusEffect: (cb: () => void) => useEffect(cb, [cb]) };
});
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: () => {} }));
jest.mock('@/services/consentService', () => ({
  consentService: { getStatus: () => mockStatus(), record: (c: unknown) => mockRecord(c), withdrawUsage: () => mockWithdraw() },
}));
// 함수 선언이어야 한다 — import 가 위로 올라가 const 보다 먼저 실행된다
function mockPendingService() { return new Proxy({}, { get: () => () => new Promise(() => {}) }); }
jest.mock('@/services/memberService', () => ({ memberService: mockPendingService() }));
jest.mock('@/services/preferenceService', () => ({ preferenceService: mockPendingService() }));
jest.mock('@/services/inquiryService', () => ({ inquiryService: mockPendingService() }));
jest.mock('@/services/noticeService', () => ({ noticeService: mockPendingService() }));

import LoginScreen from '@/app/(auth)/login';
import MyPageScreen from '@/app/(tabs)/mypage';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';

const status = (agreed: boolean) => ({
  data: { current: { USAGE_ANALYTICS: 'v2' }, missing: [], agreed: agreed ? [{ type: 'USAGE_ANALYTICS', version: 'v2' }] : [] },
});
const realSignup = useAuthStore.getState().signup;
beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ user: { email: 'me@example.test' } as never, usageAgreed: null });
});
afterEach(async () => { await cleanup(); queryClient.clear(); useAuthStore.setState({ signup: realSignup }); });

it('동의 여부를 모르면 스위치를 그리지 않고, 켜고 끄면 서버의 답을 따른다', async () => {
  await render(<MyPageScreen />);
  expect(screen.queryByLabelText('이용 기록 수집')).toBeNull();

  mockStatus.mockResolvedValue(status(false));
  await useAuthStore.getState().refreshConsentStatus();
  await waitFor(() => expect(screen.getByLabelText('이용 기록 수집').props.value).toBe(false));

  mockRecord.mockResolvedValue(status(true));
  await fireEvent(screen.getByLabelText('이용 기록 수집'), 'valueChange', true);
  await waitFor(() => expect(screen.getByLabelText('이용 기록 수집').props.value).toBe(true));
  expect(mockRecord).toHaveBeenCalledWith([{ type: 'USAGE_ANALYTICS', version: 'v2' }]); // 서버의 현재 버전

  mockWithdraw.mockRejectedValueOnce({ response: { status: 500 } });
  await fireEvent(screen.getByLabelText('이용 기록 수집'), 'valueChange', false);
  await waitFor(() => expect(screen.getByText(/설정을 바꾸지 못했어요/)).toBeTruthy());
  expect(screen.getByLabelText('이용 기록 수집').props.value).toBe(true);

  mockWithdraw.mockResolvedValue(status(false));
  await fireEvent(screen.getByLabelText('이용 기록 수집'), 'valueChange', false);
  await waitFor(() => expect(screen.getByLabelText('이용 기록 수집').props.value).toBe(false));
});

it.each([[false, 0], [true, 1]])('가입할 때 «필수 모두 동의» 는 선택 항목을 켜지 않고, 선택은 가입과 따로 보낸다 (고름: %s)', async (pick, calls) => {
  const signup = jest.fn(() => Promise.resolve());
  useAuthStore.setState({ signup } as never);
  mockStatus.mockResolvedValue(status(false));
  mockRecord.mockRejectedValue({ response: { status: 500 } }); // 실패해도 가입은 그대로다
  await render(<LoginScreen />);
  await fireEvent.press(screen.getAllByText('회원가입')[0]);
  await waitFor(() => expect(screen.getByTestId('signup-birth-date')).toBeTruthy());
  await fireEvent.changeText(screen.getByTestId('signup-username'), 'tester');
  await fireEvent.changeText(screen.getByTestId('signup-email'), 'me@example.test');
  await fireEvent.changeText(screen.getByTestId('signup-password'), 'secret12');
  await fireEvent.changeText(screen.getByTestId('signup-password-confirm'), 'secret12');
  await fireEvent.changeText(screen.getByTestId('signup-birth-date'), '20000131');
  await fireEvent.press(screen.getByTestId('signup-consent-all'));
  expect(screen.getByTestId('signup-consent-usage').props.accessibilityState.checked).toBe(false);
  if (pick) await fireEvent.press(screen.getByTestId('signup-consent-usage'));
  await fireEvent.press(screen.getByTestId('signup-submit'));
  await waitFor(() => expect(signup).toHaveBeenCalledWith(expect.objectContaining({ consents: [expect.objectContaining({ type: 'TERMS' }), expect.objectContaining({ type: 'PRIVACY' })] })));
  await waitFor(() => expect(mockRecord).toHaveBeenCalledTimes(calls));
  expect(mockAlert).not.toHaveBeenCalled();
});
