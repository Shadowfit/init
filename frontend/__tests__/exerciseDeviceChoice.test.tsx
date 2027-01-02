/**
 * 운동 화면 — 폰이 관절 찾기를 못 돌리는 기기 (2026-12-20 사진 경로 제거).
 *
 * 예전에는 lite 모델로도 5fps 를 못 내면 사진 방식(서버가 사진에서 관절을 찾던 경로)으로 내렸다. 그 경로를 걷어내면서
 * lite 바닥을 2fps 로 내렸고(사용자 결정), 그 아래거나 모델을 못 여는 기기는 «이 기기에서는 운동 분석을 지원하지 않아요» 다.
 * 모델 파일을 못 받은 것(네트워크)은 기기 탓이 아니라 미지원으로 굳히지 않고 «다시 시도» 를 띄운다.
 *
 * 기기 선택 결과(choiceStore)와 모델 받기(model)를 바꿔 가며 본다. 네이티브 모듈이 아예 없는 빌드는 exerciseNoPoseModule.test.tsx.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

const mockLoadChoice = jest.fn();
const mockSaveChoice = jest.fn();
const mockEnsure = jest.fn();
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
jest.mock('@/modules/pose-camera', () => require('@/testing/poseCameraHarness').poseCameraModule);
jest.mock('@/lib/devicePose/choiceStore', () => ({
  loadChoice: () => mockLoadChoice(),
  saveChoice: (...a: unknown[]) => mockSaveChoice(...a),
  appVersion: () => 'test',
}));
jest.mock('@/lib/devicePose/model', () => ({
  ...require('@/testing/poseCameraHarness').modelModule,
  ensurePoseModel: (...a: unknown[]) => mockEnsure(...a),
}));
jest.mock('expo-haptics', () => ({ notificationAsync: jest.fn(() => Promise.resolve()), NotificationFeedbackType: { Error: 'error' } }));
jest.mock('@/utils/alert', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('@/lib/beepPlayer', () => ({ initBeeps: jest.fn(() => Promise.resolve()), playBeep: jest.fn(), releaseBeeps: jest.fn() }));
jest.mock('@/components/exercise/MannequinDemo', () => () => null);
jest.mock('@/lib/motion/recorder', () => ({ motionRecorder: { start: jest.fn(), push: jest.fn(), stop: jest.fn() } }));
jest.mock('@/services/aiService', () => ({ aiConfigError: null, aiService: { detectPoseFrames: jest.fn(() => new Promise(() => {})) } }));
jest.mock('@/services/exercisesService', () => ({
  exercisesService: {
    startSession: (...a: unknown[]) => mockStart(...a),
    endSession: jest.fn(() => Promise.resolve({})),
    getActiveSession: jest.fn(() => Promise.resolve({ status: 204, data: null })),
    reattachSession: jest.fn(),
    getFeedbackTemplates: jest.fn(() => Promise.resolve({ data: [] })),
  },
}));

import ExerciseScreen from '@/app/(tabs)/exercise';
import { cameraProps, resetHarness } from '@/testing/poseCameraHarness';

const UNSUPPORTED = '이 기기에서는 운동 분석을 지원하지 않아요';
const stored = (choice: string) => ({ v: 1, choice, fps: 1.5, appVersion: 'test', decidedAt: 0 });

beforeEach(() => {
  jest.clearAllMocks();
  resetHarness();
  mockEnsure.mockResolvedValue('file:///model.task');
  mockStart.mockResolvedValue({ data: { sessionId: 7, sessionNonce: 'nonce', aiWorkerIndex: 0, exerciseId: 1 } });
});

describe('관절 찾기를 못 돌리는 기기', () => {
  it('저장한 선택이 미지원이면 카메라 대신 안내를 띄우고, 운동을 시작할 수 없다', async () => {
    mockLoadChoice.mockResolvedValue(stored('unsupported'));
    await render(<ExerciseScreen />);

    await waitFor(() => expect(screen.getByText(UNSUPPORTED)).toBeTruthy());
    expect(screen.queryByLabelText('운동 시작')).toBeNull();
    expect(screen.queryByTestId('pose-camera')).toBeNull();
  });

  it('모델을 열지 못하면 미지원으로 굳히고 저장한다', async () => {
    mockLoadChoice.mockResolvedValue(stored('full'));
    await render(<ExerciseScreen />);
    await waitFor(() => expect(screen.getByTestId('pose-camera')).toBeTruthy());

    await act(async () => {
      cameraProps().onPoseError?.({ nativeEvent: { code: 'MODEL_LOAD_FAILED', message: 'graph' } });
    });

    await waitFor(() => expect(screen.getByText(UNSUPPORTED)).toBeTruthy());
    expect(mockSaveChoice).toHaveBeenCalledWith('unsupported', null);
  });

  it('사진 방식 시절 저장값(photo)은 버리고 처음부터 잰다', async () => {
    // isStoredChoiceValid 가 photo 를 받지 않아 loadChoice 가 null 을 준다 — 그 결과만 흉내 낸다(판정은 autoSelect.test.tsx).
    mockLoadChoice.mockResolvedValue(null);
    await render(<ExerciseScreen />);

    await waitFor(() => expect(screen.getByTestId('pose-camera')).toBeTruthy());
    expect(screen.queryByText(UNSUPPORTED)).toBeNull();
    expect(mockEnsure).toHaveBeenCalledWith('full');
  });
});

describe('모델 파일을 못 받음(네트워크)', () => {
  it('미지원으로 굳히지 않고 «다시 시도» 를 띄우며, 누르면 다시 받는다', async () => {
    mockLoadChoice.mockResolvedValue(stored('full'));
    mockEnsure.mockRejectedValueOnce(new Error('network'));
    await render(<ExerciseScreen />);

    await waitFor(() => expect(screen.getByText('자세 인식 모델을 받지 못했어요')).toBeTruthy());
    expect(screen.queryByText(UNSUPPORTED)).toBeNull();
    expect(mockSaveChoice).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText('다시 시도'));
    await waitFor(() => expect(screen.queryByText('자세 인식 모델을 받지 못했어요')).toBeNull());
    expect(mockEnsure).toHaveBeenCalledTimes(2);
  });
});

describe('모델을 받는 중', () => {
  it('받는 중이라고 알리고, 다 받기 전에는 시작하지 않는다', async () => {
    mockLoadChoice.mockResolvedValue(stored('full'));
    let finish: (p: string) => void = () => {};
    mockEnsure.mockReturnValue(new Promise((r) => { finish = r; }));
    await render(<ExerciseScreen />);

    await waitFor(() => expect(screen.getByText('자세 인식 모델을 준비하고 있어요')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('운동 시작'));
    expect(mockStart).not.toHaveBeenCalled();

    await act(async () => { finish('file:///model.task'); });
    expect(screen.queryByText('자세 인식 모델을 준비하고 있어요')).toBeNull();
  });
});

describe('시작 응답을 기다리는 사이 속도 측정이 끝남', () => {
  it('고른 모델을 바꾸지 않는다', async () => {
    mockLoadChoice.mockResolvedValue(null); // 처음 쓰는 기기 — full 부터 잰다
    let answer: (v: unknown) => void = () => {};
    mockStart.mockReturnValue(new Promise((r) => { answer = r; }));
    await render(<ExerciseScreen />);
    await waitFor(() => expect(cameraProps().modelPath).toBe('file:///model.task'));
    await act(async () => { cameraProps().onReady?.({ nativeEvent: { delegate: 'CPU' } }); });
    const pressed = fireEvent.press(screen.getByLabelText('운동 시작')); // 응답이 와야 끝난다 — 기다리지 않는다
    await waitFor(() => expect(mockStart).toHaveBeenCalled());
    await act(async () => { // 초당 2장 — full 도 lite 도 모자란 속도로 20초
      for (let t = 1000; t < 21_000; t += 500) {
        cameraProps().onPose?.({ nativeEvent: { tMs: t, aspect: 0.75, poses: [], inferMs: 400 } });
      }
    });
    await act(async () => {
      answer({ data: { sessionId: 7, sessionNonce: 'nonce', aiWorkerIndex: 0, exerciseId: 1 } });
      await pressed;
    });
    expect(mockEnsure.mock.calls.map((c) => c[0])).toEqual(['full']);
    expect(cameraProps().modelPath).toBe('file:///model.task');
    expect(screen.queryByText(UNSUPPORTED)).toBeNull();
  });
});

describe('웹에서 관절 찾기 프로그램(WASM)을 못 받음', () => {
  it('기기 탓으로 굳히지 않고 «다시 시도» 를 띄우며, 누르면 카메라가 모델을 새로 만든다', async () => {
    mockLoadChoice.mockResolvedValue(stored('full'));
    await render(<ExerciseScreen />);
    await waitFor(() => expect(cameraProps().modelPath).toBe('file:///model.task'));
    await act(async () => {
      cameraProps().onPoseError?.({ nativeEvent: { code: 'RUNTIME_DOWNLOAD_FAILED', message: 'network' } });
    });
    await waitFor(() => expect(screen.getByText('자세 인식 모델을 받지 못했어요')).toBeTruthy());
    expect(mockSaveChoice).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('운동 시작'));
    expect(mockStart).not.toHaveBeenCalled(); // 관절을 못 찾는 동안에는 시작하지 않는다

    let finish: (p: string) => void = () => {};
    mockEnsure.mockReturnValueOnce(new Promise((r) => { finish = r; }));
    await fireEvent.press(screen.getByText('다시 시도'));
    expect(cameraProps().modelPath).toBeNull(); // 한 번 비워야 같은 경로여도 뷰가 다시 만든다
    await act(async () => { finish('file:///model.task'); });
    expect(cameraProps().modelPath).toBe('file:///model.task');
  });
});
