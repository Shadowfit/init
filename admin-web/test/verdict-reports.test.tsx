// 판정 신고 — 정답을 정하고 라벨 파일을 받는다 (docs/decisions/verdict-report.md).
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const ROW = {
  id: 5, sessionId: 31, exerciseName: '스쿼트', counted: true, repNo: 2, reason: 'WRONG_FEEDBACK',
  aiGood: false, aiSyncRate: 90, aiKneeAngle: 88.4, aiFeedback: ['KNEE_IN'], aiRejectReason: null,
  createdAt: '2026-12-26T10:00:00', truth: null, reviewedAt: null, reviewedBy: null,
};
const ATTEMPT = { ...ROW, id: 6, counted: false, repNo: 1, reason: 'SHOULD_COUNT', aiFeedback: [], aiRejectReason: 'DEPTH_NOT_CONFIRMED' };

let labels: { count: number; labels: string; results: string };
let server: ReturnType<typeof fakeServer>;
const clicked: string[] = [];

beforeEach(() => {
  signInAsAdmin();
  clicked.length = 0;
  labels = { count: 1, labels: 'L', results: 'R' };
  server = fakeServer((c) => (c.method !== 'GET' ? { status: 204 }
    : c.path === '/admin/verdict-reports' ? { body: page([ROW, ATTEMPT]) }
      : c.path === '/admin/verdict-reports/labels' ? { body: labels } : undefined));
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this.download); });
});
afterEach(() => vi.restoreAllMocks());

test('AI 판정과 이유를 보고 정답을 정한다', async () => {
  open('/verdict-reports');
  const row = (await screen.findByText('스쿼트 · 2회차')).closest('tr')!;
  expect(within(row).getByText('무릎각 88° · 알림: 무릎이 안쪽으로 모임')).toBeTruthy();
  expect(within(row).getByText('하지 않은 실수를 알려 줬다')).toBeTruthy();
  expect(within(screen.getByText('스쿼트 · 미인정 1').closest('tr')!).getByText(/이유: 바닥 자세 미확인/)).toBeTruthy();

  await userEvent.click(within(row).getByRole('button', { name: '좋은 자세' }));
  await waitFor(() => expect(server.writes()).toEqual(['PUT /admin/verdict-reports/5/truth']));
  expect(server.calls.find((c) => c.method === 'PUT')?.body).toEqual({ truth: 'GOOD' });
});

test('라벨과 결과 두 파일을 받는다', async () => {
  open('/verdict-reports');
  await userEvent.click(await screen.findByRole('button', { name: '라벨 내려받기' }));
  await waitFor(() => expect(clicked).toEqual(['labels.csv', 'results.csv']));
});

test('정답을 정한 것이 없으면 빈 파일을 받지 않는다', async () => {
  labels = { count: 0, labels: 'h', results: 'h' };
  open('/verdict-reports');
  await userEvent.click(await screen.findByRole('button', { name: '라벨 내려받기' }));
  expect(await screen.findByText(/아직 없어요/)).toBeTruthy();
  expect(clicked).toEqual([]);
});
