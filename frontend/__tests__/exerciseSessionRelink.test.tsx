/**
 * 운동 화면 — 세션 도중 AI 워커가 죽었다 다시 떠서 «세션 없음» 이 이어질 때, 앱이 재부착을 불러 이어 센다.
 *
 * 2026-12-06 장애 주입 실측(loadtest/results/ai-worker-kill-session-2026-12-06/): 다시 뜬 워커에는 세션이 없고
 * 서버는 그걸 모른다 — 기다리기만 하면 세션은 FAILED, 앱이 재부착을 한 번 부르면 7초 만에 이어 셌다.
 * 틀은 exerciseCameraFailure.test.tsx 와 같다. 2026-12-20 사진 경로를 걷어낸 뒤로 좌표 경로(/pose/frames)로 본다.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

const mockBack = jest.fn();
const mockAlert = jest.fn();
const mockDetectFrames = jest.fn();
let mockOffline = false;
const mockReattach = jest.fn();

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
    reattachSession: (...a: unknown[]) => mockReattach(...a),
    getFeedbackTemplates: jest.fn(() => Promise.resolve({ data: [] })),
  },
}));

import ExerciseScreen from '@/app/(tabs)/exercise';
import { emitFrame, framesLost, framesOk, resetHarness } from '@/testing/poseCameraHarness';

const REATTACHED = {
  data: { sessionId: 7, sessionNonce: 'nonce', aiWorkerIndex: 0, restoredRepCount: 2, restoredRejectedCount: 0, analyzerStateReset: true, message: '' },
};

beforeEach(() => {
  jest.clearAllMocks();
  resetHarness();
  mockOffline = false;
  mockDetectFrames.mockResolvedValue(framesOk());
  mockReattach.mockResolvedValue(REATTACHED);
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

const LOST = framesLost;
const OK = (reps: number) => framesOk({ rep_count: reps });

/** ms 동안 카메라가 ≈15fps 로 프레임을 올린다. */
async function run(ms: number) {
  for (let t = 0; t < ms; t += 67) {
    await act(async () => {
      emitFrame();
      jest.advanceTimersByTime(67);
    });
  }
}

describe('세션 도중 워커 재시작', () => {
  it('«세션 없음» 이 이어지면 재부착을 불러 되살리고, 운동은 멈추지 않는다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    await run(1000);
    mockDetectFrames.mockResolvedValue(LOST);
    // 재부착이 성공하면 AI 가 다시 세션을 안다
    mockReattach.mockImplementation(() => {
      mockDetectFrames.mockResolvedValue(OK(2));
      return Promise.resolve(REATTACHED);
    });
    await run(7000);

    expect(mockReattach).toHaveBeenCalledTimes(1);
    expect(mockReattach).toHaveBeenCalledWith(7);
    await run(3000);
    expect(screen.queryByText('운동 세션 연결 끊김')).toBeNull();
    expect(screen.getByLabelText('운동 종료')).toBeTruthy();
  });

  it('시작 직후 잠깐의 «세션 없음» 에는 재부착을 부르지 않는다', async () => {
    jest.useFakeTimers();
    mockDetectFrames.mockResolvedValue(LOST);
    await startWorkout();
    await run(2000);
    mockDetectFrames.mockResolvedValue(OK(0));
    await run(6000);
    expect(mockReattach).not.toHaveBeenCalled();
  });

  it('쓰던 워커가 없어져 502 만 오면 재부착으로 새 워커 번호를 받아 이어 센다 (#1559)', async () => {
    jest.useFakeTimers();
    await startWorkout();
    await run(1000);
    mockDetectFrames.mockImplementation((_body: unknown, worker: number) =>
      worker === 2 ? Promise.resolve(OK(3)) : Promise.reject({ response: { status: 502 } }));
    mockReattach.mockResolvedValue({ data: { ...REATTACHED.data, aiWorkerIndex: 2 } });
    await run(8000);
    expect(mockReattach).not.toHaveBeenCalled(); // 재시작이면 이 안에 풀린다
    await run(8000);

    expect(mockReattach).toHaveBeenCalledTimes(1);
    expect(mockDetectFrames.mock.calls.at(-1)?.[1]).toBe(2);
    expect(screen.queryByText('운동 세션 연결 끊김')).toBeNull();
    expect(screen.getByLabelText('운동 종료')).toBeTruthy();
  });

  it('재부착을 해도 안 풀리면 몇 번 뒤에 «연결 끊김» 으로 멈춘다', async () => {
    jest.useFakeTimers();
    mockDetectFrames.mockResolvedValue(LOST);
    mockReattach.mockRejectedValue({ response: { status: 503 } });
    await startWorkout();
    await run(25_000);

    expect(mockReattach).toHaveBeenCalledTimes(3);
    expect(mockAlert).not.toHaveBeenCalled(); // 멀리 있는 사용자가 닫아야 하는 알림창은 띄우지 않는다(#1494)
    expect(screen.getByText('운동 세션 연결 끊김')).toBeTruthy();
    expect(screen.getByLabelText('운동 시작')).toBeTruthy();
  });
});
