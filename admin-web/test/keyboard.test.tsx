// 마우스 없이 쓰기 — 표의 줄을 열고, 정렬하고, 창을 닫았을 때 하던 자리로 돌아오는지.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const NOW = '2026-12-01T10:00:00';
const MEMBER = {
  id: 7, username: '회원칠', email: 'seven@test.invalid', role: 'USER', selectedPersona: 'BEGINNER', onboardingCompleted: true, createdAt: NOW,
  sessionCount: 0, completedSessionCount: 0, groups: [], recentSessions: [],
};
const GROUP = { id: 4, name: '새벽반', ownerUsername: '회원칠', activeMemberCount: 1, sharedPostCount: 0, inviteCode: 'ABC', createdAt: NOW };
const EXERCISE = { id: 2, name: '스쿼트', code: 'SQUAT', categoryId: 3, categoryName: 'LEG', analysisSupported: false, createdAt: NOW };
const DATA: Record<string, unknown> = {
  '/admin/members': page([MEMBER]),
  '/admin/members/7': MEMBER,
  '/admin/groups': page([GROUP]),
  '/admin/groups/4': { summary: GROUP, members: [] },
  '/admin/exercises': page([EXERCISE]),
  '/admin/exercises/2': EXERCISE,
  '/admin/categories': [{ id: 3, name: 'LEG', createdAt: NOW }],
};

beforeEach(() => {
  signInAsAdmin();
  fakeServer((c) => (c.path in DATA ? { body: DATA[c.path] } : undefined));
});

/** 이름 버튼에 포커스를 두고 Enter 로 서랍을 연다. */
async function openMember() {
  open('/members');
  const row = await screen.findByRole('button', { name: '회원칠' });
  row.focus();
  await userEvent.keyboard('{Enter}');
  const drawer = await screen.findByRole('dialog', { name: '회원칠' });
  await within(drawer).findByRole('button', { name: '회원 삭제' });
  return { row, drawer };
}

test.each([
  ['/members', '회원칠'],
  ['/groups', '새벽반'],
  ['/exercises', '스쿼트'],
])('%s 표의 줄을 키보드로 열고, Esc 로 닫으면 그 줄로 돌아온다', async (path, name) => {
  open(path);
  const row = await screen.findByRole('button', { name });
  row.focus();
  await userEvent.keyboard('{Enter}');
  const drawer = await screen.findByRole('dialog', { name });
  expect(drawer.contains(document.activeElement)).toBe(true);
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(document.activeElement).toBe(row);
});

test('줄의 다른 칸을 마우스로 눌러도 여전히 열린다', async () => {
  open('/members');
  await userEvent.click(await screen.findByText('seven@test.invalid'));
  expect(await screen.findByRole('dialog', { name: '회원칠' })).toBeTruthy();
});

test('창이 열려 있으면 Tab 이 뒤 화면으로 나가지 않는다', async () => {
  const { drawer } = await openMember();
  const seen = new Set<Element | null>();
  for (let i = 0; i < 8; i += 1) {
    await userEvent.tab();
    expect(drawer.contains(document.activeElement)).toBe(true);
    seen.add(document.activeElement);
  }
  expect(seen.size).toBeGreaterThan(1);
  for (let i = 0; i < 8; i += 1) {
    await userEvent.tab({ shift: true });
    expect(drawer.contains(document.activeElement)).toBe(true);
  }
});

test('열자마자 Shift+Tab 을 눌러도 창 안의 마지막 버튼으로 간다', async () => {
  const { drawer } = await openMember();
  await userEvent.tab({ shift: true });
  expect(document.activeElement).toBe(within(drawer).getByRole('button', { name: '회원 삭제' }));
});

test('서랍 위에 창이 있으면 Esc 는 맨 위의 것만 닫는다', async () => {
  const { row, drawer } = await openMember();
  const opener = within(drawer).getByRole('button', { name: '회원 삭제' });
  await userEvent.click(opener);
  const modal = await screen.findByRole('dialog', { name: '회원 삭제' });
  for (let i = 0; i < 6; i += 1) {
    await userEvent.tab();
    expect(modal.contains(document.activeElement)).toBe(true);
  }
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '회원 삭제' })).toBeNull());
  expect(screen.getByRole('dialog', { name: '회원칠' })).toBeTruthy();
  expect(document.activeElement).toBe(opener);
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(document.activeElement).toBe(row);
});

test('입력칸에 바로 쓰게 한 창은 그 칸에 포커스를 두고, 닫으면 연 버튼으로 돌아온다', async () => {
  open('/categories');
  const add = await screen.findByRole('button', { name: /새 카테고리/ });
  await userEvent.click(add);
  const dialog = await screen.findByRole('dialog');
  expect(document.activeElement).toBe(within(dialog).getByLabelText(/이름/));
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(document.activeElement).toBe(add);
});

test('정렬은 키보드로 바꾸고, 방향을 aria-sort 로 알린다', async () => {
  open('/members');
  const sort = await screen.findByRole('button', { name: '가입일' });
  const header = () => screen.getByRole('columnheader', { name: /가입일/ }).getAttribute('aria-sort');
  expect(header()).toBe('descending');
  expect(screen.getByRole('columnheader', { name: /^회원/ }).getAttribute('aria-sort')).toBeNull();
  sort.focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(header()).toBe('ascending'));
  expect(document.activeElement).toBe(sort);
});

test('세션 표의 정렬 제목 셋도 버튼이다', async () => {
  open('/sessions');
  for (const name of ['시작', '횟수', '평균 싱크로율']) expect(await screen.findByRole('button', { name })).toBeTruthy();
});
