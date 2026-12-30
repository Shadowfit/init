// 대시보드 «가입한 뒤 어디까지 왔나» — 가입 주별 첫 운동·재방문 (#1310).
import { screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const OVERVIEW = {
  baseDate: '2026-12-26', todaySessionCount: 3, sessionCountByStatus: {}, todayAverageSyncRate: null,
  todayNewMemberCount: 1, activeMemberCount: 2, activeMemberWindowDays: 7,
};
const COMMUNITY = { groupCount: 0, activeMembershipCount: 0, sharedPostCount: 0, cheerCount: 0, todayNudgeCount: 0 };
const WEEKS = [
  { weekStart: '2026-12-21', joinedCount: 4, startedCount: 2, completedCount: 1, returnDueCount: 0, returnedCount: 0 },
  { weekStart: '2026-12-14', joinedCount: 10, startedCount: 8, completedCount: 6, returnDueCount: 4, returnedCount: 1 },
  { weekStart: '2026-12-07', joinedCount: 0, startedCount: 0, completedCount: 0, returnDueCount: 0, returnedCount: 0 },
];

// 대시보드가 뜬 뒤 카드가 따로 받아 와서 기본 1초로는 느린 PC·CI 에서 모자랐다.
const SLOW = { timeout: 5000 };

function dashboard(activation: { status?: number; body?: unknown }) {
  signInAsAdmin();
  fakeServer((c) => ({
    '/admin/stats/overview': { body: OVERVIEW }, '/admin/stats/daily': { body: [] },
    '/admin/stats/community': { body: COMMUNITY }, '/admin/sessions': { body: page([]) },
    '/admin/stats/activation': activation, '/admin/stats/exercise-funnel': { body: { from: '', to: '', agreedMembers: 0, stages: [] } }, '/admin/daily-jobs': { body: [] },
  })[c.path]);
  open('/');
}

const cells = (week: string) => within(screen.getByText(week).closest('tr')!).getAllByRole('cell').map((c) => c.textContent);

test('주마다 사람 수와 비율을 보이고, 나눌 사람이 없으면 0% 라고 하지 않는다', async () => {
  dashboard({ body: WEEKS });
  await screen.findByText('12.14 ~ 12.20', {}, SLOW);
  expect(cells('12.21 ~ 12.27 (이번 주)')).toEqual(['12.21 ~ 12.27 (이번 주)', '4', '2 / 4명 · 50%', '1 / 4명 · 25%', '—대기 1명']);
  expect(cells('12.14 ~ 12.20')).toEqual(['12.14 ~ 12.20', '10', '8 / 10명 · 80%', '6 / 10명 · 60%', '1 / 4명 · 25%대기 2명']);
  expect(cells('12.7 ~ 12.13')).toEqual(['12.7 ~ 12.13', '0', '—', '—', '—']);
});

test('이 요청만 실패하면 대시보드의 나머지는 그대로 보인다', async () => {
  dashboard({ status: 500, body: { message: '집계를 못 했어요' } });
  expect(await screen.findByText('집계를 못 했어요', {}, SLOW)).toBeTruthy();
  expect(screen.getByText('오늘 운동 세션')).toBeTruthy();
});
