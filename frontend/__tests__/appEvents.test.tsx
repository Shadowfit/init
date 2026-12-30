/** 앱 이벤트 모아 두기와 보내기(#1452) — 동의 전에는 적지 않고, 다시 보내도 같은 번호이고, 운동 중에는 보내지 않는다. */
import AsyncStorage from '@react-native-async-storage/async-storage';

const mockSend = jest.fn();
jest.mock('@/services/appEventService', () => ({ appEventService: { send: (b: unknown) => mockSend(b) } }));

import {
  abandonAttempt, APP_EVENTS_KEY, beginAttempt, clearAppEvents, flushAppEvents, MAX_AGE_MS, resetAppEventsForTest,
  setUsageAgreed, setWorkoutActive, trackEvent,
} from '@/lib/appEvents';

type Batch = { events: { eventId: string; attemptId: string; name: string; value?: string; occurredAt: string }[]; dropped: number };
const stored = async () => {
  await new Promise((r) => setTimeout(r, 0));
  return JSON.parse((await AsyncStorage.getItem(APP_EVENTS_KEY)) ?? 'null') as { queue: Batch['events']; dropped: number } | null;
};
const names = (b: Batch['events']) => b.map((e) => (e.value ? `${e.name}:${e.value}` : e.name));

beforeEach(async () => {
  await resetAppEventsForTest();
  await AsyncStorage.clear();
  mockSend.mockReset().mockResolvedValue({});
});
afterEach(() => jest.restoreAllMocks());

it('동의하지 않았으면 폰에도 적지 않고 보내지도 않는다', async () => {
  beginAttempt(1);
  trackEvent('start_pressed', 1);
  await flushAppEvents();
  expect(await stored()).toBeNull();
  expect(mockSend).not.toHaveBeenCalled();
});

it('한 번 여는 동안 같은 일은 한 번만 남고, 다시 열면 번호가 바뀐다', async () => {
  setUsageAgreed(true);
  beginAttempt(1);
  trackEvent('health_notice_result', 'cancelled');
  trackEvent('health_notice_result', 'cancelled');
  beginAttempt(2);
  const q = (await stored())!.queue;
  expect(names(q)).toEqual(['exercise_opened:1', 'health_notice_result:cancelled', 'exercise_opened:2']);
  expect(q[0].attemptId).toBe(q[1].attemptId);
  expect(q[2].attemptId).not.toBe(q[0].attemptId);
  for (const e of q) expect(e.eventId).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/); // 서버(AppEventService.UUID)와 같은 모양
});

it('답을 못 받으면 두었다가, 앱을 껐다 켜도 같은 번호로 다시 보낸다', async () => {
  setUsageAgreed(true);
  beginAttempt(1);
  mockSend.mockRejectedValueOnce({ response: { status: 500 } });
  await flushAppEvents();
  await resetAppEventsForTest();
  await flushAppEvents();
  const [first, second] = mockSend.mock.calls.map(([b]) => b as Batch);
  expect(second.events).toEqual(first.events);
  expect((await stored())!.queue).toEqual([]);
  await flushAppEvents();
  expect(mockSend).toHaveBeenCalledTimes(2);
});

it('서버가 400 으로 거절한 묶음은 버린다. 그대로 두면 뒤의 것도 영영 못 보낸다', async () => {
  setUsageAgreed(true);
  beginAttempt(1);
  mockSend.mockRejectedValueOnce({ response: { status: 400 } });
  await flushAppEvents();
  expect((await stored())!.queue).toEqual([]);
});

it('운동 중에는 보내지 않고, 끝나면 보낸다', async () => {
  setUsageAgreed(true);
  setWorkoutActive(true);
  beginAttempt(1);
  await flushAppEvents();
  expect(mockSend).not.toHaveBeenCalled();
  setWorkoutActive(false);
  await stored();
  await flushAppEvents();
  expect(mockSend).toHaveBeenCalledTimes(1);
});

it('200개까지만 두고 50개씩 보낸다. 넘치거나 7일이 지난 것은 버린 개수로 알린다', async () => {
  setUsageAgreed(true);
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() - MAX_AGE_MS - 1000);
  beginAttempt(1);
  await stored();
  clock.mockRestore();
  for (let i = 0; i < 203; i++) beginAttempt(1);
  await flushAppEvents();
  const batches = mockSend.mock.calls.map(([b]) => b as Batch);
  expect(batches.map((b) => b.events.length)).toEqual([50, 50, 50, 50]);
  expect(batches.map((b) => b.dropped)).toEqual([4, 0, 0, 0]);
  expect(new Set(batches.flatMap((b) => b.events.map((e) => e.eventId))).size).toBe(200);
});

it('보내는 사이에 생긴 것은 잃지 않는다', async () => {
  setUsageAgreed(true);
  beginAttempt(1);
  mockSend.mockImplementationOnce(async () => { trackEvent('start_pressed', 1); });
  await flushAppEvents();
  expect(mockSend.mock.calls.map(([b]) => names((b as Batch).events))).toEqual([['exercise_opened:1'], ['start_pressed:1']]);
});

it('이어받은 운동은 세지 않고, 동의를 거두거나 로그아웃하면 모두 지운다', async () => {
  setUsageAgreed(true);
  beginAttempt(1);
  abandonAttempt();
  trackEvent('start_pressed', 1);
  expect((await stored())!.queue).toEqual([]);
  beginAttempt(1);
  setUsageAgreed(false);
  expect(await stored()).toBeNull();
  setUsageAgreed(true);
  beginAttempt(1);
  clearAppEvents();
  trackEvent('start_pressed', 1);
  expect(await stored()).toBeNull();
});

it('저장소가 고장 나도 예외가 밖으로 나오지 않는다', async () => {
  jest.spyOn(AsyncStorage, 'getItem').mockRejectedValue(new Error('disk'));
  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValue(new Error('disk'));
  setUsageAgreed(true);
  beginAttempt(1);
  await expect(flushAppEvents()).resolves.toBeUndefined();
});
