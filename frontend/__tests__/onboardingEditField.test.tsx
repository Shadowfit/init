import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import OnboardingScreen from '@/app/(onboarding)/index';
import { memberService } from '@/services/memberService';
import { consentService } from '@/services/consentService';

// 마이페이지에서 항목 하나만 고친다 — 그 값만 보내고 마이페이지로 돌아간다.

const mockBack = jest.fn();
let mockField = 'persona';
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ edit: '1', field: mockField }),
}));
jest.mock('@/services/memberService', () => ({
  memberService: { getOnboarding: jest.fn(), updateOnboarding: jest.fn() },
}));
jest.mock('@/services/consentService', () => ({
  consentService: { getStatus: jest.fn(), record: jest.fn() },
}));
jest.mock('@/lib/queryClient', () => ({
  queryClient: { invalidateQueries: jest.fn() }, queryKeys: { onboardingAll: ['onboarding'] },
}));
jest.mock('@/stores/authStore', () => ({
  useAuthStore: (sel: (s: object) => unknown) =>
    sel({ user: { email: 'a@b.c' }, markOnboardingCompleted: jest.fn() }),
}));

const update = memberService.updateOnboarding as jest.Mock;
const record = consentService.record as jest.Mock;
// 건강정보 동의를 거둔 회원 — 키·몸무게·수준이 지워져 있다.
const withdrawn = { workoutLevel: null, height: null, weight: null, selectedPersona: 'DIET' };

beforeEach(() => {
  jest.clearAllMocks();
  (memberService.getOnboarding as jest.Mock).mockResolvedValue({ data: withdrawn });
  (consentService.getStatus as jest.Mock).mockResolvedValue({ data: { agreed: [], current: {} } });
  update.mockResolvedValue({});
  record.mockResolvedValue({});
});

test('트레이너만 바꿀 때는 건강정보 동의를 묻지 않고 그 값만 보낸다', async () => {
  mockField = 'persona';
  await render(<OnboardingScreen />);
  expect(screen.queryByTestId('onboarding-health-consent')).toBeNull();

  await fireEvent.press(screen.getByTestId('onboarding-persona-REHAB'));
  await fireEvent.press(screen.getByText('저장'));

  await waitFor(() => expect(mockBack).toHaveBeenCalled());
  expect(update).toHaveBeenCalledWith('a@b.c', { selectedPersona: 'REHAB' });
  expect(record).not.toHaveBeenCalled();
});

test('몸무게만 고칠 때 동의가 없으면 그 화면에서 받고, 동의한 뒤에만 저장한다', async () => {
  mockField = 'weight';
  await render(<OnboardingScreen />);
  await fireEvent.changeText(screen.getByLabelText('현재 몸무게(kg)'), '63.5');
  await fireEvent.press(screen.getByText('저장'));
  expect(update).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByTestId('onboarding-health-consent'));
  await fireEvent.press(screen.getByText('저장'));

  await waitFor(() => expect(mockBack).toHaveBeenCalled());
  expect(record).toHaveBeenCalled();
  expect(update).toHaveBeenCalledWith('a@b.c', { weight: 63.5 });
});

test('첫 항목 화면에도 뒤로가기가 있다', async () => {
  mockField = 'level';
  await render(<OnboardingScreen />);
  await fireEvent.press(screen.getByLabelText('뒤로가기'));
  expect(mockBack).toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});
