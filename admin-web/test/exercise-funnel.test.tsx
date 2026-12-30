// 대시보드 «운동 화면에서 어디서 멈췄나» (#1452).
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const STAGES = ['OPENED', 'PERMISSION_STOPPED', 'PERMISSION_GRANTED', 'DEVICE_UNSUPPORTED', 'START_PRESSED', 'HEALTH_NOTICE_CANCELLED',
  'CAMERA_CHECK_CANCELLED', 'CAMERA_CHECK_DONE', 'SESSION_START_FAILED', 'SESSION_STARTED', 'FIRST_REP'];
const COUNTS: Record<string, number> = { PERMISSION_STOPPED: 2, HEALTH_NOTICE_CANCELLED: 3, CAMERA_CHECK_CANCELLED: 4, FIRST_REP: 5 };
const SLOW = { timeout: 5000 };

function dashboard(counts: Record<string, number>, asked: unknown[] = []) {
  signInAsAdmin();
  fakeServer((c) => {
    if (c.path === '/admin/stats/exercise-funnel') {
      asked.push(c);
      return { body: { from: '2026-12-01', to: '2026-12-30', agreedMembers: 12, stages: STAGES.map((stage) => ({ stage, attempts: counts[stage] ?? 0 })) } };
    }
    return ({
      '/admin/stats/overview': { body: { baseDate: '2026-12-30', todaySessionCount: 3, sessionCountByStatus: {}, todayAverageSyncRate: null, todayNewMemberCount: 1, activeMemberCount: 2, activeMemberWindowDays: 7 } },
      '/admin/stats/daily': { body: [] }, '/admin/sessions': { body: page([]) }, '/admin/stats/activation': { body: [] }, '/admin/daily-jobs': { body: [] },
      '/admin/stats/community': { body: { groupCount: 0, activeMembershipCount: 0, sharedPostCount: 0, cheerCount: 0, todayNudgeCount: 0 } },
    } as Record<string, { body: unknown }>)[c.path];
  });
  open('/');
}
const cells = (label: string) => within(screen.getByText(label).closest('tr')!).getAllByRole('cell').map((c) => c.textContent);

test('단계마다 횟수와 비율을 보이고, 기간을 바꾸면 다시 받는다', async () => {
  const asked: unknown[] = [];
  dashboard(COUNTS, asked);
  await screen.findByText('카메라 권한에서 멈춤', {}, SLOW);
  expect(cells('카메라 권한에서 멈춤')).toEqual(['카메라 권한에서 멈춤', '2', '14%']);
  expect(cells('건강 안내에서 취소')).toEqual(['건강 안내에서 취소', '3', '21%']);
  expect(cells('카메라 위치 확인에서 그만둠')).toEqual(['카메라 위치 확인에서 그만둠', '4', '29%']);
  expect(cells('첫 회차까지 셈')).toEqual(['첫 회차까지 셈', '5', '36%']);
  expect(screen.getByText(/14번을 셌습니다/).textContent).toContain('지금 12명');
  const before = asked.length;
  fireEvent.change(screen.getByLabelText('기간'), { target: { value: '7' } });
  await waitFor(() => expect(asked.length).toBeGreaterThan(before));
});

test('아직 센 것이 없으면 0% 라고 하지 않는다', async () => {
  dashboard({});
  await screen.findByText('화면만 열었음', {}, SLOW);
  expect(cells('화면만 열었음')).toEqual(['화면만 열었음', '0', '—']);
});
