/** 가입의 만 14세 확인(#1514) — 없는 날짜는 보내지 않고, 서버가 나이로 거절하면 생년월일 칸 아래에 이유를 보여 준다. */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockSignup = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), router: { replace: jest.fn() } }));
jest.mock('@/stores/authStore', () => ({
  useAuthStore: Object.assign((sel: (s: unknown) => unknown) => sel({ signup: mockSignup, login: jest.fn() }), { getState: () => ({}) }),
}));

import LoginScreen from '@/app/(auth)/login';
import { parseBirthDate } from '@/utils/birthDate';

beforeEach(() => jest.clearAllMocks());

const fill = async (birthDate: string) => {
  await fireEvent.changeText(screen.getByTestId('signup-birth-date'), birthDate);
  await fireEvent.press(screen.getByTestId('signup-submit'));
};

it('생년월일 8자리를 서버가 받는 날짜로 바꾸고, 없는 날짜는 거른다', () => {
  expect(parseBirthDate('20000131')).toBe('2000-01-31');
  expect(parseBirthDate('2000-01-31')).toBe('2000-01-31');
  expect(parseBirthDate('20240229')).toBe('2024-02-29');
  for (const bad of ['20230229', '20001301', '000131', '', '18991231', '2000013a']) expect(parseBirthDate(bad)).toBeNull();
});

it('날짜가 틀리면 보내지 않고, 만 14세 미만이면 서버의 이유를 칸 아래에 보여 준다', async () => {
  await render(<LoginScreen />);
  await fireEvent.press(screen.getAllByText('회원가입')[0]);
  await waitFor(() => expect(screen.getByTestId('signup-birth-date')).toBeTruthy());
  expect(screen.getByText('만 14세 이상인지 확인하는 데만 쓰고 저장하지 않아요.')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('signup-username'), 'tester');
  await fireEvent.changeText(screen.getByTestId('signup-email'), 'me@example.test');
  await fireEvent.changeText(screen.getByTestId('signup-password'), 'secret12');
  await fireEvent.changeText(screen.getByTestId('signup-password-confirm'), 'secret12');
  await fireEvent.press(screen.getByTestId('signup-consent-all'));

  await fill('20001332');
  expect(screen.getByText('생년월일 8자리를 입력해주세요 (예: 20000131)')).toBeTruthy();
  expect(mockSignup).not.toHaveBeenCalled();

  mockSignup.mockRejectedValue({ response: { status: 400, data: { code: 'U012', message: '만 14세 이상만 가입할 수 있습니다.' } } });
  await fill('20200101');
  await waitFor(() => expect(screen.getByText('만 14세 이상만 가입할 수 있습니다.')).toBeTruthy());
  expect(mockSignup).toHaveBeenCalledWith(expect.objectContaining({ birthDate: '2020-01-01' }));
});
