/**
 * 운동 화면 — 운동 중 연결 끊김 (F2, 2026-12-02 결정: 배너 + 자동 재개 + 30초 뒤 묻기).
 *
 * - 끊긴 동안은 프레임을 보내지 않는다(찍어도 못 보내고, 실패가 «AI 서버 문제» 로 잘못 보인다)
 * - 배너가 «인터넷 연결이 끊겼어요» 로 바뀐다
 * - 연결이 돌아오면 다시 보낸다(사용자가 아무것도 안 해도)
 * - 30초 넘게 끊기면 «계속 기다리기 / 나가기» 를 묻고, 나가기는 세션을 끝내지 않고 화면만 나간다
 *
 * 카메라·라우터·서버·네트워크 상태는 가짜로 대체한다. 파일 위치가 app/ 밖인 이유는 exerciseBack.test.tsx 참고.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

const mockBack = jest.fn();
const mockAlert = jest.fn();
const mockDetectFrames = jest.fn();
let mockOffline = false;

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ back: mockBack, replace: jest.fn(), push: jest.fn() }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});

jest.mock('expo-camera', () => ({ useCameraPermissions: () => [{ granted: true, canAskAgain: true }, jest.fn()] }));
// 카메라는 가짜 PoseCameraView — 테스트가 프레임을 직접 흘려 넣는다(testing/poseCameraHarness.tsx).
jest.mock('@/modules/pose-camera', () => require('@/testing/poseCameraHarness').poseCameraModule);
jest.mock('@/lib/devicePose/choiceStore', () => require('@/testing/poseCameraHarness').choiceStoreModule);
jest.mock('@/lib/devicePose/model', () => require('@/testing/poseCameraHarness').modelModule);

jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Error: 'error', Warning: 'warning' },
  ImpactFeedbackStyle: { Light: 'light' },
}));

jest.mock('@/utils/alert', () => ({ Alert: { alert: (...args: unknown[]) => mockAlert(...args) } }));
jest.mock('@/lib/beepPlayer', () => ({ initBeeps: jest.fn(() => Promise.resolve()), playBeep: jest.fn(), releaseBeeps: jest.fn() }));
jest.mock('@/components/exercise/MannequinDemo', () => () => null);
jest.mock('@/lib/motion/recorder', () => ({ motionRecorder: { start: jest.fn(), push: jest.fn(), stop: jest.fn() } }));

jest.mock('@/utils/network', () => ({
  useIsOffline: () => mockOffline,
  useReloadOnReconnect: jest.fn(),
}));

jest.mock('@/services/aiService', () => ({
  aiConfigError: null,
  aiService: { detectPoseFrames: (...a: unknown[]) => mockDetectFrames(...a) },
}));

jest.mock('@/services/exercisesService', () => ({
  exercisesService: {
    startSession: jest.fn(() => Promise.resolve({ data: { sessionId: 7, sessionNonce: 'nonce', aiWorkerIndex: 0, exerciseId: 1 } })),
    endSession: jest.fn(() => Promise.resolve({})),
    getActiveSession: jest.fn(() => Promise.resolve({ status: 204, data: null })),
    reattachSession: jest.fn(),
    getFeedbackTemplates: jest.fn(() => Promise.resolve({ data: [] })),
  },
}));

import ExerciseScreen from '@/app/(tabs)/exercise';
import { exercisesService } from '@/services/exercisesService';
import { emitFrame, framesOk, resetHarness } from '@/testing/poseCameraHarness';

beforeEach(() => {
  jest.clearAllMocks();
  resetHarness();
  mockOffline = false;
  mockDetectFrames.mockResolvedValue(framesOk());
});

afterEach(() => {
  jest.useRealTimers();
});

async function startWorkout() {
  const view = await render(<ExerciseScreen />);
  await fireEvent.press(screen.getByLabelText('운동 시작'));
  await waitFor(() => expect(screen.getByLabelText('운동 종료')).toBeTruthy());
  return view;
}

/** ms 동안 카메라가 ≈15fps 로 프레임을 올린다(끊겨도 카메라는 계속 돈다). */
async function run(ms: number) {
  for (let t = 0; t < ms; t += 67) {
    await act(async () => {
      emitFrame();
      jest.advanceTimersByTime(67);
    });
  }
}

/** 시간만 흘린다(프레임 없음) — 30초 묻기처럼 프레임과 무관한 타이머를 볼 때. */
async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

describe('운동 중 연결 끊김', () => {
  it('끊긴 동안은 프레임을 보내지 않고, 배너가 연결 끊김을 알린다', async () => {
    jest.useFakeTimers();
    const view = await startWorkout();
    await run(1000);
    expect(mockDetectFrames).toHaveBeenCalled(); // 연결돼 있으면 보낸다

    mockDetectFrames.mockClear();
    mockOffline = true;
    await view.rerender(<ExerciseScreen />);
    await run(2000);

    expect(mockDetectFrames).not.toHaveBeenCalled();
    expect(screen.getByText('인터넷 연결이 끊겼어요')).toBeTruthy();
  });

  it('연결이 돌아오면 사용자가 아무것도 안 해도 다시 보낸다', async () => {
    jest.useFakeTimers();
    mockOffline = true;
    const view = await startWorkout();
    await run(2000);
    expect(mockDetectFrames).not.toHaveBeenCalled();

    mockOffline = false;
    await view.rerender(<ExerciseScreen />);
    await run(1000);

    expect(mockDetectFrames).toHaveBeenCalled();
    expect(screen.queryByText('인터넷 연결이 끊겼어요')).toBeNull();
  });

  it('30초 전에 돌아오면 묻지 않는다', async () => {
    jest.useFakeTimers();
    const view = await startWorkout();
    mockOffline = true;
    await view.rerender(<ExerciseScreen />);
    await advance(20_000);

    mockOffline = false;
    await view.rerender(<ExerciseScreen />);
    await advance(20_000);

    expect(mockAlert).not.toHaveBeenCalled();
    expect(screen.queryByTestId('workout-offline-long')).toBeNull();
  });

  it('30초 넘게 끊기면 알림창 없이 «나가기» 를 보이고, 누르면 세션을 끝내지 않고 화면만 나간다', async () => {
    jest.useFakeTimers();
    const view = await startWorkout();
    mockOffline = true;
    await view.rerender(<ExerciseScreen />);
    await advance(29_000);
    expect(screen.queryByTestId('workout-offline-long')).toBeNull();
    await advance(1_000);

    expect(mockAlert).not.toHaveBeenCalled();
    expect(screen.getByText('인터넷 연결이 30초 넘게 끊겨 있어요')).toBeTruthy();
    await fireEvent.press(screen.getByText('나가기'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(exercisesService.endSession).not.toHaveBeenCalled();
  });

  it('30초 넘게 끊겼다 돌아오면, 아무것도 누르지 않아도 안내가 사라지고 이어서 보낸다', async () => {
    jest.useFakeTimers();
    const view = await startWorkout();
    mockOffline = true;
    await view.rerender(<ExerciseScreen />);
    await advance(40_000);
    expect(screen.getByTestId('workout-offline-long')).toBeTruthy();

    mockDetectFrames.mockClear();
    mockOffline = false;
    await view.rerender(<ExerciseScreen />);
    await run(1000);
    expect(screen.queryByTestId('workout-offline-long')).toBeNull();
    expect(mockDetectFrames).toHaveBeenCalled();
  });

  it('운동 전에는 끊겨도 묻지 않는다', async () => {
    jest.useFakeTimers();
    mockOffline = true;
    await render(<ExerciseScreen />);
    await advance(40_000);

    expect(mockAlert).not.toHaveBeenCalled();
    expect(screen.queryByTestId('workout-offline-long')).toBeNull();
  });
});
