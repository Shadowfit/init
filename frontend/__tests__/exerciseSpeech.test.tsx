/**
 * 운동 화면 — 음성 안내(TTS, 유스케이스 B-04). 무엇을 말할지는 utils/speech.test.cjs 가 본다. 여기는 «화면에 연결됐는가»:
 *
 * - AI 응답이 rep 인정이면 «N회» 를, 마이페이지의 음성 속도로 말한다
 * - 미인정이면 AI 가 보낸 이유를 말한다
 * - 마이페이지에서 소리 안내를 끄면 말하지 않는다
 * - 운동을 끝내면 하던 말을 멈춘다
 *
 * 카메라·라우터·서버는 가짜로 대체한다. 파일 위치가 app/ 밖인 이유는 exerciseBack.test.tsx 참고.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

const mockDetectPose = jest.fn();
const mockSpeak = jest.fn();
const mockStopSpeaking = jest.fn();
const mockGetTts = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ back: jest.fn(), replace: jest.fn(), push: jest.fn() }),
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

jest.mock('@/utils/alert', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('@/lib/beepPlayer', () => ({ initBeeps: jest.fn(() => Promise.resolve()), playBeep: jest.fn(), releaseBeeps: jest.fn() }));
jest.mock('@/lib/speechPlayer', () => ({
  speak: (...a: unknown[]) => mockSpeak(...a),
  stopSpeaking: () => mockStopSpeaking(),
}));
jest.mock('@/components/exercise/MannequinDemo', () => () => null);
jest.mock('@/lib/motion/recorder', () => ({ motionRecorder: { start: jest.fn(), push: jest.fn(), stop: jest.fn() } }));

// 설정 조회는 로그인 사용자가 있을 때만 한다.
jest.mock('@/stores/authStore', () => ({
  useAuthStore: (sel: (s: { user: { email: string } }) => unknown) => sel({ user: { email: 'tester@example.com' } }),
}));
jest.mock('@/services/preferenceService', () => ({
  preferenceService: { getTts: () => mockGetTts() },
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
import { queryClient } from '@/lib/queryClient';

process.env.EXPO_PUBLIC_AI_PUBLIC_TOKEN = 'test-token';

beforeEach(() => {
  jest.clearAllMocks();
  queryClient.clear();
  mockGetTts.mockResolvedValue({ data: { ttsEnabled: true, ttsSpeed: 1.3 } });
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

/** 응답이 한 번 처리될 때까지 폴링 간격씩 흘려보낸다(최대 3초). */
async function advanceUntilSent() {
  for (let i = 0; i < 10 && mockDetectPose.mock.calls.length === 0; i++) {
    await advance(330);
  }
  await advance(0);
}

describe('운동 중 음성 안내', () => {
  it('rep 인정이면 «N회» 를 마이페이지의 음성 속도로 말한다', async () => {
    jest.useFakeTimers();
    mockDetectPose.mockResolvedValue({
      data: { success: true, rep_count: 3, rep_completed: true, message: '스쿼트 깊이를 확인하고 1회 기록했어요.' },
    });
    await startWorkout();
    await advanceUntilSent();

    expect(mockSpeak).toHaveBeenCalledWith('3회', 1.3);
  });

  it('미인정이면 AI 가 보낸 이유를 말하고, 같은 이유는 4초 안에 되풀이하지 않는다', async () => {
    jest.useFakeTimers();
    const reason = '이번 동작에서 충분히 내려간 장면을 확인하지 못했어요.';
    mockDetectPose.mockResolvedValue({ data: { success: true, rep_count: 0, rep_completed: false, message: reason } });
    await startWorkout();
    await advanceUntilSent();
    await advance(1500); // 같은 응답이 몇 번 더 온다

    const said = mockSpeak.mock.calls.filter(([text]) => text === reason);
    expect(said).toHaveLength(1);
  });

  it('마이페이지에서 소리 안내를 끄면 말하지 않는다', async () => {
    jest.useFakeTimers();
    mockGetTts.mockResolvedValue({ data: { ttsEnabled: false, ttsSpeed: 1.0 } });
    mockDetectPose.mockResolvedValue({ data: { success: true, rep_count: 1, rep_completed: true, message: 'ok' } });
    await startWorkout();
    await advanceUntilSent();

    expect(mockGetTts).toHaveBeenCalled();
    expect(mockSpeak).not.toHaveBeenCalled();
  });

  it('운동을 끝내면 하던 말을 멈춘다', async () => {
    mockDetectPose.mockReturnValue(new Promise(() => {}));
    await startWorkout();
    mockStopSpeaking.mockClear();

    await fireEvent.press(screen.getByLabelText('운동 종료'));
    await waitFor(() => expect(mockStopSpeaking).toHaveBeenCalled());
  });
});
