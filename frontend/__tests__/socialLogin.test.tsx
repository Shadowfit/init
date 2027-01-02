/** 구글·카카오 로그인 화면 흐름 — 서버 답(로그인·가입 필요·연결 필요)마다 어디로 가는지와, 가입·연결 화면이 보내는 값. */
import React from 'react';
import { Alert as NativeAlert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
const mockSignIn = jest.fn();
const mockStore = { socialLogin: jest.fn(), socialSignup: jest.fn(), socialLink: jest.fn(), setUsageConsent: jest.fn() };

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  Redirect: () => null,
}));
jest.mock('@/stores/authStore', () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel(mockStore) }));
jest.mock('@/lib/socialSdk', () => ({
  availableSocialProviders: () => ['GOOGLE', 'KAKAO'],
  socialSignIn: (...args: unknown[]) => mockSignIn(...args),
}));

import SocialLinkScreen from '@/app/(auth)/social-link';
import SocialSignupScreen from '@/app/(auth)/social-signup';
import SocialLoginButtons from '@/components/auth/SocialLoginButtons';
import { useSocialPendingStore } from '@/stores/socialPendingStore';

const alert = jest.spyOn(NativeAlert, 'alert').mockImplementation(() => {});
const pending = { provider: 'KAKAO' as const, token: 'tok', email: 'me@example.test' };

beforeEach(() => {
  jest.clearAllMocks();
  useSocialPendingStore.setState({ pending: null });
  mockSignIn.mockResolvedValue('tok');
});

it('계정 고르기를 닫으면 서버를 부르지 않는다', async () => {
  mockSignIn.mockResolvedValue(null);
  await render(<SocialLoginButtons />);
  await fireEvent.press(screen.getByTestId('social-google'));
  await waitFor(() => expect(mockSignIn).toHaveBeenCalledWith('GOOGLE'));
  expect(mockStore.socialLogin).not.toHaveBeenCalled();
  expect(alert).not.toHaveBeenCalled();
});

it.each([
  ['SIGNUP_REQUIRED', '/(auth)/social-signup'],
  ['LINK_REQUIRED', '/(auth)/social-link'],
])('%s 이면 토큰을 메모리에 두고 %s 로 간다', async (status, path) => {
  mockStore.socialLogin.mockResolvedValue({ status, email: pending.email, hasPassword: true });
  await render(<SocialLoginButtons />);
  await fireEvent.press(screen.getByTestId('social-kakao'));
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith(path));
  expect(useSocialPendingStore.getState().pending).toEqual(pending);
});

it('비밀번호가 없는 계정이면 연결 화면 대신 원래 수단을 알려 준다', async () => {
  mockStore.socialLogin.mockResolvedValue({ status: 'LINK_REQUIRED', email: pending.email, hasPassword: false, linkedProviders: ['GOOGLE'] });
  await render(<SocialLoginButtons />);
  await fireEvent.press(screen.getByTestId('social-kakao'));
  await waitFor(() => expect(alert).toHaveBeenCalled());
  expect(alert.mock.calls[0][1]).toContain('Google 로그인으로');
  expect(mockPush).not.toHaveBeenCalled();
});

it('첫 가입은 필수 값이 있어야 보내고, 이메일은 보내지 않는다', async () => {
  useSocialPendingStore.setState({ pending });
  mockStore.socialSignup.mockResolvedValue(undefined);
  await render(<SocialSignupScreen />);
  await fireEvent.press(screen.getByTestId('social-signup-submit'));
  expect(mockStore.socialSignup).not.toHaveBeenCalled();

  await fireEvent.changeText(screen.getByTestId('social-signup-username'), 'tester');
  await fireEvent.changeText(screen.getByTestId('social-signup-birth-date'), '20000131');
  await fireEvent.press(screen.getByTestId('signup-consent-all'));
  await fireEvent.press(screen.getByTestId('social-signup-submit'));
  await waitFor(() => expect(mockStore.socialSignup).toHaveBeenCalledWith({
    provider: 'KAKAO', token: 'tok', username: 'tester', sex: 'NONE', birthDate: '2000-01-31',
    consents: [{ type: 'TERMS', version: 'v1' }, { type: 'PRIVACY', version: 'v1' }],
  }));
  expect(mockStore.setUsageConsent).not.toHaveBeenCalled();
});

it('연결 화면에서 비밀번호가 틀리면 칸 아래에 서버의 이유를 보여 준다', async () => {
  useSocialPendingStore.setState({ pending });
  mockStore.socialLink.mockRejectedValue({ response: { status: 401, data: { code: 'A005', message: '비밀번호가 일치하지 않습니다.' } } });
  await render(<SocialLinkScreen />);
  await fireEvent.changeText(screen.getByTestId('social-link-password'), 'wrong-pass');
  await fireEvent.press(screen.getByTestId('social-link-submit'));
  await waitFor(() => expect(screen.getByText('비밀번호가 일치하지 않습니다.')).toBeTruthy());
  expect(mockStore.socialLink).toHaveBeenCalledWith({ provider: 'KAKAO', token: 'tok', password: 'wrong-pass' });
  expect(alert).not.toHaveBeenCalled();
});
