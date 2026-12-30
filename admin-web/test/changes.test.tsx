// 판정 설정 변경 이력 (#1474).
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const SLOW = { timeout: 5000 };
const CHANGE = { id: 12, changedAt: '2026-12-30T10:00:00', changedBy: 'admin@test.invalid', exerciseId: 1, summary: '스쿼트 판정 기준(정석/위험) 80/60 → 95/60', reason: null };

test('이유가 없는 변경을 알아볼 수 있고, 적으면 그 기록에 저장된다', async () => {
  signInAsAdmin();
  const { calls } = fakeServer((c) => ({
    '/admin/changes': { body: page([CHANGE]) }, '/admin/changes/12/reason': { status: 204 },
  })[c.path]);
  open('/changes');
  await screen.findByText(CHANGE.summary, {}, SLOW);
  expect(screen.getByText('아직 안 적음')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '이유 적기' }));
  fireEvent.change(document.getElementById('change-reason')!, { target: { value: ' 신고가 몰려서 ' } });
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/admin/changes/12/reason', body: { reason: '신고가 몰려서' } }));
});
