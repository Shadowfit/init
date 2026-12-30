import { currentSessionVersion } from './sessionVersion';

/**
 * 마지막 서버 오류의 문의 번호(X-Request-Id). 문의에 붙이면 운영자가 서버 로그에서 그 순간을 찾는다(#1507).
 * 메모리에만 둔다 — 앱을 껐다 켜면 사라지고, 다른 계정으로 들어오면 앞 사람의 번호를 주지 않는다.
 */
let last: { id: string; session: number } | null = null;

export function noteServerError(id: string): void {
  last = { id, session: currentSessionVersion() };
}

export function lastErrorId(): string | null {
  return last?.session === currentSessionVersion() ? last.id : null;
}
