/**
 * 첫 운동 전 카메라 위치 확인 — 판정 규칙(utils/cameraCheck.ts)과 운동 화면의 흐름.
 * 카메라·라우터·서버는 가짜로 대체한다(exerciseSets.test.tsx 와 같은 틀).
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

jest.unmock('@/lib/cameraCheckStore');

const mockSpeak = jest.fn();
const mockStopSpeaking = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ back: mockBack, replace: mockBack, push: jest.fn() }),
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
jest.mock('@/lib/speechPlayer', () => ({ speak: (...a: unknown[]) => mockSpeak(...a), stopSpeaking: () => mockStopSpeaking() }));
jest.mock('@/components/exercise/MannequinDemo', () => () => null);
jest.mock('@/services/aiService', () => ({
  aiConfigError: null,
  aiService: { detectPoseFrames: jest.fn(() => Promise.resolve(require('@/testing/poseCameraHarness').framesOk())) },
}));
jest.mock('@/services/preferenceService', () => ({ preferenceService: { getTts: jest.fn(() => Promise.resolve({ data: { ttsEnabled: true, ttsSpeed: 1 } })) } }));
jest.mock('@/services/recommendationService', () => ({ recommendationService: { getNextSession: jest.fn(() => Promise.resolve({ data: {} })) } }));
jest.mock('@/services/exercisesService', () => ({
  exercisesService: {
    startSession: jest.fn(() => Promise.resolve({ data: { sessionId: 7, sessionNonce: 'nonce', aiWorkerIndex: 0, exerciseId: 1 } })),
    endSession: jest.fn(() => Promise.resolve({})),
    getActiveSession: jest.fn(() => Promise.resolve({ status: 204, data: null })),
    reattachSession: jest.fn(),
    getFeedbackTemplates: jest.fn(() => Promise.resolve({ data: [] })),
  },
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import ExerciseScreen from '@/app/(tabs)/exercise';
import { ensureHealthNoticeAcknowledged } from '@/lib/healthNotice';
import { exercisesService } from '@/services/exercisesService';
import { cameraProps, resetHarness } from '@/testing/poseCameraHarness';
import { CameraCheckTracker, judgeBody, shoulderYaw, type CameraCheckResult } from '@/utils/cameraCheck';
import type { ExerciseKind } from '@/components/exercise/screen/exerciseType';
import type { DeviceLandmark } from '@/modules/pose-camera';

const svc = exercisesService as unknown as Record<'startSession', jest.Mock>;
const notice = ensureHealthNoticeAcknowledged as unknown as jest.Mock;

/** 전신이 화면 안에 있는 사람. yaw 는 몸이 돌아간 각도(0 = 정면). */
function person(yaw: number, over: Record<number, Partial<{ x: number; y: number; v: number }>> = {}): DeviceLandmark[] {
  const rad = (yaw * Math.PI) / 180;
  return Array.from({ length: 33 }, (_, i): DeviceLandmark => {
    const y = i <= 10 ? 0.15 : i <= 22 ? 0.3 : i <= 24 ? 0.5 : i <= 26 ? 0.7 : 0.88;
    const side = (i % 2 === 1 ? 1 : -1) * 0.1;
    const o = over[i] ?? {};
    return [o.x ?? 0.5 + side * Math.cos(rad), o.y ?? y, side * Math.sin(rad), o.v ?? 0.95];
  });
}

describe('카메라 위치 판정', () => {
  /** ms 동안 같은 자세를 fps 로 넣고 처음 통과한 시각과 마지막 상태를 돌려준다. */
  function feed(pose: DeviceLandmark[] | null, ms: number, { fps = 15, kind = 'squat' as ExerciseKind } = {}) {
    const tracker = new CameraCheckTracker(kind);
    let passAt: number | null = null;
    let last: CameraCheckResult = { status: 'WAITING', pass: false };
    for (let t = 0; t <= ms; t += 1000 / fps) {
      last = tracker.push(t, pose, 0.75);
      if (last.pass && passAt == null) passAt = t;
    }
    return { passAt, status: last.status };
  }

  it('푸시업은 옆모습으로 엎드려야 시작한다', () => {
    // 옆에서 본 엎드린 몸 — 어깨와 골반의 높이가 거의 같다.
    const plank = person(90, Object.fromEntries(Array.from({ length: 33 }, (_, i) =>
      [i, { x: i <= 10 ? 0.2 : i <= 12 ? 0.3 : i <= 22 ? 0.31 : i <= 24 ? 0.55 : 0.8, y: i > 12 && i <= 22 ? 0.65 : i > 22 ? 0.58 : 0.52 }])));
    expect(feed(plank, 6000, { kind: 'push_up' })).toMatchObject({ status: 'OK', passAt: expect.any(Number) });
    expect(feed(person(90), 20000, { kind: 'push_up' })).toEqual({ status: 'NOT_PLANK', passAt: null });
    // 다리가 가려져도 센다. 팔이 안 보이면 못 센다.
    const over = (idx: number[]) => plank.map((p, i): DeviceLandmark => (idx.includes(i) ? [p[0], p[1], p[2], 0.2] : p));
    expect(judgeBody(over([25, 26, 27, 28]), 'push_up')).toBe('OK');
    expect(judgeBody(over([15, 16]), 'push_up')).toBe('UNCLEAR');
  });

  it('안 보이는 이유를 나눈다', () => {
    expect(judgeBody(null, 'squat')).toBe('NO_PERSON');
    expect(judgeBody(person(70), 'squat')).toBe('OK');
    expect(judgeBody(person(70, { 27: { y: 1.05 }, 28: { y: 1.05 } }), 'squat')).toBe('OUT_OF_FRAME');
    expect(judgeBody(person(70, { 0: { y: -0.02 } }), 'squat')).toBe('OUT_OF_FRAME');
    expect(judgeBody(person(70, { 25: { v: 0.3 }, 26: { v: 0.3 } }), 'squat')).toBe('UNCLEAR');
  });

  it('스쿼트는 한쪽 다리면 되고 런지는 두 다리가 다 보여야 한다', () => {
    const farLegHidden = person(90, { 26: { v: 0.2 }, 28: { v: 0.2 } });
    expect(judgeBody(farLegHidden, 'squat')).toBe('OK');
    expect(judgeBody(farLegHidden, 'lunge')).toBe('UNCLEAR');
  });

  it('자리를 잡고 2초쯤 있으면 통과한다. 느린 기기(초당 2장)도 같다', () => {
    for (const fps of [15, 2]) {
      const { passAt } = feed(person(70), 5000, { fps });
      expect(passAt).toBeGreaterThanOrEqual(2000);
      expect(passAt).toBeLessThanOrEqual(3100);
    }
    expect(feed(null, 20000)).toEqual({ passAt: null, status: 'NO_PERSON' });
  });

  it('확실한 정면이면 돌아서라고 하고, 12초가 지나면 막지 않는다', () => {
    expect(feed(person(10), 5000)).toEqual({ passAt: null, status: 'FRONT' });
    expect(feed(person(10), 14000).passAt).toBeGreaterThan(12000);
  });

  it('지나가며 잠깐 보인 것은 통과시키지 않고, 한 프레임 튐은 무시한다', () => {
    const tracker = new CameraCheckTracker('squat');
    let passed = false;
    for (let i = 0; i < 90; i++) passed ||= tracker.push(i * 67, i % 30 < 15 ? person(70) : null, 0.75).pass;
    expect(passed).toBe(false);
    const blink = new CameraCheckTracker('squat');
    for (let i = 0; i < 60; i++) passed ||= blink.push(i * 67, i % 15 === 7 ? null : person(70), 0.75).pass;
    expect(passed).toBe(true);
  });

  // 횟수 정확도 영상의 좌표 — 안내대로 찍은 영상을 정면으로 잘못 보면 안 된다.
  it('안내대로 찍은 실제 영상은 하나도 정면으로 보지 않는다', () => {
    // 앱에는 노드 타입이 없어 require 로 가져온다.
    const fs = require('fs');
    const path = require('path');
    const zlib = require('zlib');
    const dir = path.resolve('../ai-server/tests/fixtures/rep_accuracy');
    const front: string[] = [];
    for (const file of fs.readdirSync(dir).filter((f: string) => f.endsWith('.json.gz'))) {
      const clip = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, file))).toString('utf8'));
      const tracker = new CameraCheckTracker('squat');
      for (const f of clip.frames) {
        if (tracker.push(f.t * 1000, f.lm, clip.aspect).status === 'FRONT') { front.push(file.split('.')[0]); break; }
      }
    }
    expect(front).toEqual(['stock_01', 'stock_15', 'stock_16']); // 뒤, 뒤, 정면
    expect(shoulderYaw(person(30), 0.75)).toBeCloseTo(30);
  });
});

describe('운동 화면의 위치 확인 단계', () => {
  let clock = 0;
  async function frames(pose: DeviceLandmark[] | null, ms: number) {
    for (let t = 0; t < ms; t += 250) {
      clock += 250;
      await act(async () => {
        cameraProps().onPose?.({ nativeEvent: { tMs: clock, aspect: 0.75, poses: pose ? [pose] : [], inferMs: 20 } });
        jest.advanceTimersByTime(250);
      });
    }
  }
  const said = () => mockSpeak.mock.calls.map(([t]) => t);
  async function pressStart() {
    await render(<ExerciseScreen />);
    await fireEvent.press(screen.getByLabelText('운동 시작'));
  }

  beforeEach(async () => {
    jest.clearAllMocks();
    notice.mockResolvedValue(true);
    resetHarness();
    await AsyncStorage.clear();
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  it('첫 운동은 위치부터 확인하고, 자리를 잡으면 스스로 시작한다. 다음부터는 바로 시작한다', async () => {
    await pressStart();
    await waitFor(() => expect(screen.getByTestId('camera-check')).toBeTruthy());
    expect(svc.startSession).not.toHaveBeenCalled();

    await frames(person(70, { 27: { y: 1.1 }, 28: { y: 1.1 } }), 3000);
    expect(screen.getByText('전신이 다 안 보여요')).toBeTruthy();
    expect(said()).toEqual(['전신이 다 안 보여요. 조금 더 뒤로 물러나 주세요']);

    await frames(person(70), 3500);
    await waitFor(() => expect(screen.getByLabelText('운동 종료')).toBeTruthy());
    expect(said()).toContain('좋아요. 운동을 시작할게요');
    expect(svc.startSession).toHaveBeenCalledTimes(1);
    await screen.unmount();

    await pressStart();
    await waitFor(() => expect(screen.getByLabelText('운동 종료')).toBeTruthy());
    expect(screen.queryByTestId('camera-check')).toBeNull();
  });

  it('건너뛰면 바로 시작하고, 다음 운동에 다시 보여 준다', async () => {
    await pressStart();
    await waitFor(() => expect(screen.getByTestId('camera-check')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('camera-check-skip'));
    await waitFor(() => expect(screen.getByLabelText('운동 종료')).toBeTruthy());
    await screen.unmount();
    await pressStart();
    await waitFor(() => expect(screen.getByTestId('camera-check')).toBeTruthy());
  });

  it('뒤로 가기는 확인만 끝내고 운동을 시작하지 않는다', async () => {
    await pressStart();
    await waitFor(() => expect(screen.getByTestId('camera-check')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('뒤로가기'));
    expect(screen.queryByTestId('camera-check')).toBeNull();
    await frames(person(70), 4000);
    expect(svc.startSession).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('면책 안내를 취소하면 확인 단계로 넘어가지 않는다', async () => {
    notice.mockResolvedValue(false);
    await pressStart();
    await waitFor(() => expect(notice).toHaveBeenCalled());
    expect(screen.queryByTestId('camera-check')).toBeNull();
  });

  it('확인한 뒤에도 «위치 확인» 으로 다시 볼 수 있다', async () => {
    await AsyncStorage.setItem('shadowfit.cameraCheck.v1.1', '1');
    await render(<ExerciseScreen />);
    await fireEvent.press(screen.getByLabelText('카메라 위치 확인하고 시작'));
    await waitFor(() => expect(screen.getByTestId('camera-check')).toBeTruthy());
  });
});
