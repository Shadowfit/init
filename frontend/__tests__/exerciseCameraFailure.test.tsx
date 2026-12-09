/**
 * 운동 화면 — 카메라 프레임을 못 가져올 때 준비 배너가 알린다.
 *
 * 2026-10-20(88603bb2)에 안내 표시를 ReadinessBanner 로 옮기면서, «카메라 영상을 가져오지 못했습니다»
 * 문구(captureMessage)는 값만 바뀌고 화면에 안 나오게 됐다. 녹화 중 프레임을 못 가져오면 AI 에 보낼 것이
 * 없어 횟수 집계가 멈추는데, 배너는 직전 상태(예: «운동 중»)에 머물렀다.
 *
 * 카메라·라우터·서버·네트워크는 가짜로 대체한다 — 틀은 exerciseOffline.test.tsx 와 같다.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

const mockBack = jest.fn();
const mockAlert = jest.fn();
const mockDetectPose = jest.fn();
let mockOffline = false;
const mockTakePicture = jest.fn();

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
    reattachSession: jest.fn(),
    getFeedbackTemplates: jest.fn(() => Promise.resolve({ data: [] })),
  },
}));

import ExerciseScreen from '@/app/(tabs)/exercise';

beforeEach(() => {
  jest.clearAllMocks();
  mockOffline = false;
  mockDetectPose.mockResolvedValue({ data: { success: true, rep_count: 0 } });
  mockTakePicture.mockImplementation(() => Promise.resolve({ base64: 'frame' }));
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

const CAMERA_FAILED = '카메라 영상을 가져오지 못했어요';

describe('운동 중 카메라 프레임 실패', () => {
  it('프레임을 못 가져오면 AI 에 보내지 않고 배너가 알린다', async () => {
    jest.useFakeTimers();
    mockTakePicture.mockImplementation(() => Promise.reject(new Error('camera busy')));
    await startWorkout();
    await advanceUntilCaptured(2);

    expect(mockDetectPose).not.toHaveBeenCalled();
    expect(screen.getByText(CAMERA_FAILED)).toBeTruthy();
  });

  it('잘 되던 중에 실패해도 직전 상태에 머물지 않고 알리고, 다시 들어오면 사라진다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    await advanceUntilCaptured(2);
    expect(mockDetectPose).toHaveBeenCalled();
    expect(screen.queryByText(CAMERA_FAILED)).toBeNull();

    mockTakePicture.mockImplementation(() => Promise.resolve({ base64: undefined }));
    await advanceUntilCaptured(2);
    expect(screen.getByText(CAMERA_FAILED)).toBeTruthy();

    mockTakePicture.mockImplementation(() => Promise.resolve({ base64: 'frame' }));
    await advanceUntilCaptured(2);
    expect(screen.queryByText(CAMERA_FAILED)).toBeNull();
  });
});
