/** 커뮤니티 이용 규칙 동의(문서 40 R6) — 처음 한 번만 받고, 거절해도 모임만 막힌다. 스토어는 진짜를 쓴다. */
import React from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
const mockStatus = jest.fn();
const mockRecord = jest.fn();
const mockAlert = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }), router: { replace: jest.fn() } }));
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@/services/consentService', () => ({
  consentService: { getStatus: () => mockStatus(), record: (items: unknown) => mockRecord(items) },
}));

import CommunityConsentGate from '@/components/social/CommunityConsentGate';
import { useAuthStore } from '@/stores/authStore';

const status = (...versions: string[]) => ({
  data: {
    enforced: true, missing: [],
    current: { TERMS: 'v1', PRIVACY: 'v1', HEALTH_INFO: 'v1', COMMUNITY: 'v2' },
    agreed: versions.map((version) => ({ type: 'COMMUNITY', version, agreedAt: '2026-12-24T09:00:00' })),
  },
});
const open = () => render(<CommunityConsentGate><Text>모임 화면</Text></CommunityConsentGate>);

beforeEach(async () => {
  jest.clearAllMocks();
  await act(async () => useAuthStore.setState({ communityAgreed: null }));
});

it('동의 전에는 규칙을 보여 주고, 체크해야 버튼이 눌린다. 서버의 현재 버전으로 기록한 뒤 모임이 열린다', async () => {
  mockStatus.mockResolvedValue(status('v1')); // 옛 버전 동의는 동의로 치지 않는다
  mockRecord.mockImplementation(async () => { mockStatus.mockResolvedValue(status('v1', 'v2')); });
  await open();
  await waitFor(() => expect(screen.getByText('모임을 시작하기 전에')).toBeTruthy());
  expect(screen.queryByText('모임 화면')).toBeNull();

  await fireEvent.press(screen.getByText('동의하고 시작'));
  expect(mockRecord).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByTestId('community-consent'));
  await fireEvent.press(screen.getByText('동의하고 시작'));
  await waitFor(() => expect(screen.getByText('모임 화면')).toBeTruthy());
  expect(mockRecord).toHaveBeenCalledWith([{ type: 'COMMUNITY', version: 'v2' }]);
});

it('이미 동의했으면 바로 열고, 한 번 읽은 뒤에는 다시 묻지 않는다', async () => {
  mockStatus.mockResolvedValue(status('v2'));
  const first = await open();
  await waitFor(() => expect(screen.getByText('모임 화면')).toBeTruthy());
  await first.unmount();
  await open();
  expect(screen.getByText('모임 화면')).toBeTruthy();
  expect(mockStatus).toHaveBeenCalledTimes(1);
});

it('나중에 하면 기록 없이 홈으로 간다', async () => {
  mockStatus.mockResolvedValue(status());
  await open();
  await waitFor(() => expect(screen.getByText('나중에 할게요')).toBeTruthy());
  await fireEvent.press(screen.getByText('나중에 할게요'));
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  expect(mockRecord).not.toHaveBeenCalled();
});

it('조회에 실패하면 열지 않고 다시 시도하게 한다', async () => {
  mockStatus.mockRejectedValueOnce(new Error('down')).mockResolvedValue(status('v2'));
  await open();
  await waitFor(() => expect(screen.getByText('다시 시도')).toBeTruthy());
  await fireEvent.press(screen.getByText('다시 시도'));
  await waitFor(() => expect(screen.getByText('모임 화면')).toBeTruthy());
});

it('기록에 실패하면 화면에 남고 이유를 보여 준다', async () => {
  mockStatus.mockResolvedValue(status());
  mockRecord.mockRejectedValue({ response: { status: 409, data: { message: '약관이 개정되었습니다.' } } });
  await open();
  await waitFor(() => expect(screen.getByTestId('community-consent')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('community-consent'));
  await fireEvent.press(screen.getByText('동의하고 시작'));
  await waitFor(() => expect(mockAlert).toHaveBeenCalledWith('동의를 저장하지 못했어요', '약관이 개정되었습니다.'));
  expect(screen.queryByText('모임 화면')).toBeNull();
});
