// 저장된 합계값 대조 (#1410).
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import { fakeServer, open, signInAsAdmin } from './helpers';

const SLOW = { timeout: 5000 };
const diff = (sessionId: number) => ({ memberId: 1, sessionId, logDate: null, fields: [{ name: 'avg_sync_rate', stored: '80.00', recomputed: '77.50' }] });

test('끝까지 이어 확인하고, 확인창을 지나야만 다시 계산을 보낸다', async () => {
  signInAsAdmin();
  const pages = [
    { rawSince: '2026-12-01', scanned: 100, uncheckable: 2, diffs: [diff(7)], nextAfterId: 100 },
    { rawSince: '2026-12-01', scanned: 5, uncheckable: 0, diffs: [diff(103)], nextAfterId: null },
    { rawSince: '2026-12-01', scanned: 105, uncheckable: 2, diffs: [], nextAfterId: null },
  ];
  const { writes, calls } = fakeServer((c) => {
    if (c.path === '/admin/derived-values/sessions') return { body: pages.shift() };
    if (c.path === '/admin/derived-values/sessions/recalculate') return { body: { changed: 2, unchanged: 0, failed: 0 } };
    return undefined;
  });
  open('/derived-values');
  fireEvent.click(await screen.findByRole('button', { name: '세션 확인' }, SLOW));
  await screen.findByText('세션 103', {}, SLOW);
  expect(screen.getByText(/완료 세션 105개를 봤어요. 어긋난 세션 2개, 원본이 없어 대조하지 못한 세션 2개/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '2건 다시 계산' }));
  expect(writes()).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: '다시 계산' }));
  await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toMatchObject({ body: { sessionIds: [7, 103] } }));
  await screen.findByText('어긋난 값이 없어요.', {}, SLOW);
});
