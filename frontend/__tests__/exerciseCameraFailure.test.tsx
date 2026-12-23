/**
 * 운동 화면 — 카메라 프레임을 못 가져올 때 준비 배너가 알린다.
 *
 * 2026-10-20(88603bb2)에 안내 표시를 ReadinessBanner 로 옮기면서, «카메라 영상을 가져오지 못했습니다»
 * 문구(captureMessage)는 값만 바뀌고 화면에 안 나오게 됐다. 녹화 중 프레임을 못 가져오면 AI 에 보낼 것이
 * 없어 횟수 집계가 멈추는데, 배너는 직전 상태(예: «운동 중»)에 머물렀다.
 *
 * 2026-12-20 사진 경로를 걷어낸 뒤로 프레임은 폰이 관절을 찾아 올린다 — «못 가져온다» 는 카메라 뷰의 오류(CAMERA_FAILED·
 * MODEL_LOAD_FAILED)이고, 다음 프레임이 오면 풀린다. 추론 한 번 실패(INFERENCE_FAILED)는 네이티브가 다시 만들어 알리지 않는다.
 *
 * 카메라·라우터·서버·네트워크는 가짜로 대체한다 — 틀은 exerciseOffline.test.tsx 와 같다.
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
import { emitError, emitFrame, framesOk, resetHarness } from '@/testing/poseCameraHarness';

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

/** 프레임을 n 장 흘려 넣는다(≈15fps). 묶음은 5장이나 330ms 마다 나간다. */
async function frames(n: number) {
  for (let i = 0; i < n; i++) {
    await act(async () => {
      emitFrame();
      jest.advanceTimersByTime(67);
    });
  }
}

const CAMERA_FAILED = '카메라 영상을 가져오지 못했어요';

describe('운동 중 카메라 프레임 실패', () => {
  it('카메라가 멈추면 배너가 알린다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    await act(async () => { emitError('CAMERA_FAILED'); });

    expect(screen.getByText(CAMERA_FAILED)).toBeTruthy();
  });

  it('잘 되던 중에 실패해도 직전 상태에 머물지 않고 알리고, 다시 프레임이 오면 사라진다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    await frames(10);
    expect(mockDetectFrames).toHaveBeenCalled();
    expect(screen.queryByText(CAMERA_FAILED)).toBeNull();

    await act(async () => { emitError('CAMERA_FAILED'); });
    expect(screen.getByText(CAMERA_FAILED)).toBeTruthy();

    await frames(1);
    expect(screen.queryByText(CAMERA_FAILED)).toBeNull();
  });

  it('추론 한 번 실패는 알리지 않는다(네이티브가 다시 만든다)', async () => {
    jest.useFakeTimers();
    await startWorkout();
    await frames(5);
    await act(async () => { emitError('INFERENCE_FAILED'); });

    expect(screen.queryByText(CAMERA_FAILED)).toBeNull();
  });
});
