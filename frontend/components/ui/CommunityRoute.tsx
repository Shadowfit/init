import type { ReactNode } from 'react';
import { Redirect } from 'expo-router';

import { COMMUNITY_ENABLED } from '@/constants/features';

/**
 * 커뮤니티 화면을 감싼다 — 스위치가 꺼져 있으면 홈으로 돌려보낸다(constants/features.ts).
 *
 * 진입 버튼만 숨기면 앱 scheme 딥링크(`shadowfit://group/3`)나 옛 푸시 알림을 눌러 라우트에 그대로 닿는다
 * (DevOnlyRoute 와 같은 이유). 그래서 <b>라우트 자체</b>를 막는다.
 */
export default function CommunityRoute({ children }: { children: ReactNode }) {
  if (!COMMUNITY_ENABLED) return <Redirect href="/(tabs)" />;
  return <>{children}</>;
}
