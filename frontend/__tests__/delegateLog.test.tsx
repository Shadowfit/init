/** GPU·CPU 전환 기록(#1501) — 20번 되풀이 시험에서 읽을 줄이 남는지. */
import { renderHook, act } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { useDelegateLog } from '@/components/exercise/screen/useDelegateLog';

it('준비 알림과 앱 상태 바뀜을 지금 쓰는 것과 함께 남기고, 원래 준비 처리도 부른다', async () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  let change: (s: string) => void = () => {};
  const add = jest.spyOn(AppState, 'addEventListener').mockImplementation((_, cb) => {
    change = cb as (s: string) => void;
    return { remove: jest.fn() } as never;
  });
  const onReady = jest.fn();
  const { result } = await renderHook(() => useDelegateLog(onReady));

  await act(async () => { result.current({ nativeEvent: { delegate: 'GPU' } }); });
  await act(async () => { change('background'); });
  await act(async () => { result.current({ nativeEvent: { delegate: 'CPU', fallbackReason: '추론 실패: x' } }); });
  await act(async () => { change('active'); });

  const lines = log.mock.calls.map((c) => String(c[0]));
  expect(lines[0]).toContain('준비=GPU');
  expect(lines[1]).toContain('앱=background 지금=GPU');
  expect(lines[2]).toContain('준비=CPU 까닭=추론 실패: x');
  expect(lines[3]).toContain('앱=active 지금=CPU');
  expect(onReady).toHaveBeenCalledTimes(2);
  log.mockRestore();
  add.mockRestore();
});
