/** 마이페이지의 건강정보 동의 거두기(#1512) — 무엇이 지워지는지 먼저 알리고, 확인해야 보내고, 지운 뒤에는 항목이 사라진다. */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockWithdraw = jest.fn();
const mockOnboarding = jest.fn();
const mockAlert = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), router: { replace: jest.fn() }, useFocusEffect: (cb: () => void) => useEffect(cb, [cb]) };
});
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: () => {} }));
jest.mock('@/services/consentService', () => ({ consentService: { withdrawHealthInfo: () => mockWithdraw() } }));
jest.mock('@/services/memberService', () => ({ memberService: { getOnboarding: () => mockOnboarding() } }));
jest.mock('@/services/preferenceService', () => ({ preferenceService: new Proxy({}, { get: () => () => new Promise(() => {}) }) }));
jest.mock('@/services/inquiryService', () => ({ inquiryService: new Proxy({}, { get: () => () => new Promise(() => {}) }) }));
jest.mock('@/services/noticeService', () => ({ noticeService: new Proxy({}, { get: () => () => new Promise(() => {}) }) }));

import MyPageScreen from '@/app/(tabs)/mypage';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';

const profile = { id: 1, username: 'me', selectedPersona: 'BEGINNER', workoutLevel: 'BEGINNER', height: 170, weight: 65, preferredUrl: null, onboardingCompleted: true };
beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ user: { email: 'me@example.test', username: 'me' } as never });
});
afterEach(async () => { await cleanup(); queryClient.clear(); });

it('지울 것을 알려 확인받은 뒤에만 보내고, 끝나면 항목이 사라진다', async () => {
  mockOnboarding.mockResolvedValue({ data: profile });
  mockWithdraw.mockResolvedValue({});
  await render(<MyPageScreen />);
  await waitFor(() => expect(screen.getByText('건강정보 동의 거두기')).toBeTruthy());
  await fireEvent.press(screen.getByText('건강정보 동의 거두기'));
  const [, body, buttons] = mockAlert.mock.calls[0];
  expect(body).toMatch(/키, 몸무게, 운동 수준과 지난 운동의 칼로리를 지워요/);
  expect(mockWithdraw).not.toHaveBeenCalled();

  mockOnboarding.mockResolvedValue({ data: { ...profile, workoutLevel: null, height: null, weight: null } });
  await buttons.find((b: { text: string }) => b.text === '동의 거두기').onPress();
  expect(mockWithdraw).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByText('건강정보 동의 거두기')).toBeNull());
  expect(screen.getByText(/건강정보 동의를 거뒀어요/)).toBeTruthy();
  expect(mockAlert).toHaveBeenCalledTimes(1); // 잘됐다는 말은 화면 안에 보인다(#1494)
});

it('지울 건강정보가 없으면 항목을 보여 주지 않는다', async () => {
  mockOnboarding.mockResolvedValue({ data: { ...profile, workoutLevel: null, height: null, weight: null } });
  await render(<MyPageScreen />);
  await waitFor(() => expect(screen.getByText('개인정보 처리방침')).toBeTruthy());
  expect(screen.queryByText('건강정보 동의 거두기')).toBeNull();
});
