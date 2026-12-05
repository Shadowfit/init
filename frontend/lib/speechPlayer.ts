import * as Speech from 'expo-speech';

/**
 * 음성 안내 발화 — expo-speech 를 감싼다. 무엇을 언제 말할지는 utils/speech.ts 가 정하고, 여기는 «말한다» 만 한다.
 *
 * <b>새 안내가 오면 하던 말을 끊는다.</b> 운동 중 안내는 최신 것만 의미가 있다 — «3회» 를 다 말하기 전에 4회째가
 * 끝났으면 «3회» 는 이미 틀린 정보다. 줄을 세우면 실제 동작보다 점점 늦어진다.
 *
 * <b>말이 안 나와도 운동을 막지 않는다.</b> 발화 실패는 전부 삼킨다 — 비프음·화면 문구·진동이 같은 안내를 한다.
 */

export function speak(text: string, rate: number): void {
  try {
    Speech.stop().catch(() => {});
    Speech.speak(text, { language: 'ko-KR', rate });
  } catch {
    // 발화 실패는 무시한다(위 머리말).
  }
}

/** 하던 말을 멈춘다 — 운동을 끝내거나 화면을 떠날 때. */
export function stopSpeaking(): void {
  try {
    Speech.stop().catch(() => {});
  } catch {
    // 이미 멈췄으면 무시
  }
}
