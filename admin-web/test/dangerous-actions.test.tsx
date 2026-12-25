// 되돌리기 어려운 조치 — 확인 창을 거치기 전에는 서버를 부르지 않고, 취소하면 아무 일도 없어야 한다.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const NOW = '2026-12-01T10:00:00';
const EMAIL = 'gone@test.invalid';
const MEMBER = {
  id: 7, username: '회원칠', email: EMAIL, role: 'USER', selectedPersona: 'BEGINNER', onboardingCompleted: true, createdAt: NOW,
  sessionCount: 0, completedSessionCount: 0, groups: [], recentSessions: [],
};
const DATA: Record<string, unknown> = {
  '/admin/categories': [{ id: 3, name: 'LEG', createdAt: NOW }],
  '/admin/outbox/failed': page([{
    id: 5, eventType: 'PUSH_NOTIFICATION', aggregateType: 'MEMBER', aggregateId: 1, retryCount: 5, createdAt: NOW, requeueable: true,
  }]),
  '/admin/reports': page([{
    targetType: 'FEED_POST', targetId: 9, targetExists: true, moderationStatus: 'HIDDEN', reportCount: 3, reasons: {}, reportedTexts: [],
    firstReportedAt: NOW, lastReportedAt: NOW, text: '글',
  }]),
  '/admin/members': page([MEMBER]),
  '/admin/members/7': MEMBER,
};

let server: ReturnType<typeof fakeServer>;
beforeEach(() => {
  signInAsAdmin();
  server = fakeServer((c) => (c.method === 'GET' && c.path in DATA ? { body: DATA[c.path] } : c.method === 'GET' ? undefined : { status: 204 }));
});

describe.each([
  { name: '카테고리 삭제', path: '/categories', button: '삭제', sends: 'DELETE /admin/categories/3' },
  { name: '전송 실패 다시 보내기', path: '/outbox', button: '다시 보내기', sends: 'POST /admin/outbox/5/requeue' },
  { name: '신고된 글 삭제', path: '/reports', button: '삭제', sends: 'POST /admin/reports/targets/FEED_POST/9/remove' },
])('$name', ({ path, button, sends }) => {
  test('취소하면 보내지 않는다', async () => {
    open(path);
    await userEvent.click(await screen.findByRole('button', { name: button }));
    const dialog = await screen.findByRole('dialog');
    expect(server.writes()).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: '취소' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.writes()).toEqual([]);
  });

  test('확인하면 한 번만 보낸다', async () => {
    open(path);
    await userEvent.click(await screen.findByRole('button', { name: button }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: button }));
    await waitFor(() => expect(server.writes()).toEqual([sends]));
  });
});

test('회원 삭제는 이메일을 똑같이 적어야 눌린다', async () => {
  open('/members');
  await userEvent.click(await screen.findByText('회원칠'));
  await userEvent.click(await screen.findByRole('button', { name: '회원 삭제' }));
  const input = await screen.findByLabelText(/회원 이메일을 입력하세요/);
  const confirm = screen.getByRole('button', { name: '삭제' }) as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);
  await userEvent.type(input, 'other@test.invalid');
  expect(confirm.disabled).toBe(true);
  await userEvent.clear(input);
  await userEvent.type(input, EMAIL);
  await userEvent.click(confirm);
  await waitFor(() => expect(server.writes()).toEqual(['DELETE /admin/members/7']));
  expect(server.calls.find((c) => c.method === 'DELETE')?.body).toEqual({ confirmEmail: EMAIL });
});
