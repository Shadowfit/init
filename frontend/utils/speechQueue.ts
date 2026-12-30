/**
 * 운동 중 말이 겹칠 때의 순서(#1499) — 표와 이유는 docs/39-workout-cue-priority.md. React Native 를 import 하지 않아
 * node 로 바로 시험된다(`node utils/speechQueue.test.cjs`). 무엇을 말할지는 utils/speech.ts, 실제 발화는 lib/speechPlayer.ts.
 *
 *   stop   운동이 멈췄거나 시작·종료하지 못했다   하던 말을 끊는다
 *   count  횟수(이유·세트 끝 포함), 휴식 끝       count·guide 를 끊는다. stop 이 나오는 중이면 버린다 — 늦은 횟수는 틀린 정보다
 *   guide  세지 않은 이유, 다시 준비하라는 안내    guide 만 끊는다. 더 급한 말이 나오는 중이면 한 개만 기다렸다가 말한다
 */
export type SpeechLevel = 'stop' | 'count' | 'guide';

const RANK: Record<SpeechLevel, number> = { stop: 2, count: 1, guide: 0 };

/** 기다리던 안내를 버리는 시간(ms). 이보다 늦으면 이미 다음 회차를 하는 중이다. Claude 선택(사용자 미확정). */
export const GUIDE_WAIT_MS = 3000;

/** 끝났다는 신호가 오지 않는 기기에서 «끝났다» 고 볼 시간(ms). 넉넉히 잡는다 — 짧으면 하던 말을 끊는다. */
export function speechTimeoutMs(text: string, rate: number): number {
  return 1500 + (text.length * 250) / rate;
}

type Deps = {
  /** 하던 말을 끊고 말한다. 끝나거나 실패하면 onEnd 를 부른다. */
  play: (text: string, rate: number, onEnd: () => void) => void;
  now: () => number;
  /** ms 뒤에 부른다. 돌려준 함수를 부르면 취소한다. */
  later: (fn: () => void, ms: number) => () => void;
};

export function createSpeechQueue({ play, now, later }: Deps) {
  let current: { level: SpeechLevel } | null = null;
  let waiting: { text: string; rate: number; at: number } | null = null;
  let cancelTimeout = () => {};

  const start = (text: string, rate: number, level: SpeechLevel) => {
    cancelTimeout();
    const mine = { level };
    current = mine;
    const end = () => {
      // 끊긴 말의 «끝났다» 가 늦게 와도 지금 하는 말에는 영향이 없다.
      if (current !== mine) return;
      cancelTimeout();
      current = null;
      const next = waiting;
      waiting = null;
      if (next && now() - next.at <= GUIDE_WAIT_MS) start(next.text, next.rate, 'guide');
    };
    cancelTimeout = later(end, speechTimeoutMs(text, rate));
    play(text, rate, end);
  };

  return {
    say(text: string, rate: number, level: SpeechLevel) {
      if (current && RANK[level] < RANK[current.level]) {
        if (level === 'guide') waiting = { text, rate, at: now() };
        return;
      }
      // 새 횟수나 멈춤이 나왔으면 기다리던 안내는 지난 회차 이야기다.
      waiting = null;
      start(text, rate, level);
    },
    /** 하던 말과 기다리던 말을 모두 잊는다 — 소리를 멈추는 것은 부르는 쪽이 한다. */
    clear() {
      cancelTimeout();
      current = null;
      waiting = null;
    },
  };
}
