// 남의 모임과 공유 글을 지우는 조치(#1461, G-10) — 확인 창을 거치기 전에는 서버를 부르지 않고, 실패하면 알린다.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const NOW = '2026-12-01T10:00:00';
const GROUP = {
  id: 4, name: '아침 모임', description: null, ownerUsername: '나나', activeMemberCount: 1, sharedPostCount: 1,
  lastActivityAt: NOW, inviteCode: 'ABC123', createdAt: NOW,
};
const DATA: Record<string, unknown> = {
  '/admin/groups': page([GROUP]),
  '/admin/groups/4': { summary: GROUP, members: [] },
  '/admin/feed-posts': page([{
    postId: 9, authorUsername: '두리', caption: '오늘', photoUrl: null, groupName: '아침 모임', exerciseName: '스쿼트',
    totalReps: 3, cheerCount: 2, createdAt: NOW,
  }]),
};

function serve(writeStatus = 204) {
  signInAsAdmin();
  return fakeServer((c) => {
    if (c.method === 'GET') return c.path in DATA ? { body: DATA[c.path] } : undefined;
    return { status: writeStatus, body: writeStatus === 204 ? undefined : { message: '지금은 지울 수 없어요.' } };
  });
}

const openGroupConfirm = async () => {
  open('/groups');
  await userEvent.click(await screen.findByRole('button', { name: '아침 모임' }));
  await userEvent.click(await screen.findByRole('button', { name: '모임 삭제' }));
  return screen.findByRole('button', { name: '삭제' });
};
const openPostConfirm = async () => {
  open('/feed-posts');
  await userEvent.click(await screen.findByRole('button', { name: '내리기' }));
  const dialog = await screen.findByRole('dialog');
  return within(dialog).getByRole('button', { name: '내리기' });
};

describe.each([
  { name: '모임 삭제', openConfirm: openGroupConfirm, sends: 'DELETE /admin/groups/4' },
  { name: '공유 글 내리기', openConfirm: openPostConfirm, sends: 'DELETE /admin/feed-posts/9' },
])('$name', ({ openConfirm, sends }) => {
  test('확인 창만 열어서는 보내지 않고, 취소해도 보내지 않는다', async () => {
    const server = serve();
    await openConfirm();
    expect(server.writes()).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(server.writes()).toEqual([]);
  });

  test('확인하면 한 번만 보낸다', async () => {
    const server = serve();
    await userEvent.click(await openConfirm());
    await waitFor(() => expect(server.writes()).toEqual([sends]));
  });

  test('서버가 거절하면 이유를 보인다', async () => {
    serve(409);
    await userEvent.click(await openConfirm());
    expect(await screen.findByText(/지금은 지울 수 없어요/)).toBeTruthy();
  });
});
