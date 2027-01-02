import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import OnboardingScreen from '@/app/(onboarding)/index';
import { memberService } from '@/services/memberService';

// 서버는 weight 를 현재 체중으로 보고 칼로리를 계산한다. 예전에는 이 화면이 «목표 몸무게» 를 물어 칼로리가 틀렸다.

jest.mock('expo-router', () => ({ useRouter: () => ({ replace: jest.fn() }), useLocalSearchParams: () => ({}) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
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

  // «다음» 이 눌리지 않으면 이유를 보여 준다
  expect(await screen.findByText('운동 수준을 골라주세요')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('onboarding-level-STARTER'));
  expect(screen.queryByText('운동 수준을 골라주세요')).toBeNull();
  await next();
  await fireEvent.press(screen.getByTestId('onboarding-health-consent'));
  // 빈 칸으로는 넘어가지 않는다 — 기본값이 저장되면 남의 몸으로 칼로리가 계산된다.
  await next();
  expect(screen.getByText('키가 어떻게 되시나요?')).toBeTruthy();
  expect(screen.getByText('키를 100~220cm 사이로 입력해주세요')).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('키(cm)'), '172');
  await next();

  expect(screen.getByText('현재 몸무게가 어떻게 되시나요?')).toBeTruthy();
  expect(screen.queryByText(/목표/)).toBeNull();
  expect(screen.getByLabelText('현재 몸무게(kg)').props.value).toBe('');
  await fireEvent.changeText(screen.getByLabelText('현재 몸무게(kg)'), '81');
  await fireEvent.press(screen.getByLabelText('현재 몸무게(kg) 1 늘리기'));
  await next();

  await fireEvent.press(screen.getByTestId('onboarding-persona-BEGINNER'));
  await next();
  await waitFor(() =>
    expect(memberService.updateOnboarding).toHaveBeenCalledWith('a@b.c', expect.objectContaining({ height: 172, weight: 82 })));
});
