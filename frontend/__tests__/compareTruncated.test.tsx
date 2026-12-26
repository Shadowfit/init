import { render, screen } from '@testing-library/react-native';
import CompareScreen from '@/app/compare/[id]';
import { motionRecorder } from '@/lib/motion/recorder';

// 기록이 한도에서 잘렸으면 비교 화면이 알려야 한다 — 말하지 않으면 뒤 회차가 왜 없는지 알 수 없다(#1307).
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: '1' }),
  useRouter: () => ({ canGoBack: () => true, back: jest.fn(), replace: jest.fn() }),
}));
jest.mock('@/components/compare/MotionCompareView', () => ({ __esModule: true, default: () => null }));

const record = (truncated: boolean) => jest.spyOn(motionRecorder, 'get').mockReturnValue({
  exercise: 'squat', aspect: 0.75, truncated, frames: [{ t: 1805, lm: null, reps: 0, lead: null }],
});

afterEach(() => jest.restoreAllMocks());

test('기록이 잘렸으면 몇 분까지인지 알린다', async () => {
  record(true);
  await render(<CompareScreen />);
  expect(screen.getByText(/앞부분 30분까지만 기록했어요/)).toBeTruthy();
});

test('다 기록됐으면 안내가 없다', async () => {
  record(false);
  await render(<CompareScreen />);
  expect(screen.queryByText(/까지만 기록했어요/)).toBeNull();
});
