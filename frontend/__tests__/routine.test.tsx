/**
 * 루틴 — 카드 순서대로 운동하기(utils/routine.ts, stores/routineStore.ts, app/routine.tsx, 운동 화면).
 * 카메라·라우터·서버는 가짜로 대체한다(exerciseSets.test.tsx 와 같은 틀).
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

const mockDetectFrames = jest.fn();
const mockSpeak = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ back: mockBack, replace: mockReplace, push: mockPush }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
jest.mock('expo-camera', () => ({ useCameraPermissions: () => [{ granted: true, canAskAgain: true }, jest.fn()] }));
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
jest.mock('@/lib/beepPlayer', () => ({ initBeeps: jest.fn(() => Promise.resolve()), playBeep: jest.fn(), releaseBeeps: jest.fn() }));
jest.mock('@/lib/speechPlayer', () => ({ speak: (...a: unknown[]) => mockSpeak(...a), stopSpeaking: jest.fn() }));
jest.mock('@/components/exercise/MannequinDemo', () => () => null);
jest.mock('@/lib/motion/recorder', () => ({ motionRecorder: { start: jest.fn(), push: jest.fn(), stop: jest.fn() } }));
jest.mock('@/stores/authStore', () => ({
  useAuthStore: (sel: (s: { user: { email: string } }) => unknown) => sel({ user: { email: 'tester@example.com' } }),
}));
jest.mock('@/services/preferenceService', () => ({
  preferenceService: { getTts: () => Promise.resolve({ data: { ttsEnabled: true, ttsSpeed: 1 } }) },
}));
jest.mock('@/services/recommendationService', () => ({
  recommendationService: { getNextSession: () => Promise.resolve({ data: { restTimeSec: 40 } }) },
}));
jest.mock('@/services/aiService', () => ({
  aiConfigError: null,
  aiService: { detectPoseFrames: (...a: unknown[]) => mockDetectFrames(...a) },
}));
jest.mock('@/services/exercisesService', () => ({
  exercisesService: {
    startSession: jest.fn(),
    endSession: jest.fn(() => Promise.resolve({})),
    getActiveSession: jest.fn(() => Promise.resolve({ status: 204, data: null })),
    reattachSession: jest.fn(),
    getFeedbackTemplates: jest.fn(() => Promise.resolve({ data: [] })),
    getCatalog: jest.fn(() => Promise.resolve({ data: [] })),
  },
}));

import ExerciseScreen from '@/app/(tabs)/exercise';
import RoutineScreen from '@/app/routine';
import { exercisesService } from '@/services/exercisesService';
import { useRoutineStore } from '@/stores/routineStore';
import { isCard, moveCard, newCard, type RoutineCard } from '@/utils/routine';
import { queryClient } from '@/lib/queryClient';
import { emitFrame, framesOk, resetHarness } from '@/testing/poseCameraHarness';

const svc = exercisesService as unknown as Record<'startSession' | 'endSession' | 'getActiveSession', jest.Mock>;

const squat: RoutineCard = { exerciseId: 1, name: '스쿼트', sets: 1, reps: 2, restSec: null, moveRestSec: 20 };
const lunge: RoutineCard = { exerciseId: 2, name: '전방 런지', sets: 1, reps: 2, restSec: null, moveRestSec: null };

let nextSession = 7;
beforeEach(() => {
  jest.clearAllMocks();
  queryClient.clear();
  resetHarness();
  nextSession = 7;
  mockDetectFrames.mockResolvedValue(framesOk({ rep_count: 0 }));
  svc.getActiveSession.mockResolvedValue({ status: 204, data: null });
  svc.startSession.mockImplementation((req: { exerciseId: number; targetSets?: number; targetRepsPerSet?: number }) =>
    Promise.resolve({ data: {
      sessionId: nextSession++, sessionNonce: 'nonce', aiWorkerIndex: 0, exerciseId: req.exerciseId,
      targetSets: req.targetSets, targetRepsPerSet: req.targetRepsPerSet,
    } }));
  useRoutineStore.setState({ cards: [], run: null, loaded: true });
});
afterEach(() => { jest.useRealTimers(); });

async function run(ms: number, step = 67) {
  for (let t = 0; t < ms; t += step) {
    await act(async () => {
      emitFrame();
      jest.advanceTimersByTime(step);
    });
  }
}
async function rep(n: number) {
  mockDetectFrames.mockResolvedValueOnce(framesOk({
    rep_count: n, events: [{ t_ms: n * 1000, type: 'REP_COMPLETED', rep_count: n, message: '좋아요' }],
  })).mockResolvedValue(framesOk({ rep_count: n }));
  await run(1000);
}
const begin = (cards: RoutineCard[]) => {
  useRoutineStore.setState({ cards });
  useRoutineStore.getState().start('tester@example.com');
};

describe('루틴 자료', () => {
  it('카드 순서를 한 칸씩 바꾸고, 끝에서는 그대로다', () => {
    expect(moveCard([1, 2, 3], 1, -1)).toEqual([2, 1, 3]);
    expect(moveCard([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
  });

  it('범위를 벗어난 카드는 읽지 않는다', () => {
    expect(isCard(newCard(1, '스쿼트'))).toBe(true);
    expect(isCard({ ...squat, sets: 0 })).toBe(false);
    expect(isCard({ ...squat, reps: 1.5 })).toBe(false);
    expect(isCard(null)).toBe(false);
  });

  it('다른 세션이 끝난 것으로는 다음 카드로 가지 않는다', () => {
    begin([squat, lunge]);
    useRoutineStore.getState().sessionStarted(7);
    useRoutineStore.getState().sessionFinished(99);
    expect(useRoutineStore.getState().run?.index).toBe(0);
  });

  it('한 것이 없이 그만두면 지우고, 있으면 요약을 남긴다', () => {
    begin([squat, lunge]);
    useRoutineStore.getState().quit();
    expect(useRoutineStore.getState().run).toBeNull();
    begin([squat, lunge]);
    useRoutineStore.getState().sessionStarted(7);
    useRoutineStore.getState().sessionFinished(7);
    useRoutineStore.getState().quit();
    expect(useRoutineStore.getState().run?.phase).toBe('summary');
  });
});

describe('루틴 짜기 화면', () => {
  it('운동을 넣고 순서를 바꿔 시작한다', async () => {
    await render(<RoutineScreen />);
    expect(screen.getByTestId('routine-start').props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    await fireEvent.press(screen.getByText('+ 스쿼트'));
    await fireEvent.press(screen.getByText('+ 전방 런지'));
    await fireEvent.press(screen.getByLabelText('2번 위로'));
    await fireEvent.press(screen.getByLabelText('1번 세트 늘리기'));
    await fireEvent.press(screen.getByLabelText('1번 다음 운동까지 늘리기'));
    await fireEvent.press(screen.getByTestId('routine-start'));
    const started = useRoutineStore.getState().run!;
    expect(started.cards.map((c) => [c.name, c.sets, c.moveRestSec])).toEqual([['전방 런지', 4, 0], ['스쿼트', 3, null]]);
    expect(mockBack).toHaveBeenCalled();
  });
});

describe('운동 화면의 루틴', () => {
  it('카드의 세트·횟수로 시작하고, 다 채우면 10초 뒤 끝내고 휴식을 거쳐 다음 운동을 한 뒤 요약을 보인다', async () => {
    jest.useFakeTimers();
    begin([squat, lunge]);
    await render(<ExerciseScreen />);
    expect(screen.getByTestId('routine-banner')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('운동 시작'));
    await run(500);
    // 첫 종목은 위치 확인을 한 적이 없으면 확인 단계를 거친다 — 건너뛴다.
    const skip = screen.queryByText('건너뛰고 시작');
    if (skip) await fireEvent.press(skip);
    await run(500);
    expect(svc.startSession).toHaveBeenCalledWith({ exerciseId: 1, inputSource: 'DEVICE', targetSets: 1, targetRepsPerSet: 2 });

    await rep(2);
    expect(screen.getByTestId('routine-auto-end')).toBeTruthy();
    await run(11000, 500);

    expect(svc.endSession).toHaveBeenCalledWith(7);
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByTestId('routine-rest')).toBeTruthy();
    expect(mockSpeak.mock.calls.map(([t]) => t)).toContain('다음은 전방 런지. 폰을 몸 옆에 두세요');

    // 새 세션의 횟수는 0 부터다.
    mockDetectFrames.mockResolvedValue(framesOk({ rep_count: 0 }));
    // 쉬는 시간이 끝나면 위치 확인이 저절로 시작된다.
    await run(21000, 500);
    expect(screen.queryByTestId('routine-rest')).toBeNull();
    const skipNext = screen.getByText('건너뛰고 시작');
    await fireEvent.press(skipNext);
    await run(500);
    expect(svc.startSession).toHaveBeenLastCalledWith({ exerciseId: 2, inputSource: 'DEVICE', targetSets: 1, targetRepsPerSet: 2 });

    await rep(2);
    await run(11000, 500);
    expect(screen.getByTestId('routine-summary')).toBeTruthy();
    expect(screen.getByText('루틴 완료')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('전방 런지 2회 리포트 보기'));
    expect(mockPush).toHaveBeenCalledWith('/report/8');
  });

  it('«더 하기» 를 누르면 저절로 끝내지 않는다', async () => {
    jest.useFakeTimers();
    begin([squat]);
    await render(<ExerciseScreen />);
    await fireEvent.press(screen.getByLabelText('운동 시작'));
    await run(500);
    const skip = screen.queryByText('건너뛰고 시작');
    if (skip) await fireEvent.press(skip);
    await run(500);
    await rep(2);
    await fireEvent.press(screen.getByText('더 하기'));
    await run(15000, 500);
    expect(svc.endSession).not.toHaveBeenCalled();
    expect(screen.queryByTestId('routine-auto-end')).toBeNull();
  });

  it('앞 운동이 정리되는 중이면 기다렸다 시작한다', async () => {
    jest.useFakeTimers();
    begin([lunge]);
    svc.startSession.mockRejectedValueOnce({ response: { status: 409, data: { code: 'W005' } } });
    svc.getActiveSession
      .mockResolvedValueOnce({ status: 204, data: null })
      .mockResolvedValue({ status: 200, data: { sessionId: 6, exerciseId: 1, endTime: '2027-01-02T10:00:00' } });
    await render(<ExerciseScreen />);
    await fireEvent.press(screen.getByLabelText('운동 시작'));
    await run(500);
    const skip = screen.queryByText('건너뛰고 시작');
    if (skip) await fireEvent.press(skip);
    await run(500);
    expect(screen.getByText('앞 운동을 정리하고 있어요')).toBeTruthy();
    await run(2500, 500);
    await waitFor(() => expect(screen.getByLabelText('운동 종료')).toBeTruthy());
    expect(svc.startSession).toHaveBeenCalledTimes(2);
  });

  it('다른 계정의 루틴은 보이지 않는다', async () => {
    useRoutineStore.setState({ cards: [squat] });
    useRoutineStore.getState().start('other@example.com');
    await render(<ExerciseScreen />);
    expect(screen.queryByTestId('routine-banner')).toBeNull();
    expect(screen.getByLabelText('루틴 짜기')).toBeTruthy();
  });
});
