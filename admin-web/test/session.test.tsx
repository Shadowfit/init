// 로그인·만료 — 관리자가 아니거나 토큰이 죽었으면 화면이 열려 있으면 안 된다.
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { api } from '../src/api';
import { fakeServer, jwt, open, signInAsAdmin } from './helpers';

const LOGIN = '관리자 로그인';

test('로그인하지 않았으면 어느 주소로 와도 로그인 화면', async () => {
  const s = fakeServer(() => undefined);
  open('/members');
  expect(await screen.findByText(LOGIN)).toBeTruthy();
  expect(s.calls).toEqual([]);
});

test('저장된 토큰이 일반 회원이면 버리고 로그인 화면', async () => {
  signInAsAdmin();
  localStorage.setItem('sf_admin_access', jwt('USER'));
  fakeServer(() => undefined);
  open('/members');
  expect(await screen.findByText(LOGIN)).toBeTruthy();
  expect(localStorage.getItem('sf_admin_access')).toBeNull();
});

test('일반 회원으로 로그인하면 거절하고 토큰을 저장하지 않는다', async () => {
  const s = fakeServer((c) => (c.path === '/member/login'
    ? { body: { accessToken: jwt('USER'), refreshToken: 'r', role: 'USER' } } : undefined));
  open('/');
  await userEvent.type(await screen.findByLabelText('이메일'), 'user@test.invalid');
  await userEvent.type(screen.getByLabelText('비밀번호'), 'x');
  await userEvent.click(screen.getByRole('button', { name: '로그인' }));
  expect(await screen.findByText(/관리자 계정이 아니에요/)).toBeTruthy();
  expect(localStorage.getItem('sf_admin_access')).toBeNull();
  expect(s.writes()).toEqual(['POST /member/login', 'POST /member/logout']);
});

test('쓰던 중 토큰이 만료되고 재발급도 안 되면 로그인 화면으로 돌아간다', async () => {
  signInAsAdmin();
  fakeServer(() => ({ status: 401, body: {} }));
  open('/members');
  expect(await screen.findByText(LOGIN)).toBeTruthy();
  expect(localStorage.getItem('sf_admin_refresh')).toBeNull();
});

test('동시에 만료돼도 재발급은 한 번만 하고, 새 토큰으로 다시 부른다', async () => {
  signInAsAdmin();
  const s = fakeServer((c) => {
    if (c.path === '/member/reissue') return { body: { accessToken: 'new', refreshToken: 'refresh-2' } };
    return c.auth === 'Bearer new' ? { body: 'ok' } : { status: 401, body: {} };
  });
  expect(await Promise.all([api('/a'), api('/b')])).toEqual(['ok', 'ok']);
  expect(s.writes()).toEqual(['POST /member/reissue']);
  expect(localStorage.getItem('sf_admin_refresh')).toBe('refresh-2');
});

test('403 은 로그아웃이 아니라 권한 안내다', async () => {
  signInAsAdmin();
  fakeServer((c) => (c.path === '/admin/members' ? { status: 403, body: {} } : undefined));
  open('/members');
  await waitFor(() => expect(screen.getByText('관리자 권한이 필요해요.')).toBeTruthy());
  expect(screen.queryByText(LOGIN)).toBeNull();
});

test('로그아웃 요청은 토큰을 실어 보낸다 — 없으면 서버의 refresh 가 안 지워진다', async () => {
  signInAsAdmin();
  const access = localStorage.getItem('sf_admin_access');
  const s = fakeServer(() => undefined);
  open('/members');
  await userEvent.click(await screen.findByRole('button', { name: /로그아웃/ }));
  await waitFor(() => expect(s.calls.find((c) => c.path === '/member/logout')?.auth).toBe(`Bearer ${access}`));
  expect(localStorage.getItem('sf_admin_refresh')).toBeNull();
});

test('access 가 만료된 채 로그아웃해도 재발급해서 폐기하고, 새 토큰은 저장하지 않는다', async () => {
  signInAsAdmin();
  const s = fakeServer((c) => {
    if (c.path === '/member/reissue') return { body: { accessToken: 'new', refreshToken: 'refresh-2' } };
    if (c.path === '/member/logout' && c.auth !== 'Bearer new') return { status: 401, body: {} };
    return undefined;
  });
  open('/members');
  await userEvent.click(await screen.findByRole('button', { name: /로그아웃/ }));
  await waitFor(() => expect(s.calls.filter((c) => c.path === '/member/logout').at(-1)?.auth).toBe('Bearer new'));
  expect(localStorage.getItem('sf_admin_refresh')).toBeNull();
});

test.each([503, 429])('재발급이 %i 이면 로그인을 지우지 않는다 — 서버 일시 장애는 만료가 아니다', async (status) => {
  signInAsAdmin();
  fakeServer((c) => (c.path === '/member/reissue' ? { status, body: {} } : { status: 401, body: {} }));
  await expect(api('/a')).rejects.toMatchObject({ status: 503 });
  expect(localStorage.getItem('sf_admin_refresh')).toBe('refresh-1');
});
