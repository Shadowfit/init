// 화면을 그리다 오류가 나도 빈 화면이 되지 않는다 — 메뉴가 남고, 다시 시도하거나 다른 메뉴로 갈 수 있다.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const CRASH = '화면을 표시하지 못했어요';

// React(콘솔)와 jsdom(window 오류)이 잡힌 오류도 길게 적는다 — 일부러 낸 오류라 가린다.
const hush = (e: ErrorEvent) => e.preventDefault();
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  window.addEventListener('error', hush);
});
afterEach(() => window.removeEventListener('error', hush));

/** 회원 목록만 약속과 다른 모양으로 답하는 서버. broken 을 끄면 정상으로 돌아온다. */
function brokenMembers() {
  const state = { broken: true };
  fakeServer((c) => (c.path === '/admin/members' && state.broken ? { body: { ...page([]), content: null } } : undefined));
  return state;
}

test('한 화면이 깨져도 메뉴가 남고, 다른 메뉴로 가면 오류가 풀린다', async () => {
  signInAsAdmin();
  brokenMembers();
  open('/members');
  expect(await screen.findByText(CRASH)).toBeTruthy();

  await userEvent.click(screen.getByRole('link', { name: '공지사항' }));
  expect(await screen.findByRole('heading', { name: '공지사항' })).toBeTruthy();
  expect(screen.queryByText(CRASH)).toBeNull();
});

test('원인이 사라진 뒤 «다시 시도» 를 누르면 그 화면이 다시 열린다', async () => {
  signInAsAdmin();
  const server = brokenMembers();
  open('/members');
  await screen.findByText(CRASH);

  server.broken = false;
  await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
  expect(await screen.findByRole('heading', { name: '회원' })).toBeTruthy();
  expect(screen.queryByText(CRASH)).toBeNull();
});

test('Error 가 아닌 값을 던져도 안내가 나온다', () => {
  const Broken = () => { throw null; };
  render(<ErrorBoundary><Broken /></ErrorBoundary>);
  expect(screen.getByRole('alert').textContent).toContain(CRASH);
});
