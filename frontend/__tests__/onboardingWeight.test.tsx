import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import OnboardingScreen from '@/app/(onboarding)/index';
import { memberService } from '@/services/memberService';

// 서버는 weight 를 현재 체중으로 보고 칼로리를 계산한다. 예전에는 이 화면이 «목표 몸무게» 를 물어 칼로리가 틀렸다.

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
    getStatus: jest.fn().mockResolvedValue({ data: { agreed: [], current: {} } }),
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

const next = () => fireEvent.press(screen.getByTestId('onboarding-next'));

test('현재 몸무게를 묻고, 고른 값을 weight 로 저장한다', async () => {
  (memberService.getOnboarding as jest.Mock).mockResolvedValue({
    data: { workoutLevel: null, height: null, weight: null, selectedPersona: null }, // 신규 회원에게 서버가 주는 답
  });
  (memberService.updateOnboarding as jest.Mock).mockResolvedValue({});
  await render(<OnboardingScreen />);

  await fireEvent.press(screen.getByTestId('onboarding-level-STARTER'));
  await next();
  await fireEvent.press(screen.getByTestId('onboarding-health-consent'));
  await next();

  expect(screen.getByText('현재 몸무게가 어떻게 되시나요?')).toBeTruthy();
  expect(screen.queryByText(/목표/)).toBeNull();
  expect(screen.getByLabelText('현재 몸무게(kg)')).toBeTruthy();
  await fireEvent(screen.getByTestId('slider'), 'valueChange', 82);
  await next();

  await fireEvent.press(screen.getByTestId('onboarding-persona-BEGINNER'));
  await next();
  await waitFor(() =>
    expect(memberService.updateOnboarding).toHaveBeenCalledWith('a@b.c', expect.objectContaining({ weight: 82 })));
});
