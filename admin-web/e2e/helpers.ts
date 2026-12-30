// 시험 데이터는 API 로 만든다. 관리자 권한만 API 로 줄 수 없어 DB 에서 올린다.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

const API = process.env.E2E_API ?? 'http://127.0.0.1:18462';
const PASSWORD = 'E2e-test-1234!';

export interface Account { email: string; username: string; password: string; token: string }

export function sql(query: string): string {
  return execFileSync('docker', [
    'exec', process.env.E2E_MYSQL_CONTAINER ?? 'shadowfit-e2e-mysql',
    'mysql', '--default-character-set=utf8mb4', '-uroot', `-p${process.env.E2E_DB_PASSWORD}`, '-N', '-e', query, 'shadowfit',
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

export async function call<T = unknown>(
  request: APIRequestContext, method: string, path: string, token?: string, data?: unknown,
): Promise<{ status: number; body: T }> {
  const res = await request.fetch(`${API}${path}`, {
    method, data, headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const text = await res.text();
  return { status: res.status(), body: (text ? JSON.parse(text) : null) as T };
}

/** 준비 단계의 요청은 실패하면 바로 멈춘다. */
export async function must<T = unknown>(...args: Parameters<typeof call>): Promise<T> {
  const { status, body } = await call<T>(...args);
  expect(status, `${args[1]} ${args[2]} → ${JSON.stringify(body)}`).toBeLessThan(300);
  return body;
}

async function login(request: APIRequestContext, email: string): Promise<string> {
  const body = await must<{ accessToken: string }>(request, 'POST', '/member/login', undefined, { email, password: PASSWORD });
  return body.accessToken;
}

/** 가입하고 커뮤니티 이용 규칙까지 동의한 회원. */
export async function member(request: APIRequestContext): Promise<Account> {
  const id = randomUUID().slice(0, 8);
  const email = `e2e-${id}@test.invalid`;
  const username = `e2e${id}`;
  await must(request, 'POST', '/member/signup', undefined, { username, email, password: PASSWORD, sex: 'NONE', birthDate: '2000-01-01' });
  const token = await login(request, email);
  const { current } = await must<{ current: Record<string, string> }>(request, 'GET', '/member/consents', token);
  await must(request, 'POST', '/member/consents', token, {
    consents: Object.entries(current).map(([type, version]) => ({ type, version })),
  });
  return { email, username, password: PASSWORD, token };
}

export async function admin(request: APIRequestContext): Promise<Account> {
  const account = await member(request);
  sql(`UPDATE users SET role='ADMIN' WHERE email='${account.email}'`);
  return { ...account, token: await login(request, account.email) };
}

export async function signIn(page: Page, account: Account) {
  await page.goto('/');
  await page.getByLabel('이메일').fill(account.email);
  await page.getByLabel('비밀번호').fill(account.password);
  await page.getByRole('button', { name: '로그인' }).click();
}

export async function signInAsAdmin(page: Page, account: Account) {
  await signIn(page, account);
  // 버튼은 누르자마자 «확인 중…» 으로 바뀐다 — 로그인 화면이 없어질 때까지 기다려야 토큰이 저장돼 있다
  await expect(page.getByRole('heading', { name: '관리자 로그인' })).toHaveCount(0);
}
