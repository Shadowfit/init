/**
 * 운동 화면 — 음성 안내(TTS, 유스케이스 B-04). 무엇을 말할지는 utils/speech.test.cjs 가 본다. 여기는 «화면에 연결됐는가»:
 *
 * - AI 응답이 rep 인정이면 «N회» 를, 마이페이지의 음성 속도로 말한다
 * - 미인정이면 AI 가 보낸 이유를 말한다
 * - 마이페이지에서 소리 안내를 끄면 말하지 않는다
 * - 운동을 끝내면 하던 말을 멈춘다
 * - 인터넷이 끊기거나 카메라가 멈추거나 서버가 답하지 않으면 말로 알린다
 *
 * 응답은 좌표 경로(/pose/frames)의 사건(events)이다 — cueForEvent 가 사진 경로 시절 응답 모양으로 바꿔 같은 규칙을 쓴다.
 *
 * 카메라·라우터·서버는 가짜로 대체한다. 파일 위치가 app/ 밖인 이유는 exerciseBack.test.tsx 참고.
 */
import { pressStop } from '@/testing/pressStop';
import { Alert } from '@/utils/alert';
import React from 'react';
import { cleanup, render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

const mockDetectFrames = jest.fn();
const mockSpeak = jest.fn();
const mockStopSpeaking = jest.fn();
const mockGetTts = jest.fn();
let mockOffline = false;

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

jest.mock('@/utils/network', () => ({ useIsOffline: () => mockOffline, useReloadOnReconnect: jest.fn() }));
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
import { queryClient } from '@/lib/queryClient';
import { emitError, emitFrame, framesOk, resetHarness } from '@/testing/poseCameraHarness';

beforeEach(() => {
  jest.clearAllMocks();
  queryClient.clear();
  resetHarness();
  mockOffline = false;
  mockGetTts.mockResolvedValue({ data: { ttsEnabled: true, ttsSpeed: 1.3 } });
});

afterEach(() => {
  jest.useRealTimers();
});

// 캐시 정리 타이머(gcTime)가 남으면 jest 가 끝나지 않는다.
afterAll(async () => { await cleanup(); queryClient.clear(); });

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

/** 응답이 한 번 처리될 때까지 프레임을 흘려보낸다(최대 3초). */
async function runUntilSent() {
  for (let i = 0; i < 45 && mockDetectFrames.mock.calls.length === 0; i++) await run(67);
  await run(67);
}

describe('운동 중 음성 안내', () => {
  it('rep 인정이면 «N회» 를 마이페이지의 음성 속도로 말한다', async () => {
    jest.useFakeTimers();
    mockDetectFrames.mockResolvedValueOnce(framesOk({
      rep_count: 3,
      events: [{ t_ms: 100, type: 'REP_COMPLETED', rep_count: 3, message: '스쿼트 깊이를 확인하고 1회 기록했어요.' }],
    })).mockResolvedValue(framesOk({ rep_count: 3 }));
    await startWorkout();
    await runUntilSent();

    expect(mockSpeak).toHaveBeenCalledWith('3회', 1.3);
  });

  it('얕은 회차가 이어지면 «조금 더 앉아보세요» 는 첫 회에만, 깊게 앉았다 다시 얕아지면 또 말한다(#256)', async () => {
    jest.useFakeTimers();
    const rep = (n: number, deeper: boolean) => (
      { t_ms: n * 100, type: 'REP_COMPLETED' as const, rep_count: n, message: 'x', go_deeper: deeper });
    mockDetectFrames.mockResolvedValueOnce(framesOk({
      rep_count: 4, events: [rep(1, true), rep(2, true), rep(3, false), rep(4, true)],
    })).mockResolvedValue(framesOk({ rep_count: 4 }));
    await startWorkout();
    await runUntilSent();

    expect(mockSpeak.mock.calls.map(([text]) => text))
      .toEqual(['1회. 조금 더 앉아보세요', '2회', '3회', '4회. 조금 더 앉아보세요']);
  });

  it('허리 숙임은 페르소나 문장으로 말하고, 이어지면 첫 회에만, 폈다가 다시 숙이면 또 말한다', async () => {
    jest.useFakeTimers();
    const text = '허리를 곧게 펴주세요';
    (exercisesService.getFeedbackTemplates as jest.Mock)
      .mockResolvedValueOnce({ data: [{ feedbackType: 'BACK_BENT', message: text, priority: 5 }] });
    const rep = (n: number, bent: boolean) => (
      { t_ms: n * 100, type: 'REP_COMPLETED' as const, rep_count: n, message: 'x', feedback_type: bent ? 'BACK_BENT' as const : null });
    mockDetectFrames.mockResolvedValueOnce(framesOk({
      rep_count: 4, events: [rep(1, true), rep(2, true), rep(3, false), rep(4, true)],
    })).mockResolvedValue(framesOk({ rep_count: 4 }));
    await startWorkout();
    await runUntilSent();

    expect(mockSpeak.mock.calls.map(([t]) => t)).toEqual([`1회. ${text}`, '2회', '3회', `4회. ${text}`]);
    expect(screen.getByText('x · 등 굽음')).toBeTruthy();
  });

  it('미인정이면 AI 가 보낸 이유를 말하고, 같은 이유는 4초 안에 되풀이하지 않는다', async () => {
    jest.useFakeTimers();
    const reason = '이번 동작에서 충분히 내려간 장면을 확인하지 못했어요.';
    mockDetectFrames.mockResolvedValue(framesOk({ events: [{ t_ms: 100, type: 'COACHING', message: reason }] }));
    await startWorkout();
    await runUntilSent();
    await run(1500); // 같은 응답이 몇 번 더 온다

    const said = mockSpeak.mock.calls.filter(([text]) => text === reason);
    expect(said).toHaveLength(1);
  });

  it('세지 않은 이유는 횟수보다 덜 급하게 말한다(#1499)', async () => {
    jest.useFakeTimers();
    mockDetectFrames.mockResolvedValueOnce(framesOk({
      rep_count: 1,
      events: [{ t_ms: 100, type: 'REP_COMPLETED', rep_count: 1, message: 'x' }, { t_ms: 200, type: 'COACHING', message: '이유' }],
    })).mockResolvedValue(framesOk({ rep_count: 1 }));
    await startWorkout();
    await runUntilSent();

    expect(mockSpeak.mock.calls).toEqual([['1회', 1.3], ['이유', 1.3, 'guide']]);
  });

  it('마이페이지에서 소리 안내를 끄면 말하지 않는다', async () => {
    jest.useFakeTimers();
    mockGetTts.mockResolvedValue({ data: { ttsEnabled: false, ttsSpeed: 1.0 } });
    mockDetectFrames.mockResolvedValue(framesOk({ rep_count: 1, events: [{ t_ms: 100, type: 'REP_COMPLETED', rep_count: 1, message: 'ok' }] }));
    await startWorkout();
    await runUntilSent();

    expect(mockGetTts).toHaveBeenCalled();
    expect(mockSpeak).not.toHaveBeenCalled();
  });

  it('운동을 끝내면 하던 말을 멈춘다', async () => {
    mockDetectFrames.mockReturnValue(new Promise(() => {}));
    await startWorkout();
    mockStopSpeaking.mockClear();

    await pressStop(Alert.alert as jest.Mock);
    await waitFor(() => expect(mockStopSpeaking).toHaveBeenCalled());
  });
});

describe('횟수를 세지 못하게 됐을 때(#1499)', () => {
  const OFFLINE = '인터넷 연결이 끊겼어요. 횟수 세기를 잠시 멈췄어요';
  const CAMERA = '카메라 영상을 가져오지 못했어요. 휴대폰을 확인해주세요';
  const said = (text: string) => mockSpeak.mock.calls.filter(([t]) => t === text);
  const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

  beforeEach(() => {
    jest.useFakeTimers();
    mockDetectFrames.mockResolvedValue(framesOk());
  });

  async function setOffline(view: Awaited<ReturnType<typeof startWorkout>>, value: boolean) {
    mockOffline = value;
    await view.rerender(<ExerciseScreen />);
  }

  it('인터넷이 끊기면 멈춤 단계로 한 번만 말하고, 다시 끊기면 또 말한다', async () => {
    const view = await startWorkout();
    await setOffline(view, true);
    await wait(20_000);
    expect(said(OFFLINE)).toEqual([[OFFLINE, 1.3, 'stop']]);

    await setOffline(view, false);
    await wait(1000);
    await setOffline(view, true);
    await wait(3000);
    expect(said(OFFLINE)).toHaveLength(2);
  });

  it('2초 안에 다시 붙으면 말하지 않는다', async () => {
    const view = await startWorkout();
    await setOffline(view, true);
    await wait(1500);
    await setOffline(view, false);
    await wait(5000);
    expect(said(OFFLINE)).toHaveLength(0);
  });

  it('카메라가 멈추면 말한다. 영상이 바로 돌아오면 말하지 않는다', async () => {
    await startWorkout();
    await act(async () => { emitError('CAMERA_FAILED'); });
    await wait(500);
    await run(3000);
    expect(said(CAMERA)).toHaveLength(0);

    await act(async () => { emitError('CAMERA_FAILED'); });
    await wait(3000);
    expect(said(CAMERA)).toEqual([[CAMERA, 1.3, 'stop']]);
  });

  it('서버가 계속 답하지 않으면 한 번 말한다. 한 번만 실패하고 이어지면 말하지 않는다', async () => {
    const SERVER = '연결이 불안정해요. 횟수 세기를 잠시 멈췄어요';
    mockDetectFrames.mockRejectedValueOnce(new Error('timeout')).mockResolvedValue(framesOk());
    await startWorkout();
    await run(5000);
    expect(mockDetectFrames.mock.calls.length).toBeGreaterThan(1);
    expect(said(SERVER)).toHaveLength(0);

    mockDetectFrames.mockRejectedValue(new Error('timeout'));
    await run(15_000);
    expect(said(SERVER)).toEqual([[SERVER, 1.3, 'stop']]);
  });

  it('운동 전이거나 소리 안내를 껐으면 말하지 않는다', async () => {
    mockGetTts.mockResolvedValue({ data: { ttsEnabled: false, ttsSpeed: 1.0 } });
    mockOffline = true;
    const view = await render(<ExerciseScreen />);
    await wait(5000);
    await setOffline(view, false);
    await fireEvent.press(screen.getByLabelText('운동 시작'));
    await waitFor(() => expect(screen.getByLabelText('운동 종료')).toBeTruthy());
    await setOffline(view, true);
    await wait(5000);
    expect(mockSpeak).not.toHaveBeenCalled();
  });
});
