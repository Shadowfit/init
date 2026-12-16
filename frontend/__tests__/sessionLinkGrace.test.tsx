/**
 * 시작 직후 «세션 없음» 유예(lib/sessionLinkGrace.ts) — AI 배정이 비동기라 첫 프레임이 먼저 닿을 수 있다.
 */
import { SESSION_LINK_GRACE_MS, SessionLinkGrace } from '@/lib/sessionLinkGrace';

it('시작 직후 «세션 없음» 한두 번으로는 멈추지 않는다', () => {
  const g = new SessionLinkGrace();
  expect(g.onSkip('SESSION_NOT_FOUND', 0)).toBe(false);
  expect(g.onSkip('NO_LEASE', 330)).toBe(false);
  expect(g.onSkip('SESSION_NOT_FOUND', SESSION_LINK_GRACE_MS - 1)).toBe(false);
});

it('유예 시간 내내 이어지면 그때 멈춘다', () => {
  const g = new SessionLinkGrace();
  g.onSkip('SESSION_NOT_FOUND', 1000);
  expect(g.onSkip('SESSION_NOT_FOUND', 1000 + SESSION_LINK_GRACE_MS)).toBe(true);
});

it('중간에 정상 응답이나 정상 스킵(안 보임)이 끼면 처음부터 다시 센다', () => {
  const g = new SessionLinkGrace();
  g.onSkip('NO_LEASE', 0);
  g.onOk();
  expect(g.onSkip('NO_LEASE', SESSION_LINK_GRACE_MS + 10)).toBe(false);

  const h = new SessionLinkGrace();
  h.onSkip('SESSION_NOT_FOUND', 0);
  expect(h.onSkip('NO_POSE', 100)).toBe(false);
  expect(h.onSkip('SESSION_NOT_FOUND', SESSION_LINK_GRACE_MS + 10)).toBe(false);
});

it('분석하지 않는 종목은 기다려도 같은 답이라 바로 멈춘다', () => {
  expect(new SessionLinkGrace().onSkip('UNSUPPORTED_EXERCISE', 0)).toBe(true);
});

it('세션이 바뀌면(reset) 기다리던 시간을 잊는다', () => {
  const g = new SessionLinkGrace();
  g.onSkip('SESSION_NOT_FOUND', 0);
  g.reset();
  expect(g.onSkip('SESSION_NOT_FOUND', SESSION_LINK_GRACE_MS + 10)).toBe(false);
});
