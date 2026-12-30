// 문의의 원인·자주 쓰는 답변·달별 수 (#1472).
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const SLOW = { timeout: 5000 };
const INQUIRY = {
  id: 9, memberId: 1, username: '가나', email: 'a@example.test', category: 'WORKOUT', content: '안 세져요', createdAt: '2026-12-30T09:00:00',
  answer: null, answeredAt: null, answeredBy: null, answerRead: false, cause: null, issueNumber: null, resolved: false, diagnostics: null,
};
const STATS = {
  month: '2026-12', total: 20,
  causes: [
    { cause: 'USAGE', count: 12, unresolved: 0, firstAnswerMinutes: 15, resolveMinutes: 90 },
    { cause: 'BUG', count: 7, unresolved: 7, firstAnswerMinutes: 2880, resolveMinutes: null },
    { cause: null, count: 1, unresolved: 1, firstAnswerMinutes: null, resolveMinutes: null },
  ],
  issues: [{ issueNumber: 101, count: 5 }],
};

function inquiries(row: object) {
  signInAsAdmin();
  const { calls } = fakeServer((c) => ({
    '/admin/inquiries': { body: page([{ ...INQUIRY, ...row }]) }, '/admin/inquiries/causes': { body: STATS },
    '/admin/inquiries/9/answer': { status: 204 }, '/admin/inquiries/9/triage': { status: 204 },
  })[c.path]);
  open('/inquiries');
  return calls;
}
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const field = (id: string) => document.getElementById(id) as HTMLInputElement;

test('달별 표 — 많은 원인부터, 모르는 시간은 0 이라고 하지 않는다', async () => {
  inquiries({});
  await screen.findByText('사용 방법', { selector: 'td' }, SLOW);
  const row = (name: string) => within(screen.getByText(name, { selector: 'td' }).closest('tr')!).getAllByRole('cell').map((c) => c.textContent);
  expect(row('사용 방법')).toEqual(['사용 방법', '12', '0', '15분', '1.5시간']);
  expect(row('버그')).toEqual(['버그', '7', '7', '2일', '—']);
  expect(row('아직 안 고름')).toEqual(['아직 안 고름', '1', '1', '—', '—']);
  expect(screen.getByRole('link', { name: '#101' }).getAttribute('href')).toContain('/issues/101');
});

test('자주 쓰는 답변은 〔 〕 를 고쳐 써야 보내지고, 원인도 함께 간다', async () => {
  const calls = inquiries({});
  fireEvent.click(await screen.findByRole('button', { name: '답변' }, SLOW));
  fireEvent.change(field('inquiry-reply'), { target: { value: '오류를 확인했어요' } });
  expect(field('inquiry-cause').value).toBe('BUG');
  expect(field('inquiry-resolved').checked).toBe(false);
  expect(button('답변 보내기').disabled).toBe(true);
  fireEvent.change(field('inquiry-answer'), { target: { value: '고치고 있어요' } });
  fireEvent.change(field('inquiry-issue'), { target: { value: '#77' } });
  fireEvent.click(button('답변 보내기'));
  await waitFor(() => expect(calls.find((c) => c.path === '/admin/inquiries/9/answer')?.body)
    .toEqual({ answer: '고치고 있어요', triage: { cause: 'BUG', issueNumber: 77, resolved: false } }));
});

test('답을 그대로 두고 해결만 표시하면 답변을 다시 보내지 않는다', async () => {
  const calls = inquiries({ answer: '고치고 있어요', answeredAt: '2026-12-30T10:00:00', cause: 'BUG', issueNumber: 77 });
  fireEvent.click(await screen.findByRole('button', { name: '답변 고치기' }, SLOW));
  fireEvent.click(field('inquiry-resolved'));
  fireEvent.click(button('원인만 저장'));
  await waitFor(() => expect(calls.find((c) => c.path === '/admin/inquiries/9/triage')?.body).toEqual({ cause: 'BUG', issueNumber: 77, resolved: true }));
  expect(calls.some((c) => c.path === '/admin/inquiries/9/answer')).toBe(false);
});
