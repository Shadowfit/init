import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import CompareScreen from '@/app/compare/[id]';
import { motionRecorder } from '@/lib/motion/recorder';

// 3D 비교의 «없음»·«실패»(#1493) — 실패했는데 «불러오는 중» 이 남으면 사용자가 할 수 있는 것이 없다.
const mockReplace = jest.fn();
let mockMounts = 0;
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: '1' }),
  useRouter: () => ({ canGoBack: () => true, back: jest.fn(), replace: mockReplace }),
}));
jest.mock('@/components/compare/MotionCompareView', () => ({
  __esModule: true,
  default: function FailingScene({ onFail }: { onFail?: () => void }) {
    // 처음 만들 때만 실패한다 — «다시 시도» 가 장면을 새로 만드는지 본다.
    require('react').useEffect(() => { if (++mockMounts === 1) onFail?.(); }, [onFail]);
    return null;
  },
}));

beforeEach(() => { mockMounts = 0; });
afterEach(() => jest.restoreAllMocks());

test('기록이 없으면 운동하러 갈 수 있다', async () => {
  jest.spyOn(motionRecorder, 'get').mockReturnValue(null);
  await render(<CompareScreen />);
  await fireEvent.press(screen.getByText('운동하러 가기'));
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)/exercise');
});

test('기준 시범을 못 읽으면 «불러오는 중» 대신 다시 시도를 보인다', async () => {
  jest.spyOn(motionRecorder, 'get').mockReturnValue({ exercise: 'squat', aspect: 0.75, truncated: false, frames: [{ t: 1, lm: null, reps: 0, lead: null }] });
  await render(<CompareScreen />);
  expect(screen.getByText('기준 시범을 불러오지 못했어요.')).toBeTruthy();
  expect(screen.queryByText('기준 시범을 불러오는 중…')).toBeNull();

  await act(async () => { fireEvent.press(screen.getByText('다시 시도')); });
  expect(mockMounts).toBe(2);
  expect(screen.getByText('기준 시범을 불러오는 중…')).toBeTruthy();
});
