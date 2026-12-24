/**
 * 앱을 켤 때 서버에 못 닿는 경우 — 온보딩을 마친 회원을 온보딩 첫 단계로 돌려보내지 않는다.
 * 저장소·서버는 가짜다. 화면 이동 판정(decideAuthRoute)은 진짜를 쓴다.
 */
const mockStore = new Map<string, string>();
jest.mock('@/services/secureStorage', () => ({
  getItemAsync: jest.fn((k: string) => Promise.resolve(mockStore.get(k) ?? null)),
  setItemAsync: jest.fn((k: string, v: string) => { mockStore.set(k, v); return Promise.resolve(); }),
  deleteItemAsync: jest.fn((k: string) => { mockStore.delete(k); return Promise.resolve(); }),
}));
jest.mock('@/services/memberService', () => ({ memberService: { getOnboarding: jest.fn() } }));
jest.mock('@/services/consentService', () => ({ consentService: { getStatus: jest.fn() } }));
jest.mock('@/services/authService', () => ({ authService: { login: jest.fn(), logout: jest.fn(() => Promise.resolve()) } }));

import { useAuthStore } from '@/stores/authStore';
import { memberService } from '@/services/memberService';
import { consentService } from '@/services/consentService';
import { authService } from '@/services/authService';
import { decideAuthRoute } from '@/utils/authGuard';

const getOnboarding = memberService.getOnboarding as jest.Mock;
const getStatus = consentService.getStatus as jest.Mock;
const noAnswer = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK', request: {} });
const DONE = { id: 3, username: '회원', workoutLevel: 'STARTER', height: 170, weight: 60 };

const initial = useAuthStore.getState();
/** 앱을 껐다 켠다 — 메모리는 비고 저장소만 남는다. */
const relaunch = () => useAuthStore.setState(initial, true);
const route = () => decideAuthRoute({
  ...useAuthStore.getState(), firstSegment: '(tabs)', onboardingEdit: undefined, requireLogin: true,
});
const login = () => useAuthStore.getState().login({ email: 'a@b.c', password: 'x' });

beforeEach(() => {
  jest.useFakeTimers();
  mockStore.clear();
  relaunch();
  getOnboarding.mockReset().mockResolvedValue({ data: DONE });
  getStatus.mockReset().mockResolvedValue({ data: { missing: [], agreed: [], current: {} } });
  (authService.login as jest.Mock).mockResolvedValue({ data: { accessToken: 'a', refreshToken: 'r', role: 'USER' } });
});
afterEach(() => jest.useRealTimers());

async function restore() {
  const p = useAuthStore.getState().restoreSession();
  await jest.advanceTimersByTimeAsync(5000); // 조회 재시도 간격(0.5·1.5초)
  await p;
}
const cutNetwork = () => {
  getOnboarding.mockRejectedValue(noAnswer());
  getStatus.mockRejectedValue(noAnswer());
};

it('온보딩을 마친 회원이 끊긴 채 앱을 켜면 온보딩이 아니라 메인에 머문다', async () => {
  await login();
  relaunch();
  cutNetwork();
  await restore();
  expect(route()).toBeNull();
  expect(useAuthStore.getState().user).toMatchObject({ email: 'a@b.c', memberId: 3, username: '회원' });
});

it('온보딩을 안 마친 회원은 끊겨도 온보딩으로 간다', async () => {
  getOnboarding.mockResolvedValue({ data: { ...DONE, height: null } });
  await login();
  relaunch();
  cutNetwork();
  await restore();
  expect(route()).toBe('/(onboarding)');
});

it('기억해 둔 값보다 서버 답이 우선이다', async () => {
  await login();
  relaunch();
  getOnboarding.mockResolvedValue({ data: { ...DONE, height: null } });
  await restore();
  expect(route()).toBe('/(onboarding)');
});

it('로그아웃하면 기억을 지운다 — 다음 계정이 물려받지 않는다', async () => {
  await login();
  await useAuthStore.getState().logout();
  expect(mockStore.size).toBe(0);
});
