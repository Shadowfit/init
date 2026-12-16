/**
 * 운동 화면 — 세션 도중 AI 워커가 죽었다 다시 떠서 «세션 없음» 이 이어질 때, 앱이 재부착을 불러 이어 센다.
 *
 * 2026-12-06 장애 주입 실측(loadtest/results/ai-worker-kill-session-2026-12-06/): 다시 뜬 워커에는 세션이 없고
 * 서버는 그걸 모른다 — 기다리기만 하면 세션은 FAILED, 앱이 재부착을 한 번 부르면 7초 만에 이어 셌다.
 * 틀은 exerciseCameraFailure.test.tsx 와 같다.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

const mockBack = jest.fn();
const mockAlert = jest.fn();
const mockDetectPose = jest.fn();
let mockOffline = false;
const mockTakePicture = jest.fn();
const mockReattach = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ back: mockBack, replace: jest.fn(), push: jest.fn() }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});

// 폴링이 실제로 프레임을 찍을 수 있게 ref 에 takePictureAsync 를 단다.
jest.mock('expo-camera', () => {
  const React = require('react');
  const { View } = require('react-native');
  const CameraView = React.forwardRef(({ children }: { children?: React.ReactNode }, ref: any) => {
    React.useImperativeHandle(ref, () => ({
      takePictureAsync: () => mockTakePicture(),
      getAvailablePictureSizesAsync: () => Promise.resolve([]),
    }));
    return <View>{children}</View>;
  });
  return { CameraView, useCameraPermissions: () => [{ granted: true, canAskAgain: true }, jest.fn()] };
});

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
  aiService: { detectPose: (...a: unknown[]) => mockDetectPose(...a) },
}));

jest.mock('@/services/exercisesService', () => ({
  exercisesService: {
    startSession: jest.fn(() => Promise.resolve({ data: { sessionId: 7, sessionNonce: 'nonce', aiWorkerIndex: 0, exerciseId: 1 } })),
    endSession: jest.fn(() => Promise.resolve({})),
    getActiveSession: jest.fn(() => Promise.resolve({ status: 204, data: null })),
    reattachSession: (...a: unknown[]) => mockReattach(...a),
    getFeedbackTemplates: jest.fn(() => Promise.resolve({ data: [] })),
  },
}));

import ExerciseScreen from '@/app/(tabs)/exercise';

beforeEach(() => {
  jest.clearAllMocks();
  mockOffline = false;
  mockDetectPose.mockResolvedValue({ data: { success: true, rep_count: 0 } });
  mockTakePicture.mockImplementation(() => Promise.resolve({ base64: 'frame' }));
  mockReattach.mockResolvedValue({
    data: { sessionId: 7, sessionNonce: 'nonce', aiWorkerIndex: 0, restoredRepCount: 2, restoredRejectedCount: 0, analyzerStateReset: true, message: '' },
  });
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

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

/** 카메라 호출이 n 번 더 일어날 때까지 폴링 간격씩 흘려보낸다(최대 3초). */
async function advanceUntilCaptured(n = 1) {
  const target = mockTakePicture.mock.calls.length + n;
  for (let i = 0; i < 10 && mockTakePicture.mock.calls.length < target; i++) {
    await advance(330);
  }
}

const LOST = { data: { success: false, skip_reason: 'SESSION_NOT_FOUND', rep_count: null } };
const OK = (reps: number) => ({ data: { success: true, rep_count: reps } });

/** ms 동안 폴링 간격씩 흘려보낸다. */
async function run(ms: number) {
  for (let t = 0; t < ms; t += 330) await advance(330);
}

describe('세션 도중 워커 재시작', () => {
  it('«세션 없음» 이 이어지면 재부착을 불러 되살리고, 운동은 멈추지 않는다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    await run(1000);
    mockDetectPose.mockResolvedValue(LOST);
    // 재부착이 성공하면 AI 가 다시 세션을 안다
    mockReattach.mockImplementation(() => {
      mockDetectPose.mockResolvedValue(OK(2));
      return Promise.resolve({
        data: { sessionId: 7, sessionNonce: 'nonce', aiWorkerIndex: 0, restoredRepCount: 2, restoredRejectedCount: 0, analyzerStateReset: true, message: '' },
      });
    });
    await run(7000);

    expect(mockReattach).toHaveBeenCalledTimes(1);
    expect(mockReattach).toHaveBeenCalledWith(7);
    await run(3000);
    expect(mockAlert).not.toHaveBeenCalledWith('운동 세션 연결 끊김', expect.anything());
    expect(screen.getByLabelText('운동 종료')).toBeTruthy();
  });

  it('시작 직후 잠깐의 «세션 없음» 에는 재부착을 부르지 않는다', async () => {
    jest.useFakeTimers();
    mockDetectPose.mockResolvedValue(LOST);
    await startWorkout();
    await run(2000);
    mockDetectPose.mockResolvedValue(OK(0));
    await run(6000);
    expect(mockReattach).not.toHaveBeenCalled();
  });

  it('재부착을 해도 안 풀리면 몇 번 뒤에 «연결 끊김» 으로 멈춘다', async () => {
    jest.useFakeTimers();
    mockDetectPose.mockResolvedValue(LOST);
    mockReattach.mockRejectedValue({ response: { status: 503 } });
    await startWorkout();
    await run(25_000);

    expect(mockReattach).toHaveBeenCalledTimes(3);
    expect(mockAlert).toHaveBeenCalledWith('운동 세션 연결 끊김', expect.anything());
    expect(screen.getByLabelText('운동 시작')).toBeTruthy();
  });
});
