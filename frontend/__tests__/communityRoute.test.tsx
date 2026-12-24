/**
 * 커뮤니티 라우트 가드 — 스위치가 꺼져 있으면 딥링크·옛 푸시로 들어와도 홈으로 돌려보낸다(components/ui/CommunityRoute.tsx).
 * 첫 출시에서 커뮤니티를 뺐다(constants/features.ts). 진입 버튼만 숨기면 `shadowfit://group/3` 으로 그대로 닿는다.
 */
import React from 'react';
import { Text } from 'react-native';
import { render, screen } from '@testing-library/react-native';

const mockCommunity = { on: false };
jest.mock('@/constants/features', () => ({
  get COMMUNITY_ENABLED() {
    return mockCommunity.on;
  },
}));
jest.mock('expo-router', () => {
  const { Text: T } = require('react-native');
  return { Redirect: ({ href }: { href: string }) => <T>{`redirect:${href}`}</T> };
});

jest.mock('@/components/social/CommunityConsentGate', () => ({ children }: { children: unknown }) => children); // 동의 문은 communityConsent.test.tsx 가 본다

import CommunityRoute from '@/components/ui/CommunityRoute';

it('꺼져 있으면 화면 대신 홈으로 보낸다', async () => {
  mockCommunity.on = false;
  await render(<CommunityRoute><Text>모임 화면</Text></CommunityRoute>);
  expect(screen.getByText('redirect:/(tabs)')).toBeTruthy();
  expect(screen.queryByText('모임 화면')).toBeNull();
});

it('켜져 있으면 화면을 그린다', async () => {
  mockCommunity.on = true;
  await render(<CommunityRoute><Text>모임 화면</Text></CommunityRoute>);
  expect(screen.getByText('모임 화면')).toBeTruthy();
});

it('출시 기본값은 꺼짐이다 — 환경변수가 없으면 커뮤니티가 안 보인다', () => {
  const real = jest.requireActual('@/constants/features') as { COMMUNITY_ENABLED: boolean };
  expect(process.env.EXPO_PUBLIC_FEATURE_COMMUNITY).toBeUndefined();
  expect(real.COMMUNITY_ENABLED).toBe(false);
});
