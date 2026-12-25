// 2차 점검(2026-12-25)에서 찾은 것 — 화면이 안내한 대로 했는데 서버가 거절하거나, 할 수 있는 조치가 화면에 없던 경우.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const NOW = '2026-12-01T10:00:00';
const DATA: Record<string, unknown> = {
  '/admin/categories': [{ id: 3, name: 'LEG', createdAt: NOW }],
  '/admin/exercises': page([]),
  '/admin/reports': page([{
    targetType: 'CHEER', targetId: 9, targetExists: false, moderationStatus: null, reportCount: 1, reasons: {},
    firstReportedAt: NOW, lastReportedAt: NOW, text: null, reportedTexts: ['별로네'],
  }]),
};

let server: ReturnType<typeof fakeServer>;
beforeEach(() => {
  signInAsAdmin();
  server = fakeServer((c) => (c.method === 'GET' ? (c.path in DATA ? { body: DATA[c.path] } : undefined) : { status: 204 }));
});

test('작성자가 이미 지운 글의 신고도 기각해서 닫을 수 있다', async () => {
  open('/reports');
  await userEvent.click(await screen.findByRole('button', { name: '기각' }));
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '신고 기각' }));
  await waitFor(() => expect(server.writes()).toEqual(['POST /admin/reports/targets/CHEER/9/restore']));
});

test('작성자가 지운 응원도 신고 당시 문구가 보인다', async () => {
  open('/reports');
  expect(await screen.findByText(/별로네/)).toBeTruthy();
});

test.each([
  ['hip, knee, ankle', '["hip","knee","ankle"]'],
  ['["hip","knee"]', '["hip","knee"]'],
])('주요 관절에 %s 라고 적으면 서버가 받는 JSON 으로 보낸다', async (typed, sent) => {
  open('/exercises');
  await userEvent.click(await screen.findByRole('button', { name: /새 종목|종목 추가/ }));
  const dialog = within(await screen.findByRole('dialog'));
  await userEvent.type(dialog.getByLabelText('종목 이름 *'), '런지');
  await userEvent.click(dialog.getByLabelText('주요 관절'));
  await userEvent.paste(typed);
  await userEvent.click(dialog.getByRole('button', { name: '만들기' }));
  await waitFor(() => expect(server.writes()).toHaveLength(1));
  expect(server.calls.find((c) => c.method === 'POST')?.body).toMatchObject({ targetJoints: sent });
});

test('신고된 뒤 작성자가 지운 응원은 삭제로 확정할 수 있다', async () => {
  server = fakeServer((c) => (c.method !== 'GET' ? { status: 204 } : c.path === '/admin/reports'
    ? { body: page([{ ...DATA['/admin/reports'].content[0], groupId: 1, groupName: '모임' }]) }
    : c.path in DATA ? { body: DATA[c.path] } : undefined));
  open('/reports');
  await userEvent.click(await screen.findByRole('button', { name: '삭제' }));
  await screen.findByText(/작성자가 이미 지웠어요/);
});
