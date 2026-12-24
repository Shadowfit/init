/**
 * useFocusQuery — 화면이 포커스될 때 새로 받되 가진 값은 지우지 않는 조회(lib/useFocusQuery.ts).
 */
import React from 'react';
import { Text } from 'react-native';
import { cleanup, act, render, screen, waitFor } from '@testing-library/react-native';

let mockFocus: Set<() => void> = new Set();
jest.mock('expo-router', () => ({
  useFocusEffect: (cb: () => void) => require('react').useEffect(() => {
    mockFocus.add(cb);
    cb();
    return () => { mockFocus.delete(cb); };
  }, [cb]),
}));
let mockReconnect: { failed: boolean; reload: () => void };
jest.mock('@/utils/network', () => ({
  useReloadOnReconnect: (failed: boolean, reload: () => void) => { mockReconnect = { failed, reload }; },
}));

import { queryClient } from '@/lib/queryClient';
import { useFocusQuery } from '@/lib/useFocusQuery';

const fetcher = jest.fn();
function Probe({ enabled = true, staleTime }: { enabled?: boolean; staleTime?: number }) {
  const q = useFocusQuery<string>({ queryKey: ['probe'], queryFn: fetcher, enabled, staleTime });
  return <Text testID="s">{`${q.data ?? '-'}|${q.loading ? 'loading' : ''}|${q.failed ? 'failed' : ''}`}</Text>;
}
const shown = () => screen.getByTestId('s').props.children;
const focus = () => act(async () => { mockFocus.forEach((cb) => cb()); });

beforeEach(() => { fetcher.mockReset(); mockFocus = new Set(); });
// 화면을 먼저 내린다 — 떠 있는 채로 캐시를 비우면 정리 타이머(gcTime)가 남아 jest 가 끝나지 않는다.
afterEach(async () => { await cleanup(); queryClient.clear(); });

it('처음 뜰 때 한 번만 받고, 다시 포커스되면 옛 값을 보이며 새로 받는다', async () => {
  fetcher.mockResolvedValueOnce('A');
  await render(<Probe />);
  await waitFor(() => expect(shown()).toBe('A||'));
  expect(fetcher).toHaveBeenCalledTimes(1);

  let finish: (v: string) => void = () => {};
  fetcher.mockReturnValueOnce(new Promise((r) => { finish = r; }));
  await focus();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(shown()).toBe('A||');
  await act(async () => finish('B'));
  await waitFor(() => expect(shown()).toBe('B||'));
});

it('신선한 동안에는 포커스돼도 서버에 안 간다', async () => {
  fetcher.mockResolvedValue('A');
  await render(<Probe staleTime={60_000} />);
  await waitFor(() => expect(shown()).toBe('A||'));
  await focus();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('실패하면 알리고, 연결이 돌아오면 다시 받는다', async () => {
  fetcher.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('A');
  await render(<Probe />);
  await waitFor(() => expect(shown()).toBe('-||failed'));
  expect(mockReconnect.failed).toBe(true);
  await act(async () => mockReconnect.reload());
  await waitFor(() => expect(shown()).toBe('A||'));
});

it('로그아웃하면 받지도, 앞 사람의 값을 보이지도 않는다', async () => {
  fetcher.mockResolvedValue('A');
  const view = await render(<Probe />);
  await waitFor(() => expect(shown()).toBe('A||'));
  await view.rerender(<Probe enabled={false} />);
  await focus();
  expect(shown()).toBe('-||');
  expect(fetcher).toHaveBeenCalledTimes(1);
});
