/**
 * 약관 재동의 화면 — 필수 약관에 모두 동의해야 넘어가고, 동의하지 않을 길도 있어야 한다(#1461, A-08).
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
const mockAlert = jest.fn();
const mockLogout = jest.fn();
const mockRefresh = jest.fn();
const mockGetStatus = jest.fn();
const mockRecord = jest.fn();

jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@/utils/legalLinks', () => ({ openLegalDocument: jest.fn() }));
jest.mock('@/stores/authStore', () => ({
  useAuthStore: (sel: (s: object) => unknown) => sel({ logout: mockLogout, refreshConsentStatus: mockRefresh }),
}));
jest.mock('@/services/consentService', () => ({
  consentService: { getStatus: () => mockGetStatus(), record: (c: unknown) => mockRecord(c) },
}));

import ConsentScreen from '@/app/consent';

const status = (terms: string) => ({ data: { current: { TERMS: terms, PRIVACY: '2' }, missing: ['TERMS', 'PRIVACY'], history: [] } });
const agreeButton = () => screen.getByRole('button', { name: '동의하고 계속' });
const checkAll = async () => {
  await fireEvent.press(await screen.findByRole('checkbox', { name: '이용약관에 동의합니다' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: '개인정보 수집·이용에 동의합니다' }));
};

beforeEach(() => {
  jest.clearAllMocks();
  mockGetStatus.mockResolvedValue(status('3'));
  mockRecord.mockResolvedValue({});
});
afterEach(cleanup);

it('하나만 체크하면 넘어갈 수 없다', async () => {
  await render(<ConsentScreen />);
  await fireEvent.press(await screen.findByRole('checkbox', { name: '이용약관에 동의합니다' }));
  expect(agreeButton().props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(agreeButton());
  expect(mockRecord).not.toHaveBeenCalled();
});

it('서버가 알려 준 현재 버전으로 동의를 남기고 메인으로 간다', async () => {
  await render(<ConsentScreen />);
  await checkAll();
  await fireEvent.press(agreeButton());
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(tabs)'));
  expect(mockRecord).toHaveBeenCalledWith([{ type: 'TERMS', version: '3' }, { type: 'PRIVACY', version: '2' }]);
  expect(mockRefresh).toHaveBeenCalled();
});

it('그사이 약관이 바뀌었으면(409) 새 버전을 받아 그 버전으로 다시 보낸다', async () => {
  mockRecord.mockRejectedValueOnce({ response: { status: 409, data: { message: '약관이 바뀌었어요' } } });
  mockGetStatus.mockResolvedValueOnce(status('3')).mockResolvedValueOnce(status('4'));
  await render(<ConsentScreen />);
  await checkAll();
  await fireEvent.press(agreeButton());
  await waitFor(() => expect(mockGetStatus).toHaveBeenCalledTimes(2));
  expect(mockReplace).not.toHaveBeenCalled();
  await fireEvent.press(agreeButton());
  await waitFor(() => expect(mockRecord).toHaveBeenLastCalledWith(
    [{ type: 'TERMS', version: '4' }, { type: 'PRIVACY', version: '2' }],
  ));
});

it('동의하지 않으면 로그아웃하고 로그인 화면으로 간다', async () => {
  await render(<ConsentScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: '동의하지 않고 로그아웃' }));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(auth)/login'));
  expect(mockLogout).toHaveBeenCalled();
  expect(mockRecord).not.toHaveBeenCalled();
});

it('약관 정보를 못 받으면 알리고 동의 버튼은 눌리지 않는다', async () => {
  mockGetStatus.mockRejectedValue({ response: { status: 500 } });
  await render(<ConsentScreen />);
  expect(await screen.findByText(/약관 정보를 불러오지 못했어요/)).toBeTruthy();
  expect(agreeButton().props.accessibilityState.disabled).toBe(true);
});

it('약관 정보를 못 받으면 «다시 시도» 로 다시 받는다', async () => {
  mockGetStatus.mockRejectedValueOnce(new Error('network'));
  await render(<ConsentScreen />);
  await fireEvent.press(await screen.findByText('다시 시도'));
  expect(await screen.findByRole('checkbox', { name: '이용약관에 동의합니다' })).toBeTruthy();
});
