import * as Speech from 'expo-speech';
import { createSpeechQueue, type SpeechLevel } from '@/utils/speechQueue';

/**
 * 음성 안내 발화 — expo-speech 를 감싼다. 무엇을 언제 말할지는 utils/speech.ts, 겹칠 때의 순서는 utils/speechQueue.ts 가
 * 정하고, 여기는 «말한다» 만 한다.
 *
 * <b>새 횟수가 오면 하던 말을 끊는다.</b> «3회» 를 다 말하기 전에 4회째가 끝났으면 «3회» 는 이미 틀린 정보다.
 * 줄을 세우면 실제 동작보다 점점 늦어진다. 덜 급한 자세 안내만 횟수가 끝나기를 잠깐 기다린다.
 *
 * <b>말이 안 나와도 운동을 막지 않는다.</b> 발화 실패는 전부 삼킨다 — 비프음·화면 문구·진동이 같은 안내를 한다.
 */

const queue = createSpeechQueue({
  play: (text, rate, onEnd) => {
    try {
      Speech.stop().catch(() => {});
      Speech.speak(text, { language: 'ko-KR', rate, onDone: onEnd, onStopped: onEnd, onError: onEnd });
    } catch {
      onEnd();
    }
  },
  now: Date.now,
  later: (fn, ms) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
});

export function speak(text: string, rate: number, level: SpeechLevel = 'count'): void {
  queue.say(text, rate, level);
}

/** 하던 말을 멈춘다 — 운동을 끝내거나 화면을 떠날 때. */
export function stopSpeaking(): void {
  queue.clear();
  try {
    Speech.stop().catch(() => {});
  } catch {
    // 이미 멈췄으면 무시
  }
}
