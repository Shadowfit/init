import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import OnboardingScreen from '@/app/(onboarding)/index';
import { memberService } from '@/services/memberService';

// 마이페이지 «수정» 으로 들어왔을 때 기존 값을 못 불러오면, 예전에는 알리지 않고 170cm·70kg 을 보여 줬다.
// 그대로 «완료» 를 누르면 실제 키·몸무게가 그 값으로 바뀌었다.

jest.mock('expo-router', () => ({ useRouter: () => ({ replace: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-native-community/slider', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: (props: object) => <View testID="slider" {...props} /> };
});
jest.mock('@/services/memberService', () => ({
  memberService: { getOnboarding: jest.fn(), updateOnboarding: jest.fn() },
}));
jest.mock('@/services/consentService', () => ({
  consentService: {
    getStatus: jest.fn().mockResolvedValue({
      data: { agreed: [{ type: 'HEALTH_INFO', version: 'v' }], current: { HEALTH_INFO: 'v' } },
    }),
    record: jest.fn().mockResolvedValue({}),
  },
}));
jest.mock('@/lib/queryClient', () => ({
  queryClient: { invalidateQueries: jest.fn() }, queryKeys: { onboardingAll: ['onboarding'] },
}));
jest.mock('@/stores/authStore', () => ({
  useAuthStore: (sel: (s: object) => unknown) =>
    sel({ user: { email: 'a@b.c' }, markOnboardingCompleted: jest.fn() }),
}));

const getOnboarding = memberService.getOnboarding as jest.Mock;
const updateOnboarding = memberService.updateOnboarding as jest.Mock;
const saved = { workoutLevel: 'ADVANCED', height: 158, weight: 49, selectedPersona: 'DIET' };
const next = () => fireEvent.press(screen.getByTestId('onboarding-next'));

beforeEach(() => {
  getOnboarding.mockReset();
  updateOnboarding.mockReset().mockResolvedValue({});
});

test('기존 값을 못 불러오면 기본값 대신 실패를 알리고, 다시 불러온 값으로 저장한다', async () => {
  getOnboarding.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValue({ data: saved });
  await render(<OnboardingScreen />);

  await waitFor(() => expect(screen.getByText('저장된 정보를 불러오지 못했어요.')).toBeTruthy());
  expect(screen.queryByTestId('onboarding-next')).toBeNull();

  await fireEvent.press(screen.getByText('다시 시도'));
  await waitFor(() => expect(screen.getByTestId('onboarding-next')).toBeTruthy());
  await next();
  await next();
  await next();
  await next();
  await waitFor(() => expect(updateOnboarding).toHaveBeenCalledWith('a@b.c', saved));
});

test('불러오는 동안에는 고를 수 없다 — 늦게 온 응답이 고른 값을 덮지 않는다', async () => {
  let respond: (v: unknown) => void = () => {};
  getOnboarding.mockReturnValue(new Promise((r) => { respond = r; }));
  await render(<OnboardingScreen />);
  expect(screen.queryByTestId('onboarding-next')).toBeNull();
  expect(screen.queryByTestId('onboarding-level-STARTER')).toBeNull();

  await act(async () => respond({ data: saved }));
  expect(screen.getByTestId('onboarding-next')).toBeTruthy();
});
