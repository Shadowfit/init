/**
 * 운동 화면 — 세트 진행과 세트 사이 휴식(utils/workoutSets.ts, useSetRest.ts).
 * 카메라·라우터·서버는 가짜로 대체한다(exerciseSpeech.test.tsx 와 같은 틀).
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

const mockDetectFrames = jest.fn();
const mockSpeak = jest.fn();
const mockStopSpeaking = jest.fn();
const mockGetTts = jest.fn();
const mockGetNextSession = jest.fn();
const mockPlayBeep = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ back: jest.fn(), replace: jest.fn(), push: jest.fn() }),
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

jest.mock('@/utils/alert', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('@/lib/beepPlayer', () => ({ initBeeps: jest.fn(() => Promise.resolve()), playBeep: (...a: unknown[]) => mockPlayBeep(...a), releaseBeeps: jest.fn() }));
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

jest.mock('@/services/recommendationService', () => ({ recommendationService: { getNextSession: () => mockGetNextSession() } }));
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
import { displayPosition, isAllDone, restSecFrom, setEndSpeech, setLabel, setPlanFrom } from '@/utils/workoutSets';
import { queryClient } from '@/lib/queryClient';
import { emitFrame, framesOk, resetHarness } from '@/testing/poseCameraHarness';

const svc = exercisesService as unknown as Record<'startSession' | 'getActiveSession' | 'reattachSession', jest.Mock>;
const start = (targets: object) =>
  svc.startSession.mockResolvedValue({ data: { sessionId: 7, sessionNonce: 'nonce', aiWorkerIndex: 0, exerciseId: 1, ...targets } });

beforeEach(() => {
  jest.clearAllMocks();
  queryClient.clear();
  resetHarness();
  mockGetNextSession.mockResolvedValue({ data: { restTimeSec: 40 } });
  svc.getActiveSession.mockResolvedValue({ status: 204, data: null });
  start({ targetRepsPerSet: 3, targetSets: 2 });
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

/** ms 동안 카메라가 ≈15fps 로 프레임을 올린다. */
async function run(ms: number) {
  for (let t = 0; t < ms; t += 67) {
    await act(async () => {
      emitFrame();
      jest.advanceTimersByTime(67);
    });
  }
}

/** 서버가 n 번째 회차를 셌다고 답하게 하고, 그 응답이 화면에 반영될 때까지 돌린다. */
async function rep(n: number) {
  mockDetectFrames.mockResolvedValueOnce(framesOk({
    rep_count: n, events: [{ t_ms: n * 1000, type: 'REP_COMPLETED', rep_count: n, message: '좋아요' }],
  })).mockResolvedValue(framesOk({ rep_count: n }));
  await run(1000);
}
/** 쉬는 시간을 보낸다 — 길어서 프레임을 1초에 두 번만 올린다. */
async function rest(ms: number) {
  for (let t = 0; t < ms; t += 500) {
    await act(async () => {
      emitFrame();
      jest.advanceTimersByTime(500);
    });
  }
}
const said = () => mockSpeak.mock.calls.map(([t]) => t);

describe('세트 계산', () => {
  const plan = { repsPerSet: 12, sets: 3 };

  it('서버와 같은 식으로 세트를 나누고, 휴식이 끝나면 다음 세트 0회를 보여 준다', () => {
    expect(displayPosition(plan, 0, false)).toEqual({ setNo: 1, repInSet: 0 });
    expect(displayPosition(plan, 11, false)).toEqual({ setNo: 1, repInSet: 11 });
    expect(displayPosition(plan, 12, true)).toEqual({ setNo: 1, repInSet: 12 });
    expect(displayPosition(plan, 12, false)).toEqual({ setNo: 2, repInSet: 0 });
    expect(displayPosition(plan, 13, false)).toEqual({ setNo: 2, repInSet: 1 });
    expect(displayPosition(plan, 36, false)).toEqual({ setNo: 3, repInSet: 12 });
    expect(displayPosition(plan, 37, false)).toEqual({ setNo: 4, repInSet: 1 });
    expect([setLabel(plan, 2), setLabel(plan, 4), setLabel({ repsPerSet: 12, sets: null }, 2)]).toEqual(['2/3세트', '4세트', '2세트']);
  });

  it('세트를 채운 회차에만 말하고, 목표를 다 채우면 쉬라고 하지 않는다', () => {
    expect(setEndSpeech(plan, 11, 60)).toBeNull();
    expect(setEndSpeech(plan, 12, 60)).toBe('1세트 끝. 60초 쉬세요');
    expect(setEndSpeech(plan, 36, 60)).toBe('목표한 3세트를 모두 끝냈어요');
    expect(setEndSpeech(plan, 48, 60)).toBe('4세트 끝');
    expect(isAllDone({ repsPerSet: 12, sets: null }, 999)).toBe(false);
  });

  it('서버 값이 없거나 이상하면 세트 없이, 휴식은 기본값으로', () => {
    expect(setPlanFrom({})).toBeNull();
    expect(setPlanFrom({ targetRepsPerSet: 0 })).toBeNull();
    expect(setPlanFrom({ targetRepsPerSet: 10, targetSets: null })).toEqual({ repsPerSet: 10, sets: null });
    expect([restSecFrom(undefined), restSecFrom(NaN), restSecFrom(-1), restSecFrom(0), restSecFrom(45)]).toEqual([60, 60, 60, 0, 45]);
  });
});

describe('운동 화면의 세트와 휴식', () => {
  it('고른 세트 수를 시작 요청에 싣고, 고르지 않으면 싣지 않는다', async () => {
    const view = await render(<ExerciseScreen />);
    await fireEvent.press(screen.getByLabelText('3세트'));
    await fireEvent.press(screen.getByLabelText('운동 시작'));
    await waitFor(() => expect(svc.startSession).toHaveBeenCalledWith({ exerciseId: 1, inputSource: 'DEVICE', targetSets: 3 }));
    await view.unmount();

    svc.startSession.mockClear();
    await startWorkout();
    expect(svc.startSession).toHaveBeenCalledWith({ exerciseId: 1, inputSource: 'DEVICE' });
  });

  it('세트를 채우면 추천 시간만큼 쉬고, 끝나면 다음 세트를 알린다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    await rep(2);
    expect(screen.getByLabelText('1/2세트 2회, 목표 3회, 1회 남음')).toBeTruthy();
    expect(screen.queryByTestId('workout-rest')).toBeNull();

    await rep(3);
    expect(said()).toContain('3회. 1세트 끝. 40초 쉬세요');
    expect(screen.getByTestId('workout-rest')).toBeTruthy();
    expect(screen.getByLabelText('1/2세트 3회, 목표 3회, 세트 완료')).toBeTruthy();

    await rest(38000);
    expect(screen.getByTestId('workout-rest')).toBeTruthy();
    await rest(3000);
    expect(screen.queryByTestId('workout-rest')).toBeNull();
    expect(said().filter((t) => t.startsWith('휴식 끝'))).toEqual(['휴식 끝. 2세트를 시작하세요']);
    expect(screen.getByLabelText('2/2세트 0회, 목표 3회, 3회 남음')).toBeTruthy();
  });

  it('목표 세트를 넘겨 더 해도 남은 횟수를 다시 세지 않는다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    await rep(3);
    await rep(6);
    expect(screen.getByLabelText('2/2세트 3회, 목표 3회, 목표 달성')).toBeTruthy();
    await rep(7);
    expect(screen.getByLabelText('3세트 1회, 목표 3회, 목표 달성')).toBeTruthy();
  });

  it('쉬는 중에 운동을 시작하면 휴식이 끝나고 그 회차를 센다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    await rep(3);
    await rep(4);
    expect(screen.queryByTestId('workout-rest')).toBeNull();
    expect(screen.getByLabelText('2/2세트 1회, 목표 3회, 2회 남음')).toBeTruthy();
    expect(said()).toContain('1회');
    expect(said().some((t) => t.startsWith('휴식 끝'))).toBe(false);
  });

  it('+30초는 휴식을 늘리고, 바로 시작은 말없이 끝낸다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    await rep(3);
    await fireEvent.press(screen.getByLabelText('휴식 30초 늘리기'));
    await rest(45000);
    expect(screen.getByTestId('workout-rest')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('휴식 끝내고 바로 시작'));
    expect(screen.queryByTestId('workout-rest')).toBeNull();
    await rest(40000);
    expect(said().some((t) => t.startsWith('휴식 끝'))).toBe(false);
  });

  it('쉬는 동안 화면 밖으로 나가도 경고음을 내지 않는다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    await rep(3);
    mockPlayBeep.mockClear();
    mockDetectFrames.mockResolvedValue(framesOk({ rep_count: 3, accepted: 0, skipped: [{ t_ms: 1, reason: 'NO_POSE' }] }));
    await run(3000);
    expect(screen.getByTestId('workout-rest')).toBeTruthy();
    expect(mockPlayBeep).not.toHaveBeenCalled();
  });

  it('마지막 세트를 채우면 쉬지 않고 끝났다고 알린다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    await rep(3);
    await rep(5);
    await rep(6);
    expect(screen.queryByTestId('workout-rest')).toBeNull();
    expect(said()).toContain('3회. 목표한 2세트를 모두 끝냈어요');
    expect(screen.getByText(/목표한 2세트를 모두 끝냈어요/)).toBeTruthy();
  });

  it('추천을 못 받으면 60초 쉰다', async () => {
    jest.useFakeTimers();
    mockGetNextSession.mockRejectedValue(new Error('down'));
    await startWorkout();
    await rep(3);
    expect(said()).toContain('3회. 1세트 끝. 60초 쉬세요');
  });

  it('세트를 막 채운 운동을 이어하면 휴식 없이 다음 세트부터 보여 준다', async () => {
    svc.getActiveSession.mockResolvedValue({
      status: 200, data: { sessionId: 7, exerciseId: 1, endTime: null, targetRepsPerSet: 3, targetSets: 2 },
    });
    svc.reattachSession.mockResolvedValue({
      data: { sessionId: 7, restoredRepCount: 3, sessionNonce: 'nonce', aiWorkerIndex: 0, analyzerStateReset: false, message: '' },
    });
    await render(<ExerciseScreen />);
    await waitFor(() => expect(screen.getByLabelText('2/2세트 0회, 목표 3회, 3회 남음')).toBeTruthy());
    expect(screen.queryByTestId('workout-rest')).toBeNull();
  });

  it('세트 목표를 안 주는 서버면 예전처럼 총 횟수만 보여 준다', async () => {
    jest.useFakeTimers();
    start({});
    await startWorkout();
    await rep(3);
    expect(screen.getByLabelText('센 횟수 3회')).toBeTruthy();
    expect(screen.queryByTestId('workout-rest')).toBeNull();
    expect(said()).toEqual(['3회']);
  });
});

it('쉬는 중에는 자세 안내를 말하지 않고 경고음도 내지 않는다. 화면에는 보인다(#1499)', async () => {
  jest.useFakeTimers();
  start({ targetRepsPerSet: 1, targetSets: 3 });
  const away = '전신을 찾을 수 없습니다. 원위치에서 다시 준비해주세요.';
  mockDetectFrames
    .mockResolvedValueOnce(framesOk({ rep_count: 0 }))
    .mockResolvedValueOnce(framesOk({ rep_count: 1, events: [{ t_ms: 100, type: 'REP_COMPLETED', rep_count: 1, message: 'x' }] }))
    .mockResolvedValue(framesOk({ rep_count: 1, events: [{ t_ms: 200, type: 'COACHING', message: away }] }));
  await startWorkout();
  await run(3000);

  expect(screen.getByTestId('workout-rest')).toBeTruthy();
  expect(screen.getByText(away)).toBeTruthy();
  expect(mockSpeak.mock.calls.map(([text]) => text)).toEqual([expect.stringContaining('1세트 끝')]);
  expect(mockPlayBeep).not.toHaveBeenCalledWith('warning');
});
