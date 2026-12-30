/**
 * 세션마다 «몇 장을 만들어 몇 장을 일부러 버렸나» 를 센다 (#1454). 종료 요청에 실어, 서버가 AI 가 받은 수와 비교한다.
 *
 * 앱을 껐다 켜면 숫자가 사라진다. 그때는 null 을 주고 서버는 «모름» 으로 둔다 — 덜 센 숫자를 보내면 잃은 것이 가려진다.
 * 결정: docs/decisions/session-delivery-counts.md
 */
export type FrameCounts = { framesMade: number; framesDiscarded: number; framesUncertain: number };

let current: ({ sessionId: number; inFlight: number } & FrameCounts) | null = null;

const of = (sessionId: number | null) => (current?.sessionId === sessionId ? current : null);

export const frameCounts = {
  /** 이 앱이 세션을 «시작» 했을 때만 부른다. 이어받은 세션은 앞부분을 모르므로 세지 않는다. */
  start(sessionId: number) {
    current = { sessionId, framesMade: 0, framesDiscarded: 0, framesUncertain: 0, inFlight: 0 };
  },
  made(sessionId: number) {
    const c = of(sessionId);
    if (c) c.framesMade += 1;
  },
  /** 보내지 않기로 한 것(일시정지·종료 때 남은 것), 또는 AI 가 아직 세션을 몰라 받지 않은 것. */
  discarded(sessionId: number | null, frames: number) {
    const c = of(sessionId);
    if (c) c.framesDiscarded += frames;
  },
  sending(sessionId: number, frames: number) {
    const c = of(sessionId);
    if (c) c.inFlight = frames;
  },
  /** 답을 받았거나 포기했다. `uncertain` 은 멈추는 바람에 닿았는지 확인하지 못한 경우다. */
  settled(sessionId: number, frames: number, uncertain: boolean) {
    const c = of(sessionId);
    if (!c) return;
    c.inFlight = 0;
    if (uncertain) c.framesUncertain += frames;
  },
  snapshot(sessionId: number): FrameCounts | null {
    const c = of(sessionId);
    if (!c) return null;
    return {
      framesMade: c.framesMade,
      framesDiscarded: c.framesDiscarded,
      framesUncertain: c.framesUncertain + c.inFlight,
    };
  },
};
