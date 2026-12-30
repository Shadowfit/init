/**
 * 루트 가드 판정(utils/authGuard.ts). 특히 «로그인된 채 앱을 다시 켜면 온보딩 첫 화면» — e2e 03 이 잡은 버그.
 */
import { decideAuthRoute, type AuthRouteInput } from '@/utils/authGuard';

const ready: AuthRouteInput = {
  isLoading: false,
  isAuthenticated: true,
  consentMissing: [],
  onboardingCompleted: true,
  firstSegment: '(tabs)',
  onboardingEdit: undefined,
  requireLogin: true,
};

it('온보딩을 마친 사용자가 앱을 다시 켜 «/» 가 온보딩으로 열리면 메인 탭으로 보낸다', () => {
  expect(decideAuthRoute({ ...ready, firstSegment: '(onboarding)' })).toBe('/(tabs)');
});

it('마이페이지 «정보 수정»(?edit=1)으로 들어온 온보딩은 그대로 둔다', () => {
  expect(decideAuthRoute({ ...ready, firstSegment: '(onboarding)', onboardingEdit: '1' })).toBeNull();
});

it('온보딩을 마쳤는데 로그인 화면이면 메인 탭으로, 탭 안에선 그대로', () => {
  expect(decideAuthRoute({ ...ready, firstSegment: '(auth)' })).toBe('/(tabs)');
  expect(decideAuthRoute(ready)).toBeNull();
});

it('온보딩 미완료면 어디서든 온보딩으로, 온보딩 안에선 머문다', () => {
  expect(decideAuthRoute({ ...ready, onboardingCompleted: false })).toBe('/(onboarding)');
  expect(decideAuthRoute({ ...ready, onboardingCompleted: false, firstSegment: '(onboarding)' })).toBeNull();
});

it('조회 중(로딩·동의·온보딩)이면 아무 데도 보내지 않는다', () => {
  expect(decideAuthRoute({ ...ready, isLoading: true, firstSegment: '(onboarding)' })).toBeNull();
  expect(decideAuthRoute({ ...ready, consentMissing: null, firstSegment: '(onboarding)' })).toBeNull();
  expect(decideAuthRoute({ ...ready, onboardingCompleted: null, firstSegment: '(onboarding)' })).toBeNull();
});

it('필수 약관 동의가 빠졌으면 온보딩보다 먼저 재동의 화면으로', () => {
  expect(decideAuthRoute({ ...ready, consentMissing: ['TERMS'], onboardingCompleted: false })).toBe('/consent');
  expect(decideAuthRoute({ ...ready, consentMissing: ['TERMS'], firstSegment: 'consent' })).toBeNull();
});

it('비로그인이면 로그인으로 — 단 개발 둘러보기(requireLogin=false)는 막지 않는다', () => {
  expect(decideAuthRoute({ ...ready, isAuthenticated: false })).toBe('/(auth)/login');
  expect(decideAuthRoute({ ...ready, isAuthenticated: false, firstSegment: '(auth)' })).toBeNull();
  expect(decideAuthRoute({ ...ready, isAuthenticated: false, requireLogin: false })).toBeNull();
});

it('약관 초안은 로그인 전에도, 재동의 전에도 열린다', () => {
  expect(decideAuthRoute({ ...ready, isAuthenticated: false, firstSegment: 'legal' })).toBeNull();
  expect(decideAuthRoute({ ...ready, consentMissing: ['TERMS'], firstSegment: 'legal' })).toBeNull();
});
