/** 가입 오류는 틀린 칸 아래에 한 줄로. 가입만 되고 로그인이 실패하면 로그인 탭으로 넘긴다. */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { passwordError, PASSWORD_HINT } from '@/utils/passwordRule';
import { SignedUpButLoginFailed, signupFieldErrors } from '@/utils/signupError';

const mockSignup = jest.fn();
const mockAlert = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), router: { replace: jest.fn() } }));
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@/stores/authStore', () => ({
  useAuthStore: Object.assign((sel: (s: unknown) => unknown) => sel({ signup: mockSignup, login: jest.fn() }), { getState: () => ({}) }),
}));

import LoginScreen from '@/app/(auth)/login';

beforeEach(() => jest.clearAllMocks());

const submitFilled = async () => {
  await render(<LoginScreen />);
  await fireEvent.press(screen.getAllByText('회원가입')[0]);
  await waitFor(() => expect(screen.getByTestId('signup-email')).toBeTruthy());
  expect(screen.getByText(PASSWORD_HINT)).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('signup-username'), 'tester');
  await fireEvent.changeText(screen.getByTestId('signup-email'), 'me@example.test');
  await fireEvent.changeText(screen.getByTestId('signup-password'), 'secret12');
  await fireEvent.changeText(screen.getByTestId('signup-password-confirm'), 'secret12');
  await fireEvent.changeText(screen.getByTestId('signup-birth-date'), '20000131');
  await fireEvent.press(screen.getByTestId('signup-consent-all'));
  await fireEvent.press(screen.getByTestId('signup-submit'));
};
const fail = (code: string, message: string) => ({ response: { status: 400, data: { code, message } } });

it('서버 코드와 검증 문구를 칸으로 나눈다', () => {
  expect(signupFieldErrors('U004', '이미 사용 중인 닉네임입니다.')).toEqual({ username: '이미 사용 중인 아이디예요' });
  expect(signupFieldErrors('C001', 'password: 비밀번호가 너무 깁니다. (영문·숫자 기준 72자, 한글은 24자 이내), consents[0].version: 버전이 필요합니다.'))
    .toEqual({ password: '비밀번호가 너무 깁니다. (영문·숫자 기준 72자, 한글은 24자 이내)', consent: '버전이 필요합니다.' });
  expect(signupFieldErrors('C002', '서버 오류')).toEqual({});
});

it('비밀번호 조건은 서버와 같다 — 6자 이상, 72바이트 이하', () => {
  expect(passwordError('12345')).toBeDefined();
  expect(passwordError('123456')).toBeUndefined();
  expect(passwordError('가'.repeat(24))).toBeUndefined();
  expect(passwordError('가'.repeat(25))).toBeDefined();
});

it('이미 가입한 이메일은 팝업 없이 이메일 칸 아래에 보인다', async () => {
  mockSignup.mockRejectedValue(fail('U003', '이미 가입된 사용자입니다.'));
  await submitFilled();
  await waitFor(() => expect(screen.getByText('이미 가입한 이메일이에요')).toBeTruthy());
  expect(mockAlert).not.toHaveBeenCalled();
});

it('칸을 알 수 없는 오류는 상태 코드 없는 제목의 팝업으로 알린다', async () => {
  mockSignup.mockRejectedValue({ response: { status: 500, data: {} } });
  await submitFilled();
  await waitFor(() => expect(mockAlert).toHaveBeenCalledWith('회원가입하지 못했어요', '잠시 후 다시 시도해주세요.'));
});

it('가입만 되고 로그인이 실패하면 가입됐다고 알리고 로그인 탭에 이메일을 채운다', async () => {
  mockSignup.mockRejectedValue(new SignedUpButLoginFailed());
  await submitFilled();
  await waitFor(() => expect(screen.getByTestId('login-email').props.value).toBe('me@example.test'));
  expect(screen.getByText('가입은 됐어요. 방금 만든 비밀번호로 로그인해주세요.')).toBeTruthy();
  expect(mockAlert).not.toHaveBeenCalled();
});
