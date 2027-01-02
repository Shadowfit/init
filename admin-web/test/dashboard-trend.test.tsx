// 대시보드 추이 — 전날 대비 툴팁 · 범례 토글 · 월별에서 일별로 · KPI 비교 기간 · 남은 일.
import { fireEvent, screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const SLOW = { timeout: 5000 };

// 2026-11-20 부터 40일. 세션 수는 1, 2, 3 … 40, 완료는 전부.
const DAILY = Array.from({ length: 40 }, (_, i) => {
  const d = new Date(2026, 10, 20 + i);
  return { date: [d.getFullYear(), d.getMonth() + 1, d.getDate()], sessionCount: i + 1, completedCount: i + 1, averageSyncRate: 70, newMemberCount: 1 };
});

function dashboard() {
  signInAsAdmin();
  fakeServer((c) => ({
    '/admin/stats/overview': { body: { baseDate: '2026-12-29', todaySessionCount: 40, sessionCountByStatus: {}, todayAverageSyncRate: 70, todayNewMemberCount: 1, activeMemberCount: 2, activeMemberWindowDays: 7 } },
    '/admin/stats/daily': { body: DAILY }, '/admin/sessions': { body: page([]) }, '/admin/stats/activation': { body: [] }, '/admin/daily-jobs': { body: [] },
    '/admin/stats/exercise-funnel': { body: { from: '2026-12-01', to: '2026-12-29', agreedMembers: 0, stages: [] } },
    '/admin/stats/community': { body: { groupCount: 0, activeMembershipCount: 0, sharedPostCount: 0, cheerCount: 0, todayNudgeCount: 0 } },
    '/admin/inquiries': { body: { ...page([]), totalElements: 3 } },
  } as Record<string, { body: unknown }>)[c.path]);
  open('/');
}

const chart = () => screen.getByRole('slider', { name: /일별 세션 수/ });

test('KPI 는 어제까지 7일을 그 전 7일과 견주고, 남은 일만 보인다', async () => {
  dashboard();
  // 어제까지 7일 = 33..39 (252회), 그 전 7일 = 26..32 (203회)
  expect(await screen.findByText('7일 252회 · ▲ 49회', {}, SLOW)).toBeTruthy();
  expect(screen.getByText('12.22–12.28 를 12.15–12.21 와 비교')).toBeTruthy();
  const todo = await screen.findByRole('navigation', { name: '처리할 일' }, SLOW);
  expect(within(todo).getAllByRole('link').map((a) => a.textContent)).toEqual(['답할 문의 3건 →']);
});

test('화살표로 날짜를 옮기면 전날 대비가 보이고, 범례를 끄면 선이 사라진다', async () => {
  dashboard();
  await screen.findByText('운동 추이', {}, SLOW);
  fireEvent.keyDown(chart(), { key: 'ArrowLeft' });
  const tip = screen.getByRole('status');
  expect(tip.textContent).toContain('2026.12.29');
  expect(tip.textContent).toContain('▲ 1회');
  expect(document.querySelector('.line-sync')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '평균 싱크로율' }));
  expect(document.querySelector('.line-sync')).toBeNull();
});

test('월별 막대를 누르면 그 달의 일별로 들어가고 돌아올 수 있다', async () => {
  dashboard();
  await screen.findByText('운동 추이', {}, SLOW);
  fireEvent.click(screen.getByRole('button', { name: '월별' }));
  fireEvent.click(screen.getByRole('button', { name: /^26\.11월 완료/ }));
  expect(screen.getByText('26.11월 일별')).toBeTruthy();
  expect(chart().getAttribute('aria-label')).toMatch(/^11\.20부터 11\.30까지/);
  fireEvent.click(screen.getByRole('button', { name: '← 월별로 돌아가기' }));
  expect(screen.getByRole('button', { name: /^26\.12월 완료/ })).toBeTruthy();
});
