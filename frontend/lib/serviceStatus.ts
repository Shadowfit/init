import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import axios from 'axios';
import { maintenancePhase, parseMaintenance, type Maintenance, type MaintenancePhase } from '@/utils/serviceStatus';

/**
 * 점검 안내를 받아 온다 (#1470). 백엔드가 아니라 앞단(nginx)이 주는 파일이라 백엔드가 꺼져 있어도 읽힌다.
 *
 * 앱을 켤 때, 다시 앞으로 올 때, 요청이 서버 문제로 실패했을 때 확인한다. 안내가 있는 동안에는 1분마다 다시 본다.
 * 점검이 끝난 것을 알게 되는 때를 앱마다 0~20초 흩어, 모든 앱이 한꺼번에 다시 불러오지 않게 한다.
 */
export interface ServiceStatus {
  maintenance: Maintenance | null;
  phase: MaintenancePhase;
}

const POLL_MS = 60_000;
const SPREAD_MS = 20_000;
/** 실패가 연달아 나도 이보다 자주 묻지 않는다. */
const MIN_GAP_MS = 10_000;

const NONE: ServiceStatus = { maintenance: null, phase: 'none' };
let current: ServiceStatus = NONE;
let baseUrl = '';
let lastCheck = -Infinity;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

const isDown = (s: ServiceStatus) => s.phase === 'active' || s.phase === 'late';

function publish(next: ServiceStatus) {
  if (next.phase === current.phase && next.maintenance?.endsAt === current.maintenance?.endsAt
    && next.maintenance?.startsAt === current.maintenance?.startsAt && next.maintenance?.message === current.maintenance?.message) return;
  current = next;
  listeners.forEach((l) => l());
}

function schedule(ms: number, run: () => void) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(run, ms);
}

/** 확인할 수 없으면(인터넷 끊김, 서버가 통째로 꺼짐) null 이 아니라 undefined — 떠 있던 안내를 지우지 않는다. */
async function fetchMaintenance(): Promise<{ maintenance: Maintenance | null; now: number } | undefined> {
  try {
    const res = await axios.get(`${baseUrl}/service-status.json`, { timeout: 5000, validateStatus: () => true });
    if (res.status >= 500) return undefined;
    // 휴대폰 시계가 틀려도 맞게 판단하도록 서버 시각을 쓴다.
    const serverNow = Date.parse(String(res.headers?.date ?? ''));
    return {
      maintenance: res.status === 200 ? parseMaintenance(res.data) : null,
      now: Number.isNaN(serverNow) ? Date.now() : serverNow,
    };
  } catch {
    return undefined;
  }
}

export async function checkServiceStatus(force = false): Promise<void> {
  if (!baseUrl || (!force && Date.now() - lastCheck < MIN_GAP_MS)) return;
  lastCheck = Date.now();
  const found = await fetchMaintenance();
  if (found) {
    const phase = maintenancePhase(found.maintenance, found.now);
    const next: ServiceStatus = phase === 'none' ? NONE : { maintenance: found.maintenance, phase };
    if (isDown(current) && !isDown(next)) {
      schedule(Math.random() * SPREAD_MS, () => {
        publish(next);
        if (next.phase !== 'none') schedule(POLL_MS, () => void checkServiceStatus(true));
      });
      return;
    }
    publish(next);
  }
  if (current.phase !== 'none') schedule(POLL_MS, () => void checkServiceStatus(true));
}

/** 앱 시작 때 한 번(app/_layout.tsx). */
export function useServiceStatusWatcher(url: string): void {
  useEffect(() => {
    baseUrl = url;
    void checkServiceStatus(true);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void checkServiceStatus();
    });
    return () => {
      sub.remove();
      if (timer) clearTimeout(timer);
      timer = null;
    };
  }, [url]);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useServiceStatus(): ServiceStatus {
  return useSyncExternalStore(subscribe, () => current, () => current);
}

/** 점검 때문에 서버를 못 쓰는 중인가. 끝나면 실패했던 화면이 스스로 다시 불러온다(utils/network.ts). */
export function useIsUnderMaintenance(): boolean {
  return isDown(useServiceStatus());
}
