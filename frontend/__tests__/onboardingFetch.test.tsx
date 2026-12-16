import { fetchOnboardingWithRetry } from '@/stores/authStore';
import { memberService } from '@/services/memberService';

jest.mock('@/services/memberService', () => ({ memberService: { getOnboarding: jest.fn() } }));
jest.mock('@/services/secureStorage', () => ({
  getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn(),
}));

const getOnboarding = memberService.getOnboarding as jest.Mock;
const noSleep = () => Promise.resolve();
const done = { id: 1, username: 'u', workoutLevel: 'STARTER', height: 170, weight: 60 };
const netErr = () => Object.assign(new Error('Network Error'), { response: undefined });
const httpErr = (status: number) => Object.assign(new Error(`HTTP ${status}`), { response: { status } });

beforeEach(() => getOnboarding.mockReset());

describe('fetchOnboardingWithRetry', () => {
  it('한 번에 되면 그대로 돌려준다', async () => {
    getOnboarding.mockResolvedValue({ data: done });
    await expect(fetchOnboardingWithRetry('a@b.c', noSleep)).resolves.toEqual(done);
    expect(getOnboarding).toHaveBeenCalledTimes(1);
  });

  it('망 끊김·5xx 는 다시 시도해서 실제 상태를 가져온다 — 온보딩을 마친 사용자를 다시 보내지 않는다', async () => {
    getOnboarding.mockRejectedValueOnce(netErr()).mockRejectedValueOnce(httpErr(503)).mockResolvedValue({ data: done });
    await expect(fetchOnboardingWithRetry('a@b.c', noSleep)).resolves.toEqual(done);
    expect(getOnboarding).toHaveBeenCalledTimes(3);
  });

  it('세 번 다 실패하면 던진다', async () => {
    getOnboarding.mockRejectedValue(netErr());
    await expect(fetchOnboardingWithRetry('a@b.c', noSleep)).rejects.toThrow('Network Error');
    expect(getOnboarding).toHaveBeenCalledTimes(3);
  });

  it('4xx 는 다시 시도하지 않는다', async () => {
    getOnboarding.mockRejectedValue(httpErr(404));
    await expect(fetchOnboardingWithRetry('a@b.c', noSleep)).rejects.toThrow('HTTP 404');
    expect(getOnboarding).toHaveBeenCalledTimes(1);
  });
});
