/**
 * «세션 없음» 판정(lib/sessionLinkGrace.ts) — 시작 직후 경쟁은 기다리고, 오래 가면 재부착을 불러 보고, 그래도 안 되면 멈춘다.
 */
import { MAX_RELINKS, SESSION_LINK_GRACE_MS, SessionLinkGrace, UNREACHABLE_RELINK_MS } from '@/lib/sessionLinkGrace';

const G = SESSION_LINK_GRACE_MS;

it('시작 직후 «세션 없음» 한두 번으로는 멈추지도, 재부착하지도 않는다', () => {
  const g = new SessionLinkGrace();
  expect(g.onSkip('SESSION_NOT_FOUND', 0)).toBe('continue');
  expect(g.onSkip('NO_LEASE', 330)).toBe('continue');
  expect(g.onSkip('SESSION_NOT_FOUND', G - 1)).toBe('continue');
});

it('유예 시간 내내 이어지면 멈추기 전에 재부착을 먼저 부른다', () => {
  const g = new SessionLinkGrace();
  g.onSkip('SESSION_NOT_FOUND', 1000);
  expect(g.onSkip('SESSION_NOT_FOUND', 1000 + G)).toBe('relink');
  // 재부착이 닿을 시간을 다시 준다 — 바로 또 부르지 않는다
  expect(g.onSkip('SESSION_NOT_FOUND', 1000 + G + 330)).toBe('continue');
});

it(`재부착을 ${MAX_RELINKS}번 해도 안 풀리면 그때 멈춘다`, () => {
  const g = new SessionLinkGrace();
  let t = 0;
  g.onSkip('SESSION_NOT_FOUND', t);
  for (let i = 0; i < MAX_RELINKS; i++) {
    t += G;
    expect(g.onSkip('SESSION_NOT_FOUND', t)).toBe('relink');
  }
  t += G;
  expect(g.onSkip('SESSION_NOT_FOUND', t)).toBe('stop');
});

it('재부착 뒤 정상 응답이 오면 횟수도 처음부터 센다', () => {
  const g = new SessionLinkGrace();
  g.onSkip('SESSION_NOT_FOUND', 0);
  expect(g.onSkip('SESSION_NOT_FOUND', G)).toBe('relink');
  g.onOk();
  // 다음 끊김에서 다시 MAX_RELINKS 번을 쓸 수 있다
  let t = 100_000;
  g.onSkip('SESSION_NOT_FOUND', t);
  for (let i = 0; i < MAX_RELINKS; i++) {
    t += G;
    expect(g.onSkip('SESSION_NOT_FOUND', t)).toBe('relink');
  }
});

it('중간에 정상 응답이나 정상 스킵(안 보임)이 끼면 처음부터 다시 센다', () => {
  const g = new SessionLinkGrace();
  g.onSkip('NO_LEASE', 0);
  g.onOk();
  expect(g.onSkip('NO_LEASE', G + 10)).toBe('continue');

  const h = new SessionLinkGrace();
  h.onSkip('SESSION_NOT_FOUND', 0);
  expect(h.onSkip('NO_POSE', 100)).toBe('continue');
  expect(h.onSkip('SESSION_NOT_FOUND', G + 10)).toBe('continue');
});

it('분석하지 않는 종목은 기다려도 같은 답이라 바로 멈춘다', () => {
  expect(new SessionLinkGrace().onSkip('UNSUPPORTED_EXERCISE', 0)).toBe('stop');
});

it('세션이 바뀌면(reset) 기다리던 시간을 잊는다', () => {
  const g = new SessionLinkGrace();
  g.onSkip('SESSION_NOT_FOUND', 0);
  g.reset();
  expect(g.onSkip('SESSION_NOT_FOUND', G + 10)).toBe('continue');
});

describe('502 가 이어질 때 (#1559)', () => {
  const U = UNREACHABLE_RELINK_MS;

  it('잠깐이면 기다리고, 오래가면 재부착을 부르고, 계속되면 같은 간격으로 다시 부른다', () => {
    const g = new SessionLinkGrace();
    expect(g.onSendFailed(502, 0)).toBe(false);
    expect(g.onSendFailed(502, U - 1)).toBe(false);
    expect(g.onSendFailed(502, U)).toBe(true);
    expect(g.onSendFailed(502, U + 1000)).toBe(false);
    expect(g.onSendFailed(502, U * 2)).toBe(true);
  });

  it('중간에 응답이 오거나 다른 실패면 처음부터 다시 센다', () => {
    const g = new SessionLinkGrace();
    g.onSendFailed(502, 0);
    g.onOk();
    expect(g.onSendFailed(502, U)).toBe(false);
    g.onSkip('NO_POSE', U + 1);
    expect(g.onSendFailed(502, U * 2)).toBe(false);
    expect(g.onSendFailed(undefined, U * 2 + 1)).toBe(false);
    expect(g.onSendFailed(502, U * 3 + 1)).toBe(false);
  });

  it('망 끊김·시간 초과·429 로는 부르지 않는다', () => {
    const g = new SessionLinkGrace();
    for (const s of [undefined, 429, 500, 503, 504]) {
      expect(g.onSendFailed(s, 0)).toBe(false);
      expect(g.onSendFailed(s, U * 5)).toBe(false);
    }
  });
});
