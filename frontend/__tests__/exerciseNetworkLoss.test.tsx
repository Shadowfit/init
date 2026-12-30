/**
 * 운동 화면 — 시작·종료 요청이 끊긴 망에 걸렸을 때.
 *
 * 운동 «중» 의 끊김은 exerciseOffline.test.tsx 가 본다. 여기는 세션을 열고 닫는 요청이다: 답만 잃은 시작, 닿지 못한 종료,
 * «연결 끊김» 으로 멈춘 뒤 다시 시작. 카메라·라우터·서버는 가짜다.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockAlert = jest.fn();
const mockDetectFrames = jest.fn();
let mockOffline = false;

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ back: mockBack, replace: (...a: unknown[]) => mockReplace(...a), push: jest.fn() }),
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuthStore } from '@/stores/authStore';
import { exercisesService } from '@/services/exercisesService';
import { queryClient, queryKeys } from '@/lib/queryClient';
import { emitFrame, framesLost, framesOk, resetHarness } from '@/testing/poseCameraHarness';

const svc = exercisesService as unknown as Record<string, jest.Mock>;
/** 요청은 나갔는데 답이 없다(망 끊김·타임아웃) — axios 가 던지는 모양 */
const noAnswer = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK', request: {} });
const inProgress = () => Object.assign(new Error('409'), { response: { status: 409, data: { code: 'W005', message: '이미 진행 중인 운동 세션이 있습니다.' } } });
const ACTIVE = { status: 200, data: { sessionId: 7, exerciseId: 1, endTime: null } };
const REATTACHED = {
  data: { sessionId: 7, sessionNonce: 'nonce', aiWorkerIndex: 0, restoredRepCount: 4, restoredRejectedCount: 0, analyzerStateReset: false, message: '' },
};

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  svc.startSession.mockReset().mockResolvedValue({ data: { sessionId: 7, sessionNonce: 'nonce', aiWorkerIndex: 0, exerciseId: 1 } });
  svc.endSession.mockReset().mockResolvedValue({});
  svc.getActiveSession.mockReset().mockResolvedValue({ status: 204, data: null });
  svc.reattachSession.mockReset().mockResolvedValue(REATTACHED);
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

/** ms 동안 카메라가 ≈15fps 로 프레임을 올린다(끊겨도 카메라는 계속 돈다). */
async function run(ms: number) {
  for (let t = 0; t < ms; t += 67) {
    await act(async () => {
      emitFrame();
      jest.advanceTimersByTime(67);
    });
  }
}

/** 시간만 흘린다(프레임 없음) — 30초 묻기처럼 프레임과 무관한 타이머를 볼 때. */
async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms); // 요청이 여러 단계로 이어져 그 사이 약속도 풀어야 한다
  });
}

/** 운동 중에는 «종료», 아니면 «시작» 버튼이 보인다. */
const started = () => screen.queryByLabelText('운동 종료') != null;
/** 화면 안 안내(#1494) */
const notice = () => screen.queryByTestId('workout-notice');

describe('종료를 눌렀는데 연결이 끊겼을 때', () => {
  it('답이 없으면 오류로 끝내지 않고 다시 보내, 닿으면 리포트로 간다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    svc.endSession.mockRejectedValueOnce(noAnswer()).mockResolvedValue({});
    await fireEvent.press(screen.getByLabelText('운동 종료'));
    await run(5000);

    expect(svc.endSession).toHaveBeenCalledTimes(2);
    expect(mockAlert).not.toHaveBeenCalled();
    expect(notice()).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/report/7');
  });

  it('끊긴 동안은 기다렸다가 연결이 돌아오면 보낸다. 그동안 횟수를 더 세지 않고 안내를 보여 준다', async () => {
    jest.useFakeTimers();
    const view = await startWorkout();
    mockOffline = true;
    await view.rerender(<ExerciseScreen />);
    svc.endSession.mockRejectedValue(noAnswer());
    await fireEvent.press(screen.getByLabelText('운동 종료'));
    await advance(40_000);
    expect(screen.getByText('운동 종료를 기다리고 있어요')).toBeTruthy();
    expect(svc.endSession).toHaveBeenCalledTimes(1); // 끊긴 줄 알면서 계속 보내지 않는다
    expect(mockAlert).not.toHaveBeenCalled(); // «계속 기다릴까요» 도 묻지 않는다 — 이미 끝낸 운동이다

    svc.endSession.mockResolvedValue({});
    mockDetectFrames.mockClear();
    mockOffline = false;
    await view.rerender(<ExerciseScreen />);
    await run(1000);
    expect(mockDetectFrames).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/report/7');
  });

  it('기다리다 앱을 껐다 켜도 운동을 이어 하지 않고 종료를 마저 보낸다', async () => {
    jest.useFakeTimers();
    const view = await startWorkout();
    svc.endSession.mockRejectedValue(noAnswer());
    await fireEvent.press(screen.getByLabelText('운동 종료'));
    await view.unmount();

    svc.getActiveSession.mockResolvedValue(ACTIVE);
    // 실제 서버처럼 — 종료를 받으면 진행 중 세션 조회에 종료 시각이 실린다
    svc.endSession.mockReset().mockImplementation(() => {
      svc.getActiveSession.mockResolvedValue({ status: 200, data: { ...ACTIVE.data, endTime: '2026-12-25T10:00:00' } });
      return Promise.resolve({});
    });
    await render(<ExerciseScreen />);
    await advance(1000);
    expect(svc.reattachSession).not.toHaveBeenCalled();
    expect(svc.endSession).toHaveBeenCalledWith(7);
    expect(mockReplace).toHaveBeenCalledWith('/report/7');
  });

  it('서버가 거절하면(4xx) 다시 보내지 않고 이유를 알린다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    svc.endSession.mockRejectedValue({ response: { status: 404, data: { message: '진행 중인 운동 세션을 찾을 수 없습니다.' } } });
    await fireEvent.press(screen.getByLabelText('운동 종료'));
    await advance(30_000);
    expect(svc.endSession).toHaveBeenCalledTimes(1);
    expect(mockAlert).not.toHaveBeenCalled(); // 닫아야 하는 알림창이 아니라 화면 안에 알린다(#1494)
    expect(screen.getByText('운동 세션 오류')).toBeTruthy();
    expect(screen.getByText('진행 중인 운동 세션을 찾을 수 없습니다.')).toBeTruthy();
  });
});

describe('종료를 기다리는 사이 토큰이 만료됐을 때', () => {
  afterEach(() => useAuthStore.setState({ isAuthenticated: false }));
  it('로그인이 살아 있으면 종료를 버리지 않고 다시 보낸다', async () => {
    jest.useFakeTimers();
    useAuthStore.setState({ isAuthenticated: true });
    await startWorkout();
    svc.endSession.mockRejectedValueOnce({ response: { status: 401 } }).mockRejectedValueOnce({ response: { status: 401 } });
    await fireEvent.press(screen.getByLabelText('운동 종료'));
    await run(6000);
    expect(mockAlert).not.toHaveBeenCalled();
    expect(notice()).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/report/7');
  });
});

describe('시작할 때 연결이 끊겼을 때', () => {
  it('서버는 세션을 만들었는데 답만 잃었으면 그 세션을 이어받고, 실패라고 알리지 않는다', async () => {
    jest.useFakeTimers();
    await render(<ExerciseScreen />);
    svc.startSession.mockRejectedValue(noAnswer());
    svc.getActiveSession.mockResolvedValue(ACTIVE);
    await fireEvent.press(screen.getByLabelText('운동 시작'));
    await advance(100);
    expect(started()).toBe(true);
    expect(mockAlert).not.toHaveBeenCalled();
    expect(notice()).toBeNull();
  });

  it('정말 못 만들었으면 연결 문제라고 알린다', async () => {
    jest.useFakeTimers();
    await render(<ExerciseScreen />);
    svc.startSession.mockRejectedValue(noAnswer());
    await fireEvent.press(screen.getByLabelText('운동 시작'));
    await advance(100);
    expect(started()).toBe(false);
    expect(mockAlert).not.toHaveBeenCalled();
    expect(screen.getByText('운동을 시작하지 못했어요')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('안내 닫기'));
    expect(notice()).toBeNull();
  });

  it('끊긴 채 화면을 열었으면, 연결이 돌아올 때 진행 중이던 운동을 찾아 잇는다', async () => {
    jest.useFakeTimers();
    mockOffline = true;
    svc.getActiveSession.mockRejectedValue(noAnswer());
    const view = await render(<ExerciseScreen />);
    await advance(100);
    svc.getActiveSession.mockResolvedValue(ACTIVE);
    mockOffline = false;
    await view.rerender(<ExerciseScreen />);
    await advance(100);
    expect(started()).toBe(true);
  });
});

describe('«연결 끊김» 으로 멈춘 뒤', () => {
  it('다시 시작을 누르면 막히지 않고 진행 중이던 운동을 잇는다', async () => {
    jest.useFakeTimers();
    mockDetectFrames.mockResolvedValue(framesLost);
    svc.reattachSession.mockRejectedValue({ response: { status: 503 } });
    await startWorkout();
    await run(25_000);
    expect(started()).toBe(false);

    // AI 가 돌아왔다. 서버에는 그 세션이 아직 진행 중이라 새로 만들기는 409 다.
    mockDetectFrames.mockResolvedValue(framesOk({ rep_count: 4 }));
    svc.reattachSession.mockResolvedValue(REATTACHED);
    svc.getActiveSession.mockResolvedValue(ACTIVE);
    svc.startSession.mockRejectedValue(inProgress());
    mockAlert.mockClear();
    await fireEvent.press(screen.getByLabelText('운동 시작'));
    await advance(100);
    expect(started()).toBe(true);
    expect(mockAlert).not.toHaveBeenCalled();
    expect(notice()).toBeNull();
  });

  it('방금 끝낸 운동을 정리하는 중이라 막힌 것이면 그렇게 알린다', async () => {
    jest.useFakeTimers();
    await render(<ExerciseScreen />);
    svc.startSession.mockRejectedValue(inProgress());
    svc.getActiveSession.mockResolvedValue({ status: 200, data: { ...ACTIVE.data, endTime: '2026-12-25T10:00:00' } });
    await fireEvent.press(screen.getByLabelText('운동 시작'));
    await advance(100);
    expect(mockAlert).not.toHaveBeenCalled();
    expect(screen.getByText('방금 끝낸 운동을 정리하고 있어요')).toBeTruthy();
  });
});

describe('이어하는 중에 «운동 시작» 을 눌렀을 때', () => {
  it('늦게 온 «이미 진행 중» 응답이 이어받은 운동을 지우지 않는다', async () => {
    jest.useFakeTimers();
    svc.getActiveSession.mockResolvedValue(ACTIVE);
    svc.reattachSession.mockImplementation(() => new Promise((r) => { setTimeout(() => r(REATTACHED), 500); }));
    svc.startSession.mockImplementation(() => new Promise((_, rej) => { setTimeout(() => rej(inProgress()), 1000); }));
    await render(<ExerciseScreen />);
    // fireEvent 는 처리(시작 요청)가 끝날 때까지 화면을 다시 그리지 않는다 — 타이머에서 눌러 실제처럼 그 사이에도 그려지게 한다.
    const button = screen.getByLabelText('운동 시작');
    setTimeout(() => button.props.onClick({ stopPropagation: () => {} }), 0);
    await advance(700); // 이어받기(0.5초)가 먼저 끝나고
    expect(svc.startSession).toHaveBeenCalled();
    expect(started()).toBe(true);
    await advance(800); // 그 뒤에 409(1초)가 온다
    expect(started()).toBe(true);
    mockDetectFrames.mockClear();
    await run(1000);
    expect(mockDetectFrames).toHaveBeenCalled(); // 세션 번호가 지워졌으면 화면만 «운동 중» 이고 아무것도 안 나간다
    await fireEvent.press(screen.getByLabelText('운동 종료'));
    await advance(100);
    expect(svc.endSession).toHaveBeenCalledWith(7);
  });
});

describe('못 알린 종료가 뒤에서 닿았을 때', () => {
  it('홈이 오늘 목록을 다시 받게 기록 조회를 무효화한다', async () => {
    jest.useFakeTimers();
    await startWorkout();
    svc.endSession.mockRejectedValueOnce(noAnswer()).mockResolvedValue({});
    await fireEvent.press(screen.getByLabelText('운동 종료'));
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    await run(5000);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.reportAll });
    invalidate.mockRestore();
  });
});
