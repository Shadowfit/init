/**
 * 운동 중 모드(2026-12-24) — 운동이 시작되면 안내 하나와 숫자만 크게 남는다.
 *
 * - 운동 전에는 종목 선택·촬영 가이드가 있고, 시작하면 사라졌다가 끝나면 돌아온다
 * - 상단 안내는 하나: 측정이 멈춘 이유 > 자세 교정 > 준비 단계 > 동작 안내
 * - 숫자판: 횟수·싱크로율·미인정, 런지는 좌우 횟수
 *
 * 카메라·라우터·서버는 가짜로 대체한다. 파일 위치가 app/ 밖인 이유는 exerciseBack.test.tsx 참고.
 */
import { pressStop } from '@/testing/pressStop';
import { Alert } from '@/utils/alert';
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

const mockDetectFrames = jest.fn();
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

import { WorkoutPanel, countFontSize, selectWorkoutMessage } from '@/components/exercise/WorkoutHud';
import type { Readiness } from '@/components/exercise/ReadinessBanner';
import type { LungeProgress } from '@/types/pose';
import ExerciseScreen from '@/app/(tabs)/exercise';
import { queryClient } from '@/lib/queryClient';
import { emitFrame, framesOk, resetHarness } from '@/testing/poseCameraHarness';

beforeEach(() => {
  jest.clearAllMocks();
  queryClient.clear();
  resetHarness();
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

/** 응답이 한 번 처리될 때까지 프레임을 흘려보낸다(최대 3초). */
async function runUntilSent() {
  for (let i = 0; i < 45 && mockDetectFrames.mock.calls.length === 0; i++) await run(67);
  await run(67);
}

describe('안내 고르기', () => {
  const r = (tone: Readiness['tone'], title: string, detail?: string): Readiness => ({ tone, title, detail, step: 3 });
  const notice = { message: '조금 더 앉아보세요', success: false };

  it('측정이 멈췄으면 교정보다 멈춘 이유가 먼저다', () => {
    expect(selectWorkoutMessage(r('warn', '사람이 보이지 않아요', '앞에 서세요'), notice, 'KNEE_IN'))
      .toMatchObject({ title: '사람이 보이지 않아요', detail: '앞에 서세요' });
    expect(selectWorkoutMessage(r('error', '인터넷 연결이 끊겼어요'), notice, null).title).toBe('인터넷 연결이 끊겼어요');
  });

  it('교정 문구가 동작 안내보다 먼저고, 없으면 자세 결함 이름을 보인다', () => {
    expect(selectWorkoutMessage(r('active', '운동 중', '천천히 올라오세요'), notice, 'KNEE_IN').title).toBe('조금 더 앉아보세요');
    expect(selectWorkoutMessage(r('active', '운동 중', '천천히 올라오세요'), null, 'KNEE_IN').title).toBe('무릎이 안쪽으로 모임');
  });

  it('움직이는 중에는 동작 안내를 크게 보이고, 안내가 없으면 «운동 중»', () => {
    expect(selectWorkoutMessage(r('active', '운동 중', '천천히 올라오세요'), null, null).title).toBe('천천히 올라오세요');
    expect(selectWorkoutMessage(r('active', '운동 중'), null, null).title).toBe('운동 중');
  });
});

describe('숫자판', () => {
  const base = {
    repCount: 12, rejectedCount: 0, justCounted: false, kind: 'squat' as const, lunge: null,
    syncRate: 0, busy: false, onStop: jest.fn(),
  };

  it('점수가 아직 없으면 0% 가 아니라 «측정 전», 있으면 퍼센트', async () => {
    const view = await render(<WorkoutPanel {...base} />);
    expect(screen.getByLabelText('센 횟수 12회')).toBeTruthy();
    expect(screen.getByText('측정 전')).toBeTruthy();
    expect(screen.queryByText('0%')).toBeNull();
    expect(screen.queryByText(/횟수 제외/)).toBeNull();
    await view.rerender(<WorkoutPanel {...base} syncRate={83} rejectedCount={2} />);
    expect(screen.getByText('83%')).toBeTruthy();
    expect(screen.getByText('횟수 제외 2')).toBeTruthy();
  });

  it.each([[1, 320], [12, 320], [100, 320], [12, 390], [100, 390], [999, 412]])('횟수 %i 이 폭 %i 화면에서 잘리지 않는 크기다', (reps, width) => {
    const size = countFontSize(reps, width);
    expect(size * 0.6 * String(reps).length).toBeLessThanOrEqual(width - 252);
    expect(size).toBeLessThanOrEqual(104);
  });

  it('흔한 폭(390)에서 두 자리까지는 가장 큰 글자를 쓴다', () => {
    expect(countFontSize(12, 390)).toBe(104);
  });

  it('런지는 싱크로율 대신 좌우 횟수를 보인다', async () => {
    const lunge = { left_reps: 5, right_reps: 4, unassigned_reps: 3 } as LungeProgress;
    await render(<WorkoutPanel {...base} kind="lunge" lunge={lunge} />);
    expect(screen.getByText('왼쪽 5')).toBeTruthy();
    expect(screen.getByText('오른쪽 4')).toBeTruthy();
    expect(screen.queryByText('싱크로율')).toBeNull();
    expect(screen.getByText('이전 3회는 좌우 정보 없이 이어 왔어요.')).toBeTruthy();
  });

  it('종료 처리 중에는 다시 눌리지 않는다', async () => {
    const onStop = jest.fn();
    await render(<WorkoutPanel {...base} busy onStop={onStop} />);
    await fireEvent.press(screen.getByLabelText('운동 종료'));
    expect(onStop).not.toHaveBeenCalled();
  });
});

describe('운동 화면', () => {
  it('시작하면 종목 선택·촬영 가이드가 사라지고, 끝나면 돌아온다', async () => {
    mockDetectFrames.mockReturnValue(new Promise(() => {}));
    await render(<ExerciseScreen />);
    expect(screen.getByText('전방 런지')).toBeTruthy();
    expect(screen.getByText('촬영 가이드')).toBeTruthy();
    expect(screen.queryByTestId('workout-panel')).toBeNull();

    await fireEvent.press(screen.getByLabelText('운동 시작'));
    await waitFor(() => expect(screen.getByTestId('workout-panel')).toBeTruthy());
    expect(screen.queryByText('전방 런지')).toBeNull();
    expect(screen.queryByText('촬영 가이드')).toBeNull();
    expect(screen.queryByText('3D 시범')).toBeNull();
    expect(screen.getByLabelText('뒤로가기')).toBeTruthy();

    await pressStop(Alert.alert as jest.Mock);
    await waitFor(() => expect(screen.getByText('촬영 가이드')).toBeTruthy());
    expect(screen.queryByTestId('workout-panel')).toBeNull();
  });

  it('AI 가 센 횟수와 교정 문구가 크게 뜨고, 교정 문구는 4초 뒤 사라진다', async () => {
    jest.useFakeTimers();
    const reason = '조금 더 내려가야 1회로 세요.';
    mockDetectFrames.mockResolvedValueOnce(framesOk({ rep_count: 3, events: [{ t_ms: 100, type: 'COACHING', message: reason }] }))
      .mockResolvedValue(framesOk({ rep_count: 3 }));
    await startWorkout();
    await runUntilSent();

    expect(screen.getByLabelText('센 횟수 3회')).toBeTruthy();
    expect(screen.getByText(reason)).toBeTruthy();
    await run(4200);
    expect(screen.queryByText(reason)).toBeNull();
  });
});
