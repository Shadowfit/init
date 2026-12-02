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
const mockDetectPose = jest.fn();
let mockOffline = false;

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
      takePictureAsync: () => Promise.resolve({ base64: 'frame' }),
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
import { exercisesService } from '@/services/exercisesService';

process.env.EXPO_PUBLIC_AI_PUBLIC_TOKEN = 'test-token';

beforeEach(() => {
  jest.clearAllMocks();
  mockOffline = false;
  mockDetectPose.mockResolvedValue({ data: { success: true, rep_count: 0 } });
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

/** 폴링 간격(330ms)을 몇 번 흘려보내고 그 사이의 약속을 비운다. */
async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

/**
 * 프레임 전송이 한 번 일어날 때까지 폴링 간격씩 흘려보낸다(최대 3초). 촬영·전송이 약속 사슬이라
 * «1초 흘리면 이미 보냈다» 를 가정하면 첫 실행(변환이 느린 때)에 흔들린다.
 */
async function advanceUntilSent() {
  for (let i = 0; i < 10 && mockDetectPose.mock.calls.length === 0; i++) {
    await advance(330);
  }
}

describe('운동 중 연결 끊김', () => {
  it('끊긴 동안은 프레임을 보내지 않고, 배너가 연결 끊김을 알린다', async () => {
    jest.useFakeTimers();
    const view = await startWorkout();
    await advanceUntilSent();
    expect(mockDetectPose).toHaveBeenCalled(); // 연결돼 있으면 보낸다

    mockDetectPose.mockClear();
    mockOffline = true;
    await view.rerender(<ExerciseScreen />);
    await advance(2000);

    expect(mockDetectPose).not.toHaveBeenCalled();
    expect(screen.getByText('인터넷 연결이 끊겼어요')).toBeTruthy();
  });

  it('연결이 돌아오면 사용자가 아무것도 안 해도 다시 보낸다', async () => {
    jest.useFakeTimers();
    mockOffline = true;
    const view = await startWorkout();
    await advance(2000);
    expect(mockDetectPose).not.toHaveBeenCalled();

    mockOffline = false;
    await view.rerender(<ExerciseScreen />);
    await advanceUntilSent();

    expect(mockDetectPose).toHaveBeenCalled();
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
  });

  it('30초 넘게 끊기면 묻고, «나가기» 는 세션을 끝내지 않고 화면만 나간다', async () => {
    jest.useFakeTimers();
    const view = await startWorkout();
    mockOffline = true;
    await view.rerender(<ExerciseScreen />);
    await advance(30_000);

    expect(mockAlert).toHaveBeenCalledTimes(1);
    expect(mockAlert.mock.calls[0][0]).toBe('인터넷 연결이 30초째 끊겨 있어요');
    const buttons = mockAlert.mock.calls[0][2] as { text: string; style?: string; onPress?: () => void }[];
    expect(buttons.find((b) => b.text === '계속 기다리기')?.style).toBe('cancel');

    await act(async () => {
      buttons.find((b) => b.text === '나가기')?.onPress?.();
    });
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(exercisesService.endSession).not.toHaveBeenCalled();
  });

  it('운동 전에는 끊겨도 묻지 않는다', async () => {
    jest.useFakeTimers();
    mockOffline = true;
    await render(<ExerciseScreen />);
    await advance(40_000);

    expect(mockAlert).not.toHaveBeenCalled();
  });
});
