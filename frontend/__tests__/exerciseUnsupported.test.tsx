/**
 * 운동 화면 — 앱이 분석하지 않는 종목의 진행 중 세션 (문서 38 E7).
 *
 * 예전에는 모르는 종목 id 를 스쿼트로 처리해, 다른 종목(플랭크 등) 세션을 이어받으면 스쿼트로 채점될 수 있었다.
 * 그렇다고 그냥 두면 새 운동 시작이 «이미 진행 중» (409)으로 막힌다. 그래서 이어받지 않고 종료할지 묻는다.
 */
import React from 'react';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react-native';

const mockAlert = jest.fn();
const mockGetActive = jest.fn();
const mockReattach = jest.fn();
const mockEnd = jest.fn();
const mockCatalog = jest.fn();
const mockStart = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ back: jest.fn(), replace: jest.fn(), push: jest.fn() }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
jest.mock('expo-camera', () => ({ useCameraPermissions: () => [{ granted: true, canAskAgain: true }, jest.fn()] }));
// 카메라는 가짜 PoseCameraView(testing/poseCameraHarness.tsx) — 네이티브 모듈이 없으면 화면이 «미지원» 안내를 띄운다.
jest.mock('@/modules/pose-camera', () => require('@/testing/poseCameraHarness').poseCameraModule);
jest.mock('@/lib/devicePose/choiceStore', () => require('@/testing/poseCameraHarness').choiceStoreModule);
jest.mock('@/lib/devicePose/model', () => require('@/testing/poseCameraHarness').modelModule);
jest.mock('expo-haptics', () => ({ notificationAsync: jest.fn(() => Promise.resolve()), NotificationFeedbackType: { Error: 'error' } }));
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...args: unknown[]) => mockAlert(...args) } }));
jest.mock('@/lib/beepPlayer', () => ({ initBeeps: jest.fn(() => Promise.resolve()), playBeep: jest.fn(), releaseBeeps: jest.fn() }));
jest.mock('@/components/exercise/MannequinDemo', () => () => null);
jest.mock('@/lib/motion/recorder', () => ({ motionRecorder: { start: jest.fn(), push: jest.fn(), stop: jest.fn() } }));
jest.mock('@/services/aiService', () => ({ aiConfigError: null, aiService: { detectPoseFrames: jest.fn(() => new Promise(() => {})) } }));
jest.mock('@/services/exercisesService', () => ({
  exercisesService: {
    getCatalog: (...a: unknown[]) => mockCatalog(...a),
    startSession: (...a: unknown[]) => mockStart(...a),
    endSession: (...a: unknown[]) => mockEnd(...a),
    getActiveSession: (...a: unknown[]) => mockGetActive(...a),
    reattachSession: (...a: unknown[]) => mockReattach(...a),
    getFeedbackTemplates: jest.fn(() => Promise.resolve({ data: [] })),
  },
}));

import { queryClient } from '@/lib/queryClient';
import ExerciseScreen from '@/app/(tabs)/exercise';

const REATTACH_OK = {
  data: { sessionId: 9, sessionNonce: 'n', aiWorkerIndex: 0, restoredRepCount: 3, restoredRejectedCount: 0, analyzerStateReset: false },
};

const catalog = (pushUpOn: boolean) => [
  { id: 1, code: 'SQUAT', analysisSupported: true },
  { id: 3, code: 'PLANK', analysisSupported: false },
  { id: 12, code: 'PUSH_UP', analysisSupported: pushUpOn },
];

beforeEach(() => {
  queryClient.clear();
  jest.clearAllMocks();
  mockEnd.mockResolvedValue({});
  mockCatalog.mockResolvedValue({ data: catalog(false) });
  mockReattach.mockResolvedValue(REATTACH_OK);
});

describe('미지원 종목의 진행 중 세션', () => {
  it('플랭크(3) 세션은 이어받지 않고, 종료할지 묻는다', async () => {
    mockGetActive.mockResolvedValue({ status: 200, data: { sessionId: 9, exerciseId: 3, endTime: null } });
    await render(<ExerciseScreen />);

    await waitFor(() => expect(mockAlert).toHaveBeenCalled());
    expect(mockAlert.mock.calls[0][0]).toBe('이어할 수 없는 운동이 진행 중이에요');
    expect(mockReattach).not.toHaveBeenCalled();
    expect(screen.getByLabelText('운동 시작')).toBeTruthy(); // 운동 중으로 바뀌지 않는다
  });

  it('«종료하기» 를 고르면 그 세션을 끝낸다, «나중에» 는 아무것도 안 한다', async () => {
    mockGetActive.mockResolvedValue({ status: 200, data: { sessionId: 9, exerciseId: 3, endTime: null } });
    await render(<ExerciseScreen />);
    await waitFor(() => expect(mockAlert).toHaveBeenCalled());

    const buttons = mockAlert.mock.calls[0][2] as { text: string; style?: string; onPress?: () => void }[];
    expect(buttons.find((b) => b.text === '나중에')?.onPress).toBeUndefined();

    await act(async () => {
      buttons.find((b) => b.text === '종료하기')?.onPress?.();
    });
    expect(mockEnd).toHaveBeenCalledWith(9);
  });

  it('스쿼트(1) 세션은 예전처럼 이어받는다', async () => {
    mockGetActive.mockResolvedValue({ status: 200, data: { sessionId: 9, exerciseId: 1, endTime: null } });
    await render(<ExerciseScreen />);

    await waitFor(() => expect(mockReattach).toHaveBeenCalledWith(9));
    await waitFor(() => expect(screen.getByLabelText('운동 종료')).toBeTruthy());
    expect(mockAlert).not.toHaveBeenCalled();
  });
});

describe('푸시업 — 서버에서 켰을 때만', () => {
  beforeEach(() => mockGetActive.mockResolvedValue({ status: 204, data: null }));

  it('꺼져 있으면 고를 수 없다', async () => {
    await render(<ExerciseScreen />);
    await waitFor(() => expect(mockCatalog).toHaveBeenCalled());
    expect(screen.getByText('스쿼트')).toBeTruthy();
    expect(screen.queryByText('푸시업')).toBeNull();
  });

  it('켜져 있으면 목록의 id 로 시작하고, 싱크로율을 보여 주지 않는다', async () => {
    mockCatalog.mockResolvedValue({ data: catalog(true) });
    mockStart.mockResolvedValue({ data: { sessionId: 9, sessionNonce: 'n', aiWorkerIndex: 0, exerciseId: 12 } });
    await render(<ExerciseScreen />);
    await waitFor(() => expect(screen.getByText('푸시업')).toBeTruthy());
    await act(async () => { fireEvent.press(screen.getByText('푸시업')); });
    expect(screen.getByText('푸시업 · 횟수 측정')).toBeTruthy();

    await act(async () => { fireEvent.press(screen.getByTestId('exercise-record-button')); });
    await waitFor(() => expect(screen.getByLabelText('운동 종료')).toBeTruthy());
    expect(mockStart.mock.calls[0][0].exerciseId).toBe(12);
    expect(screen.queryByText('싱크로율')).toBeNull();
  });

  it('진행 중이던 푸시업은 목록에서 찾아 이어받는다 — 그 사이 꺼졌어도', async () => {
    mockGetActive.mockResolvedValue({ status: 200, data: { sessionId: 9, exerciseId: 12, endTime: null } });
    await render(<ExerciseScreen />);
    await waitFor(() => expect(mockReattach).toHaveBeenCalledWith(9));
    expect(mockAlert).not.toHaveBeenCalled();
  });
});
