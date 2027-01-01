import type { PoseFramesRequest } from '@/types/pose';

/** 좌표 묶음 압축(#1547) — 앱은 헤더를 붙이고, 서버가 못 받으면 압축 없이 다시 보낸다. */
const mockPost = jest.fn();
jest.mock('axios', () => ({
  __esModule: true,
  default: { create: () => ({ post: (...a: unknown[]) => mockPost(...a) }), isAxiosError: () => true },
}));

const body = { session_id: 1 } as unknown as PoseFramesRequest;
const headersSent = () => mockPost.mock.calls.map((c) => c[2].headers);

function load(os: 'android' | 'web') {
  jest.resetModules();
  jest.doMock('react-native', () => ({ Platform: { OS: os } }));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('@/services/aiService') as typeof import('@/services/aiService')).aiService;
}

beforeEach(() => mockPost.mockReset());

test('앱은 압축 헤더와 워커 번호를 함께 보낸다', async () => {
  mockPost.mockResolvedValue({ data: {} });
  await load('android').detectPoseFrames(body, 2);
  expect(headersSent()).toEqual([{ 'X-AI-Worker': '2', 'Content-Encoding': 'gzip' }]);
});

test('웹은 압축하지 않는다', async () => {
  mockPost.mockResolvedValue({ data: {} });
  await load('web').detectPoseFrames(body);
  expect(headersSent()).toEqual([{}]);
});

test('서버가 압축을 못 받으면 그대로 다시 보내고, 다음부터 압축하지 않는다', async () => {
  const service = load('android');
  mockPost.mockRejectedValueOnce({ response: { status: 422 } }).mockResolvedValue({ data: {} });
  await service.detectPoseFrames(body);
  await service.detectPoseFrames(body);
  expect(headersSent()).toEqual([{ 'Content-Encoding': 'gzip' }, {}, {}]);
});

test('망 끊김과 5xx 는 압축 탓이 아니므로 그대로 던진다', async () => {
  const service = load('android');
  mockPost.mockRejectedValueOnce({}).mockRejectedValueOnce({ response: { status: 503 } });
  await expect(service.detectPoseFrames(body)).rejects.toEqual({});
  await expect(service.detectPoseFrames(body)).rejects.toEqual({ response: { status: 503 } });
  expect(headersSent()).toEqual([{ 'Content-Encoding': 'gzip' }, { 'Content-Encoding': 'gzip' }]);
});
