/** 운동 화면이 남기는 이벤트(#1452) — docs/decisions/app-usage-events.md §8 의 동작을 화면에서 그대로 해 본다. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

jest.unmock('@/lib/healthNotice');

const mockSend = jest.fn();
const mockAlert = jest.fn();
const mockRequest = jest.fn();
let mockPermission = { granted: true, canAskAgain: true };

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ back: jest.fn(), replace: jest.fn(), push: jest.fn() }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
jest.mock('expo-camera', () => ({ useCameraPermissions: () => [mockPermission, mockRequest] }));
jest.mock('@/modules/pose-camera', () => require('@/testing/poseCameraHarness').poseCameraModule);
jest.mock('@/lib/devicePose/choiceStore', () => require('@/testing/poseCameraHarness').choiceStoreModule);
jest.mock('@/lib/devicePose/model', () => require('@/testing/poseCameraHarness').modelModule);
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()), impactAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Error: 'error', Warning: 'warning' }, ImpactFeedbackStyle: { Light: 'light' },
}));
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@/lib/beepPlayer', () => ({ initBeeps: jest.fn(() => Promise.resolve()), playBeep: jest.fn(), releaseBeeps: jest.fn() }));
jest.mock('@/lib/speechPlayer', () => ({ speak: jest.fn(), stopSpeaking: jest.fn() }));
jest.mock('@/components/exercise/MannequinDemo', () => () => null);
jest.mock('@/services/aiService', () => ({
  aiConfigError: null,
  aiService: { detectPoseFrames: jest.fn(() => Promise.resolve(require('@/testing/poseCameraHarness').framesOk())) },
}));
jest.mock('@/services/preferenceService', () => ({ preferenceService: { getTts: jest.fn(() => Promise.resolve({ data: { ttsEnabled: true, ttsSpeed: 1 } })) } }));
jest.mock('@/services/recommendationService', () => ({ recommendationService: { getNextSession: jest.fn(() => Promise.resolve({ data: {} })) } }));
jest.mock('@/services/exercisesService', () => ({
  exercisesService: {
    startSession: jest.fn(), endSession: jest.fn(() => Promise.resolve({})), getActiveSession: jest.fn(), reattachSession: jest.fn(),
    getFeedbackTemplates: jest.fn(() => Promise.resolve({ data: [] })),
  },
}));
jest.mock('@/services/appEventService', () => ({ appEventService: { send: (b: unknown) => mockSend(b) } }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import ExerciseScreen from '@/app/(tabs)/exercise';
import { APP_EVENTS_KEY, resetAppEventsForTest, setUsageAgreed } from '@/lib/appEvents';
import { needsCameraCheck } from '@/lib/cameraCheckStore';
import { HEALTH_NOTICE_KEY } from '@/lib/healthNotice';
import { exercisesService } from '@/services/exercisesService';
import { resetHarness } from '@/testing/poseCameraHarness';

const svc = exercisesService as unknown as Record<'startSession' | 'getActiveSession' | 'reattachSession' | 'endSession', jest.Mock>;
const needsCheck = needsCameraCheck as unknown as jest.Mock;

/** 지금까지 남은 것 — 보낸 것과 아직 폰에 있는 것을 합친다. */
async function recorded(): Promise<string[]> {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const q = (JSON.parse((await AsyncStorage.getItem(APP_EVENTS_KEY)) ?? '{"queue":[]}') as { queue: unknown[] }).queue;
  return ([...mockSend.mock.calls.flatMap(([b]) => (b as { events: unknown[] }).events), ...q] as { name: string; value?: string }[])
    .map((e) => (e.value ? `${e.name}:${e.value}` : e.name));
}
const pressAlert = (label: string) => (mockAlert.mock.calls.at(-1)![2] as { text: string; onPress?: () => void }[]).find((b) => b.text === label)!.onPress!();

beforeEach(async () => {
  jest.clearAllMocks();
  resetHarness();
  await resetAppEventsForTest();
  await AsyncStorage.clear();
  await AsyncStorage.setItem(HEALTH_NOTICE_KEY, '1');
  mockPermission = { granted: true, canAskAgain: true };
  mockSend.mockResolvedValue({});
  needsCheck.mockResolvedValue(false);
  svc.getActiveSession.mockResolvedValue({ status: 204, data: null });
  svc.startSession.mockResolvedValue({ data: { sessionId: 7, sessionNonce: 'n', aiWorkerIndex: 0, exerciseId: 1 } });
  setUsageAgreed(true);
});
afterEach(async () => { await cleanup(); });

it('카메라 권한을 거절하면 물은 것과 거절한 것이 남는다', async () => {
  mockPermission = { granted: false, canAskAgain: true };
  mockRequest.mockResolvedValue({ granted: false, canAskAgain: true });
  await render(<ExerciseScreen />);
  await fireEvent.press(screen.getByTestId('exercise-permission-button'));
  expect(await recorded()).toEqual(['exercise_opened:1', 'camera_permission_asked', 'camera_permission_result:denied']);
});

it('다시 물을 수 없는 권한이면 누르지 않아도 blocked 로 남는다', async () => {
  mockPermission = { granted: false, canAskAgain: false };
  await render(<ExerciseScreen />);
  expect(await recorded()).toEqual(['exercise_opened:1', 'camera_permission_result:blocked']);
});

it('건강 안내를 취소하면 거기서 끝난다', async () => {
  await AsyncStorage.removeItem(HEALTH_NOTICE_KEY);
  await render(<ExerciseScreen />);
  await fireEvent.press(screen.getByLabelText('운동 시작'));
  await waitFor(() => expect(mockAlert).toHaveBeenCalled());
  await act(async () => { pressAlert('취소'); });
  expect(await recorded()).toEqual(['exercise_opened:1', 'start_pressed:1', 'health_notice_result:cancelled']);
  expect(svc.startSession).not.toHaveBeenCalled();
});

it('위치 확인을 취소하면 cancelled 로 남는다', async () => {
  needsCheck.mockResolvedValue(true);
  await render(<ExerciseScreen />);
  await fireEvent.press(screen.getByLabelText('운동 시작'));
  await waitFor(() => expect(screen.getByLabelText('뒤로가기')).toBeTruthy());
  await waitFor(() => expect(screen.queryByLabelText('운동 시작')).toBeNull());
  await fireEvent.press(screen.getByLabelText('뒤로가기'));
  expect(await recorded()).toEqual(['exercise_opened:1', 'start_pressed:1', 'camera_check_result:cancelled']);
});

it('세션을 시작하면 세션 번호가 남고, 운동이 끝난 뒤에 보낸다', async () => {
  await render(<ExerciseScreen />);
  await fireEvent.press(screen.getByLabelText('운동 시작'));
  await waitFor(() => expect(screen.getByLabelText('운동 종료')).toBeTruthy());
  expect(await recorded()).toEqual(['exercise_opened:1', 'start_pressed:1', 'session_started:7']);
  expect(mockSend).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('운동 종료'));
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(1));
  expect(await recorded()).toEqual(['exercise_opened:1', 'start_pressed:1', 'session_started:7']);
});

it('이벤트 주소가 500 을 주고 저장소가 고장 나도 운동은 시작하고 끝난다', async () => {
  mockSend.mockRejectedValue({ response: { status: 500 } });
  // 저장소 mock 은 이미 jest.fn 이라 mockRestore 로는 원래 동작이 돌아오지 않는다 — 다음 시험의 저장이 사라진다
  const setItem = AsyncStorage.setItem as jest.Mock;
  const original = setItem.getMockImplementation();
  setItem.mockRejectedValue(new Error('disk'));
  await render(<ExerciseScreen />);
  await fireEvent.press(screen.getByLabelText('운동 시작'));
  await waitFor(() => expect(screen.getByLabelText('운동 종료')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('운동 종료'));
  await waitFor(() => expect(svc.endSession).toHaveBeenCalledWith(7));
  await waitFor(() => expect(screen.getByLabelText('운동 시작')).toBeTruthy());
  expect(mockAlert).not.toHaveBeenCalled();
  setItem.mockImplementation(original);
});

it('연결이 끊겨 시작하지 못하면 offline 으로 남는다', async () => {
  svc.startSession.mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK', request: {} }));
  await render(<ExerciseScreen />);
  await fireEvent.press(screen.getByLabelText('운동 시작'));
  await waitFor(() => expect(screen.getByText('운동을 시작하지 못했어요')).toBeTruthy());
  expect(await recorded()).toEqual(['exercise_opened:1', 'start_pressed:1', 'session_start_failed:offline']);
});

it('하던 운동을 이어받으면 새로 연 것으로 세지 않는다', async () => {
  svc.getActiveSession.mockResolvedValue({ status: 200, data: { sessionId: 9, exerciseId: 1, endTime: null } });
  svc.reattachSession.mockResolvedValue({ data: { sessionId: 9, sessionNonce: 'n', aiWorkerIndex: 0, restoredRepCount: 3, analyzerStateReset: false } });
  await render(<ExerciseScreen />);
  await waitFor(() => expect(screen.getByLabelText('운동 종료')).toBeTruthy());
  expect(await recorded()).toEqual([]);
});
