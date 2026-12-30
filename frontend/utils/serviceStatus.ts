/**
 * 점검 안내 판정 (#1470). React Native 를 import 하지 않는 순수 함수다. 받아 오는 쪽은 lib/serviceStatus.ts.
 * 파일은 운영자가 infra/host/maintenance/maintenance.py 로 쓴다.
 */
export interface Maintenance {
  startsAt: number;
  endsAt: number;
  message?: string;
}

/** soon = 곧 시작, active = 점검 중, late = 끝날 시각이 지났는데 아직 안 끝남 */
export type MaintenancePhase = 'none' | 'soon' | 'active' | 'late';

const MINUTE = 60_000;
/** 시작 한 시간 전부터 앱 위에 띄운다. 그보다 앞선 안내는 공지사항이 맡는다. */
const SOON_MS = 60 * MINUTE;
/** 끝날 시각 뒤 이만큼 지나면 안내를 지우는 것을 잊은 것으로 보고 감춘다. */
const FORGOTTEN_MS = 6 * 60 * MINUTE;

/** 서버가 준 값이 형식에 안 맞으면 null. 이 주소를 모르는 옛 서버가 다른 것을 줄 수 있다. */
export function parseMaintenance(body: unknown): Maintenance | null {
  if (typeof body !== 'object' || body === null) return null;
  const { startsAt, endsAt, message } = body as Record<string, unknown>;
  const start = typeof startsAt === 'string' ? Date.parse(startsAt) : NaN;
  const end = typeof endsAt === 'string' ? Date.parse(endsAt) : NaN;
  if (!(start < end)) return null;
  return { startsAt: start, endsAt: end, ...(typeof message === 'string' && message ? { message } : {}) };
}

export function maintenancePhase(m: Maintenance | null, now: number): MaintenancePhase {
  if (!m || now < m.startsAt - SOON_MS || now >= m.endsAt + FORGOTTEN_MS) return 'none';
  if (now < m.startsAt) return 'soon';
  return now < m.endsAt ? 'active' : 'late';
}

function clock(t: number): string {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function maintenanceText(m: Maintenance, phase: MaintenancePhase): string {
  const detail = m.message ? `\n${m.message}` : '';
  if (phase === 'soon') return `${clock(m.startsAt)}부터 ${clock(m.endsAt)}까지 서비스를 점검해요${detail}`;
  if (phase === 'late') return `점검이 예정보다 길어지고 있어요. 조금만 기다려 주세요${detail}`;
  return `서비스를 점검하고 있어요. ${clock(m.endsAt)}에 끝날 예정이에요${detail}`;
}
