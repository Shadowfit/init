/**
 * 운동 중 화면 꺼짐 방지 — 운동 중에만 켜고, 끝나거나 화면을 떠나면 푼다.
 */
import { renderHook } from '@testing-library/react-native';

const mockActivate = jest.fn(() => Promise.resolve());
const mockDeactivate = jest.fn(() => Promise.resolve());
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: (...a: unknown[]) => mockActivate(...(a as [])),
  deactivateKeepAwake: (...a: unknown[]) => mockDeactivate(...(a as [])),
}));

import { useKeepScreenOn } from '@/components/exercise/screen/useKeepScreenOn';

beforeEach(() => {
  mockActivate.mockClear();
  mockDeactivate.mockClear();
});

test('운동 전에는 켜지 않는다', async () => {
  await renderHook(() => useKeepScreenOn(false));
  expect(mockActivate).not.toHaveBeenCalled();
});

test('운동을 시작하면 켜고, 끝나면 같은 태그로 푼다', async () => {
  const { rerender } = await renderHook(({ on }: { on: boolean }) => useKeepScreenOn(on), { initialProps: { on: false } });
  await rerender({ on: true });
  expect(mockActivate).toHaveBeenCalledTimes(1);
  const tag = (mockActivate.mock.calls[0] as unknown[])[0];
  await rerender({ on: false });
  expect(mockDeactivate).toHaveBeenCalledTimes(1);
  expect((mockDeactivate.mock.calls[0] as unknown[])[0]).toBe(tag);
});

test('운동 중 화면을 떠나면(언마운트) 푼다', async () => {
  const { unmount } = await renderHook(() => useKeepScreenOn(true));
  await unmount();
  expect(mockDeactivate).toHaveBeenCalledTimes(1);
});

test('켜기가 실패해도 예외를 던지지 않는다', async () => {
  mockActivate.mockImplementationOnce(() => Promise.reject(new Error('unsupported')));
  await expect(renderHook(() => useKeepScreenOn(true))).resolves.toBeDefined();
  expect(mockActivate).toHaveBeenCalledTimes(1);
});
