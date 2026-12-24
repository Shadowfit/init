import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, vi } from 'vitest';
import App from '../src/App';
import { AuthProvider } from '../src/auth';
import { ToastProvider } from '../src/ui';

export interface Call { method: string; path: string; auth: string | null; body: unknown }
type Reply = { status?: number; body?: unknown };
type Handler = (c: Call) => Reply | undefined;

/** fetch 를 가로채 부른 것을 모두 적는다. handler 가 모르는 경로는 빈 페이지로 답한다. */
export function fakeServer(handler: Handler) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    const call: Call = {
      method: init.method ?? 'GET',
      path: String(url).replace(/^\/api/, '').split('?')[0],
      auth: headers.Authorization ?? null,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const { status = 200, body = page([]) } = handler(call) ?? {};
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  });
  return { calls, writes: () => calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`) };
}

export const page = (content: unknown[]) => ({ content, page: 0, size: 20, totalPages: 1, totalElements: content.length });

/** 서명은 화면이 보지 않는다 — role 만 든 시험용 토큰. */
export const jwt = (role: string) => `h.${btoa(JSON.stringify({ role }))}.s`;

export function signInAsAdmin() {
  localStorage.setItem('sf_admin_access', jwt('ADMIN'));
  localStorage.setItem('sf_admin_refresh', 'refresh-1');
  localStorage.setItem('sf_admin_email', 'admin@test.invalid');
}

export function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider><ToastProvider><App /></ToastProvider></AuthProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
