/** 점검 안내 (#1470): 백엔드가 꺼져도 안내와 끝나는 시각이 보이고, 끝나면 앱을 껐다 켜지 않아도 돌아온다. */
import React from 'react';
import { Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import axios from 'axios';
import OfflineBanner from '@/components/ui/OfflineBanner';
import { checkServiceStatus, useServiceStatusWatcher } from '@/lib/serviceStatus';
import { useReloadOnReconnect } from '@/utils/network';
import { maintenancePhase, parseMaintenance } from '@/utils/serviceStatus';

jest.mock('axios');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const get = axios.get as jest.Mock;
const at = (h: number, m = 0) => new Date(2027, 0, 5, h, m).getTime();
const BODY = { startsAt: new Date(at(2)).toISOString(), endsAt: new Date(at(3)).toISOString() };
const reply = (status: number, data: unknown, now: number) => get.mockResolvedValue({ status, data, headers: { date: new Date(now).toUTCString() } });

const reload = jest.fn();
function App({ failed }: { failed: boolean }) {
  useServiceStatusWatcher('https://api.test');
  useReloadOnReconnect(failed, reload);
  return <><OfflineBanner /><Text>화면</Text></>;
}

beforeEach(() => { jest.useFakeTimers(); reload.mockClear(); });
afterEach(() => jest.useRealTimers());

it('점검 중에는 끝나는 시각을 보이고, 끝나면 안내가 사라지며 실패한 화면이 다시 불러온다', async () => {
  reply(200, BODY, at(2, 30)); // 휴대폰 시계와 달라도 서버 시각으로 판단한다
  await render(<App failed />);
  await act(async () => { await jest.advanceTimersByTimeAsync(0); });
  expect(screen.getByText('서비스를 점검하고 있어요. 03:00에 끝날 예정이에요')).toBeTruthy();

  // 서버가 통째로 안 닿으면 안내를 그대로 둔다
  get.mockRejectedValue(new Error('Network Error'));
  await act(async () => { await jest.advanceTimersByTimeAsync(60_000); });
  expect(screen.getByText(/점검하고 있어요/)).toBeTruthy();

  reply(200, BODY, at(3, 1));
  await act(async () => { await jest.advanceTimersByTimeAsync(60_000); });
  expect(screen.getByText(/예정보다 길어지고 있어요/)).toBeTruthy();
  expect(reload).not.toHaveBeenCalled();

  reply(404, '', at(3, 5));
  await act(async () => { await jest.advanceTimersByTimeAsync(60_000 + 20_000); });
  expect(screen.queryByText(/점검|길어지고/)).toBeNull();
  expect(reload).toHaveBeenCalledTimes(1);
});

it('평소(404)에는 아무것도 띄우지 않고, 실패가 몰려도 자주 묻지 않는다', async () => {
  reply(404, '', at(12));
  await render(<App failed={false} />);
  await act(async () => { await jest.advanceTimersByTimeAsync(0); });
  expect(screen.queryByRole('alert')).toBeNull();
  get.mockClear();
  await act(async () => { await Promise.all([1, 2, 3].map(() => checkServiceStatus())); });
  expect(get).not.toHaveBeenCalled();
});

it('단계와 형식', () => {
  const m = parseMaintenance(BODY);
  expect([at(0, 59), at(1), at(2), at(3), at(9)].map((t) => maintenancePhase(m, t))).toEqual(['none', 'soon', 'active', 'late', 'none']);
  for (const bad of [null, '<html>', {}, { startsAt: BODY.endsAt, endsAt: BODY.startsAt }, { startsAt: 1, endsAt: 2 }]) {
    expect(parseMaintenance(bad)).toBeNull();
  }
});
