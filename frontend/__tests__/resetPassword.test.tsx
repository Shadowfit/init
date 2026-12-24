/** 비밀번호 재설정(문서 41) — 코드 요청, 입력 검사, 코드 오류는 칸 아래에, 성공하면 로그인으로. */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockBack = jest.fn();
const mockRequest = jest.fn();
const mockReset = jest.fn();
const mockAlert = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, replace: jest.fn(), canGoBack: () => true }),
}));
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@/services/authService', () => ({
  authService: { requestPasswordReset: (e: string) => mockRequest(e), resetPassword: (d: unknown) => mockReset(d) },
}));

import ResetPasswordScreen from '@/app/(auth)/reset-password';

const fail = (code: string, message: string) => ({ response: { status: 400, data: { code, message } } });
const toCodeStep = async () => {
  mockRequest.mockResolvedValue({});
  await render(<ResetPasswordScreen />);
  await fireEvent.changeText(screen.getByTestId('reset-email'), ' me@example.test ');
  await fireEvent.press(screen.getByTestId('reset-request'));
  await waitFor(() => expect(screen.getByTestId('reset-code')).toBeTruthy());
};
const fill = async (code: string, password: string, confirm = password) => {
  await fireEvent.changeText(screen.getByTestId('reset-code'), code);
  await fireEvent.changeText(screen.getByTestId('reset-password'), password);
  await fireEvent.changeText(screen.getByTestId('reset-password-confirm'), confirm);
  await fireEvent.press(screen.getByTestId('reset-submit'));
};

beforeEach(() => jest.clearAllMocks());

it('이메일로 코드를 받고, 새 비밀번호를 보내면 로그인으로 돌아간다', async () => {
  mockReset.mockResolvedValue({});
  await toCodeStep();
  expect(mockRequest).toHaveBeenCalledWith('me@example.test');
  await fill('012 345', 'new-password');
  await waitFor(() => expect(mockBack).toHaveBeenCalled());
  expect(mockReset).toHaveBeenCalledWith({ email: 'me@example.test', code: '012345', newPassword: 'new-password' });
  expect(mockAlert).toHaveBeenCalledWith('비밀번호를 바꿨어요', expect.any(String));
});

it('빠진 칸이 있으면 보내지 않고, 서버가 코드를 거절하면 코드 칸 아래에 이유를 보여 준다', async () => {
  await toCodeStep();
  await fill('123', 'short', 'other');
  expect(mockReset).not.toHaveBeenCalled();
  expect(screen.getByText('메일로 받은 숫자 6자리를 입력해주세요')).toBeTruthy();
  expect(screen.getByText('비밀번호가 일치하지 않습니다')).toBeTruthy();

  mockReset.mockRejectedValue(fail('A010', '코드가 맞지 않거나 시간이 지났습니다.'));
  await fill('123456', 'new-password');
  await waitFor(() => expect(screen.getByText('코드가 맞지 않거나 시간이 지났습니다.')).toBeTruthy());
  expect(mockBack).not.toHaveBeenCalled();
});

it('메일을 못 보내는 서버면 서버의 문구를 보여 주고 코드 칸으로 넘어가지 않는다', async () => {
  mockRequest.mockRejectedValue(fail('A011', '지금은 메일로 비밀번호를 재설정할 수 없습니다.'));
  await render(<ResetPasswordScreen />);
  await fireEvent.press(screen.getByTestId('reset-request'));
  expect(mockRequest).not.toHaveBeenCalled(); // 이메일이 비어 있으면 안 보낸다
  await fireEvent.changeText(screen.getByTestId('reset-email'), 'me@example.test');
  await fireEvent.press(screen.getByTestId('reset-request'));
  await waitFor(() => expect(mockAlert).toHaveBeenCalledWith('코드를 받지 못했어요', '지금은 메일로 비밀번호를 재설정할 수 없습니다.'));
  expect(screen.queryByTestId('reset-code')).toBeNull();
});

it('다시 받기는 60초 뒤에 눌린다', async () => {
  await toCodeStep();
  await fireEvent.press(screen.getByTestId('reset-resend'));
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/코드 다시 받기 \(\d+초\)/)).toBeTruthy();
});
