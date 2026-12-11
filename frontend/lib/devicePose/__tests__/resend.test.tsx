import { RESEND_BUDGET_MS, isResendable, sendWithResend } from '../resend';

function fakeClock() {
  let t = 0;
  return {
    now: () => t,
    sleep: async (ms: number) => { t += ms; },
    advance: (ms: number) => { t += ms; },
  };
}

const netErr = () => Object.assign(new Error('Network Error'), { response: undefined });
const httpErr = (status: number) => Object.assign(new Error(`HTTP ${status}`), { response: { status } });

describe('isResendable', () => {
  it('응답 없음·5xx·429 는 다시 보내고, 4xx 는 안 보낸다', () => {
    expect(isResendable(netErr())).toBe(true);
    expect(isResendable(httpErr(502))).toBe(true);
    expect(isResendable(httpErr(503))).toBe(true);
    expect(isResendable(httpErr(429))).toBe(true);
    expect(isResendable(httpErr(400))).toBe(false);
    expect(isResendable(httpErr(413))).toBe(false);
    expect(isResendable(httpErr(422))).toBe(false);
  });
});

describe('sendWithResend', () => {
  it('한 번에 되면 그대로 돌려준다', async () => {
    const clock = fakeClock();
    const send = jest.fn().mockResolvedValue('ok');
    const r = await sendWithResend(send, { ...clock, stillWanted: () => true });
    expect(r).toEqual({ ok: true, value: 'ok', attempts: 1 });
  });

  it('망이 잠깐 끊기면 같은 묶음을 다시 보내 성공한다', async () => {
    const clock = fakeClock();
    const send = jest.fn().mockRejectedValueOnce(netErr()).mockRejectedValueOnce(httpErr(503)).mockResolvedValue('ok');
    const r = await sendWithResend(send, { ...clock, stillWanted: () => true });
    expect(r).toEqual({ ok: true, value: 'ok', attempts: 3 });
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('최대 세 번까지만 보낸다', async () => {
    const clock = fakeClock();
    const send = jest.fn().mockRejectedValue(netErr());
    const r = await sendWithResend(send, { ...clock, stillWanted: () => true });
    expect(r.ok).toBe(false);
    expect(r.attempts).toBe(3);
  });

  it('4xx 는 다시 보내지 않는다', async () => {
    const clock = fakeClock();
    const send = jest.fn().mockRejectedValue(httpErr(422));
    const r = await sendWithResend(send, { ...clock, stillWanted: () => true });
    expect(r).toMatchObject({ ok: false, attempts: 1 });
  });

  it('타임아웃처럼 오래 걸린 실패는 예산을 넘었으니 다시 보내지 않는다', async () => {
    const clock = fakeClock();
    const send = jest.fn().mockImplementation(async () => {
      clock.advance(8000);
      throw netErr();
    });
    const r = await sendWithResend(send, { ...clock, stillWanted: () => true });
    expect(r).toMatchObject({ ok: false, attempts: 1 });
  });

  it('예산 안에서만 다시 보낸다', async () => {
    const clock = fakeClock();
    const send = jest.fn().mockImplementation(async () => {
      clock.advance(RESEND_BUDGET_MS - 300);
      throw netErr();
    });
    const r = await sendWithResend(send, { ...clock, stillWanted: () => true });
    // 첫 실패(1700) 뒤 250ms 쉬어도 예산 안(1950) → 두 번째 시도, 그 뒤엔 이미 넘었다.
    expect(r).toMatchObject({ ok: false, attempts: 2 });
  });

  it('세션이 끝나면 더 보내지 않는다', async () => {
    const clock = fakeClock();
    let wanted = true;
    const send = jest.fn().mockImplementation(async () => {
      wanted = false;
      throw netErr();
    });
    const r = await sendWithResend(send, { ...clock, stillWanted: () => wanted });
    expect(r).toMatchObject({ ok: false, attempts: 1 });
  });

  it('쉬는 사이 세션이 끝나도 더 보내지 않는다', async () => {
    let t = 0;
    let wanted = true;
    const send = jest.fn().mockRejectedValue(netErr());
    const r = await sendWithResend(send, {
      now: () => t,
      sleep: async (ms) => { t += ms; wanted = false; },
      stillWanted: () => wanted,
    });
    expect(r).toMatchObject({ ok: false, attempts: 1 });
  });
});
