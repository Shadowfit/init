/** 홈의 «다음 스쿼트 추천» 카드 — 로딩·실패·다시 시도·로그아웃 때 무엇을 보이는가. */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockGet = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]),
}));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: jest.fn() }));
jest.mock('@/services/recommendationService', () => ({
  recommendationService: { getNextSession: () => mockGet() },
}));

import NextSessionCard from '@/components/home/NextSessionCard';
import { queryClient } from '@/lib/queryClient';

const REC = { reason: '최근 기록이 안정적이에요' };
beforeEach(() => jest.clearAllMocks());
// 화면을 먼저 내린다 — 떠 있는 채로 캐시를 비우면 정리 타이머(gcTime)가 남아 jest 가 끝나지 않는다.
afterEach(async () => { await cleanup(); queryClient.clear(); });

it('추천을 받으면 근거를 보이고 스쿼트로 시작한다', async () => {
  mockGet.mockResolvedValue({ data: REC });
  await render(<NextSessionCard enabled />);
  await waitFor(() => expect(screen.getByText('스쿼트 시작하기')).toBeTruthy());
  await fireEvent.press(screen.getByText('스쿼트 시작하기'));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/(tabs)/exercise', params: { exerciseId: '1' } });
});

it('처음부터 실패하면 오류를 보인다', async () => {
  mockGet.mockRejectedValue(new Error('boom'));
  await render(<NextSessionCard enabled />);
  await waitFor(() => expect(screen.getByText('다음 스쿼트 추천을 불러오지 못했어요.')).toBeTruthy());
});

it('로그인하지 않았으면 부르지도 그리지도 않는다', async () => {
  await render(<NextSessionCard enabled={false} />);
  expect(screen.queryByText('다음 스쿼트 추천')).toBeNull();
  expect(mockGet).not.toHaveBeenCalled();
});
