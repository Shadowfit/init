/**
 * 푸시 토큰 등록(lib/push.ts) — 권한·프로젝트가 있을 때만 서버에 등록하고, 실패해도 앱을 막지 않는다.
 * jest-expo 기본 플랫폼은 ios 다.
 */
const mockPost = jest.fn();
jest.mock('@/services/api', () => ({ __esModule: true, default: { post: (...a: unknown[]) => mockPost(...a) } }));

let mockProjectId: string | undefined = 'proj-123';
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() { return { extra: mockProjectId ? { eas: { projectId: mockProjectId } } : {} }; },
    easConfig: null,
  },
}));

const mockGetPerm = jest.fn();
const mockReqPerm = jest.fn();
const mockGetToken = jest.fn();
const mockLastResponse = jest.fn();
const mockAddListener = jest.fn();
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(() => Promise.resolve()),
  AndroidImportance: { DEFAULT: 3 },
  getPermissionsAsync: () => mockGetPerm(),
  requestPermissionsAsync: () => mockReqPerm(),
  getExpoPushTokenAsync: (o: unknown) => mockGetToken(o),
  getLastNotificationResponseAsync: () => mockLastResponse(),
  addNotificationResponseReceivedListener: (cb: unknown) => mockAddListener(cb),
}));

import { listenNotificationTaps, registerPushToken } from '@/lib/push';

const TOKEN = 'ExponentPushToken[abc]';

beforeEach(() => {
  jest.clearAllMocks();
  mockProjectId = 'proj-123';
  mockGetPerm.mockResolvedValue({ status: 'undetermined', canAskAgain: true });
  mockReqPerm.mockResolvedValue({ status: 'granted' });
  mockGetToken.mockResolvedValue({ data: TOKEN });
  mockPost.mockResolvedValue({ data: {} });
  mockLastResponse.mockResolvedValue(null);
  mockAddListener.mockReturnValue({ remove: jest.fn() });
});

test('처음이면 권한을 묻고, 허락하면 프로젝트 ID 로 토큰을 받아 서버에 등록한다', async () => {
  await expect(registerPushToken()).resolves.toBe('registered');
  expect(mockReqPerm).toHaveBeenCalledTimes(1);
  expect(mockGetToken).toHaveBeenCalledWith({ projectId: 'proj-123' });
  expect(mockPost).toHaveBeenCalledWith('/push-tokens', { token: TOKEN, platform: 'IOS' });
});

test('이미 허락했으면 다시 묻지 않고 등록한다(앱을 켤 때마다 — 서버가 멱등)', async () => {
  mockGetPerm.mockResolvedValue({ status: 'granted', canAskAgain: true });
  await expect(registerPushToken()).resolves.toBe('registered');
  expect(mockReqPerm).not.toHaveBeenCalled();
});

test('거부했고 다시 물을 수 없으면 묻지도 등록하지도 않는다', async () => {
  mockGetPerm.mockResolvedValue({ status: 'denied', canAskAgain: false });
  await expect(registerPushToken()).resolves.toBe('denied');
  expect(mockReqPerm).not.toHaveBeenCalled();
  expect(mockPost).not.toHaveBeenCalled();
});

test('EAS 프로젝트가 없으면 권한도 묻지 않는다', async () => {
  mockProjectId = undefined;
  await expect(registerPushToken()).resolves.toBe('no-project');
  expect(mockGetPerm).not.toHaveBeenCalled();
});

test('토큰을 못 받거나 서버가 실패해도 예외를 던지지 않는다', async () => {
  mockGetToken.mockRejectedValue(new Error('simulator'));
  await expect(registerPushToken()).resolves.toBe('failed');
  mockGetToken.mockResolvedValue({ data: TOKEN });
  mockPost.mockRejectedValue(new Error('500'));
  await expect(registerPushToken()).resolves.toBe('failed');
});

test('알림을 누르면 알림함을 연다 — 콜드 스타트와 리스너가 같은 알림을 줘도 한 번만', async () => {
  const response = { notification: { request: { identifier: 'n1' } } };
  mockLastResponse.mockResolvedValue(response);
  const openInbox = jest.fn();
  const stop = listenNotificationTaps(openInbox);
  await Promise.resolve();
  await Promise.resolve();
  const listener = mockAddListener.mock.calls[0][0] as (r: unknown) => void;
  listener(response);
  expect(openInbox).toHaveBeenCalledTimes(1);
  listener({ notification: { request: { identifier: 'n2' } } });
  expect(openInbox).toHaveBeenCalledTimes(2);
  stop();
});
