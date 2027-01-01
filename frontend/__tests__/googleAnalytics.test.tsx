/** 이용 기록을 Google Analytics 에도 보내기 — 꺼져 있으면 아무것도 안 하고, 켜도 동의한 회원의 서버가 받은 기록만 보낸다. */
import AsyncStorage from '@react-native-async-storage/async-storage';

const mockSend = jest.fn();
const mockLog = jest.fn();
const mockCollect = jest.fn();
const mockReset = jest.fn();
const mockLoaded = jest.fn();
const mockFeatures = { GA4_ENABLED: true };
jest.mock('@/constants/features', () => ({ get GA4_ENABLED() { return mockFeatures.GA4_ENABLED; } }));
jest.mock('@/services/appEventService', () => ({ appEventService: { send: (b: unknown) => mockSend(b) } }));
jest.mock('@react-native-firebase/analytics', () => {
  mockLoaded();
  return {
    getAnalytics: () => 'ga',
    logEvent: async (_: unknown, name: string, params: object) => mockLog(name, params),
    setAnalyticsCollectionEnabled: async (_: unknown, on: boolean) => mockCollect(on),
    resetAnalyticsData: async () => mockReset(),
  };
});

import { beginAttempt, clearAppEvents, flushAppEvents, resetAppEventsForTest, setUsageAgreed, trackEvent } from '@/lib/appEvents';
import { googleAnalyticsIdle } from '@/lib/googleAnalytics';

const settle = async () => {
  await flushAppEvents();
  await googleAnalyticsIdle();
};

beforeEach(async () => {
  await resetAppEventsForTest();
  await AsyncStorage.clear();
  jest.clearAllMocks();
  mockSend.mockReset().mockResolvedValue({});
  mockLog.mockReset();
  mockFeatures.GA4_ENABLED = true;
  process.env.EXPO_PUBLIC_GA4 = '1';
});
afterAll(() => { delete process.env.EXPO_PUBLIC_GA4; });

// 맨 앞이어야 한다 — 다른 시험이 모듈을 불러온 뒤에는 «안 불러온다» 를 볼 수 없다.
it('꺼져 있으면 Firebase 를 불러오지도 않고, 서버로는 그대로 보낸다', async () => {
  mockFeatures.GA4_ENABLED = false;
  setUsageAgreed(true);
  beginAttempt(1);
  await settle();
  setUsageAgreed(false);
  await settle();
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockLoaded).not.toHaveBeenCalled();
});

it('서버가 받은 기록을 이름과 고른 값만 보내고, 세션 번호와 무작위 번호는 뺀다', async () => {
  setUsageAgreed(true);
  beginAttempt(1);
  trackEvent('camera_check_result', 'cancelled', 'FRONT');
  trackEvent('session_started', 777);
  await settle();
  expect(mockCollect).toHaveBeenCalledWith(true);
  expect(mockLog.mock.calls).toEqual([
    ['exercise_opened', { choice: '1' }],
    ['camera_check_result', { choice: 'cancelled', detail: 'FRONT' }],
    ['session_started', {}],
  ]);
});

it('동의하지 않았으면 보내지 않는다', async () => {
  setUsageAgreed(false);
  beginAttempt(1);
  await settle();
  expect(mockLog).not.toHaveBeenCalled();
  expect(mockCollect).not.toHaveBeenCalledWith(true);
});

it('서버가 못 받으면 두었다가 받은 뒤 한 번만, 거절하면 보내지 않는다', async () => {
  setUsageAgreed(true);
  beginAttempt(1);
  mockSend.mockRejectedValueOnce({ response: { status: 500 } });
  await settle();
  expect(mockLog).not.toHaveBeenCalled();
  await settle();
  await settle();
  expect(mockLog).toHaveBeenCalledTimes(1);

  beginAttempt(2);
  mockSend.mockRejectedValueOnce({ response: { status: 400 } });
  await settle();
  expect(mockLog).toHaveBeenCalledTimes(1);
});

it.each([
  ['동의를 거두면', () => setUsageAgreed(false)],
  ['로그아웃하면', () => clearAppEvents()],
])('%s 보내는 중이던 것도 버리고, 수집을 끄고 기기에 남은 것을 지운다', async (_name, stop) => {
  setUsageAgreed(true);
  beginAttempt(1);
  let answer = (_: object) => {};
  mockSend.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  const flushing = flushAppEvents();
  for (let i = 0; i < 100 && mockSend.mock.calls.length === 0; i++) await new Promise((r) => setTimeout(r, 0));
  expect(mockSend).toHaveBeenCalledTimes(1);
  stop();
  answer({});
  await flushing;
  await googleAnalyticsIdle();
  expect(mockLog).not.toHaveBeenCalled();
  expect(mockCollect).toHaveBeenLastCalledWith(false);
  expect(mockReset).toHaveBeenCalledTimes(1);
});

it('Google 쪽이 실패해도 앱과 서버 기록은 그대로다', async () => {
  mockLog.mockImplementation(() => { throw new Error('no firebase app'); });
  setUsageAgreed(true);
  beginAttempt(1);
  await expect(settle()).resolves.toBeUndefined();
  expect(mockSend).toHaveBeenCalledTimes(1);
});
