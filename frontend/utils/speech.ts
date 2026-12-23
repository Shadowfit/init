/**
 * 운동 중 음성 안내(TTS) — «무엇을 말할지, 말해도 되는지» 만 정한다. React Native 를 import 하지 않는 순수 함수라
 * node 로 바로 시험된다(`node utils/speech.test.cjs`). 실제 발화는 lib/speechPlayer.ts(expo-speech).
 *
 * 비프음(utils/beep.ts)과 나눠 맡는다. 비프음은 «지금 뭔가 있다» 를 바로 알리고, 음성은 «무엇인지» 를 말한다 —
 * 화면을 보지 않고도 교정할 수 있게 하는 것이 이 앱의 차별점이다(docs/tasks/37 1-4, 유스케이스 B-04).
 *
 * 무엇을 말하나 (AI `/pose` 응답 한 건 기준):
 *   rep 인정        «3회»                    — AI 문구(«스쿼트 깊이를 확인하고 1회 기록했어요.»)는 매 회 듣기엔 길다
 *   얕은 rep 인정   «3회. 조금 더 앉아보세요» — 싱크로율이 깎인 가장 큰 이유가 깊이일 때(AI go_deeper, #256)
 *   rep 미인정      AI 문구 그대로            — «왜 안 셌는지» 가 핵심이라 줄이지 않는다
 *   자세 결함 cue   피드백 템플릿 문장         — 세션 시작 때 받은 GET /exercises/{id}/feedback-templates.
 *                                             템플릿이 없으면 화면 라벨(FEEDBACK_TYPE_LABEL)로 대신한다
 * 지금 AI 응답에는 feedback_type 이 실리지 않는다(types/pose.ts). 실리기 시작하면 코드 변경 없이 말한다.
 */

export interface SpeechCue {
  /** 같은 안내인지 가르는 키 — 쿨다운 단위. */
  key: string;
  text: string;
}

/** 얕게 앉은 회차에 덧붙이는 말(#256). 화면 토스트(lib/devicePose/events.ts)도 같은 문구를 쓴다. */
export const GO_DEEPER_TEXT = '조금 더 앉아보세요';

/** 같은 키를 다시 말하기까지의 최소 간격(ms). 유스케이스 B-04 ④ «같은 cue 4초 내 반복 시 발화 억제». */
export const SPEECH_COOLDOWN_MS = 4000;

export interface SpeechGate {
  /** 키별로 마지막에 «실제로 말한» 시각(ms). */
  lastByKey: Record<string, number>;
}

export function createSpeechGate(): SpeechGate {
  return { lastByKey: {} };
}

/**
 * 지금 말해도 되는가. 입력 상태를 바꾸지 않고 새 상태를 돌려준다.
 * 막힌 요청은 상태를 갱신하지 않는다 — 안 그러면 프레임마다 반복되는 같은 cue 가 쿨다운을 계속 연장해 영영 못 말한다.
 */
export function decideSpeech(
  gate: SpeechGate,
  key: string,
  now: number,
  enabled: boolean,
): { speak: boolean; gate: SpeechGate } {
  if (!enabled) return { speak: false, gate };
  const last = gate.lastByKey[key];
  if (last != null && now - last < SPEECH_COOLDOWN_MS) return { speak: false, gate };
  return { speak: true, gate: { lastByKey: { ...gate.lastByKey, [key]: now } } };
}

/** AI 분석 응답(`/pose`) 중 음성에 쓰는 필드. */
export interface SpeechResponse {
  message?: string | null;
  rep_completed?: boolean | null;
  rep_count?: number | null;
  feedback_type?: string | null;
  go_deeper?: boolean | null;
}

export interface SpeechTemplate {
  feedbackType: string;
  message: string;
}

/**
 * 응답 한 건이 무엇을 말해야 하는가. 없으면 null.
 * 우선순위는 화면 토스트(exercise.tsx)와 같다 — message(rep 단위)가 있으면 그것, 없을 때만 feedback_type.
 */
export function speechForResponse(
  r: SpeechResponse,
  templates: readonly SpeechTemplate[],
  labels: Readonly<Record<string, string>>,
): SpeechCue | null {
  const message = r.message?.trim();
  if (message) {
    if (r.rep_completed === true) {
      // 횟수를 모르면 AI 문구로 대신한다. 키에 횟수를 넣어 «3회» 다음 «4회» 가 쿨다운에 막히지 않게 한다.
      if (r.rep_count != null && r.rep_count > 0) {
        const count = `${r.rep_count}회`;
        return { key: `rep:${r.rep_count}`, text: r.go_deeper ? `${count}. ${GO_DEEPER_TEXT}` : count };
      }
      return { key: `msg:${message}`, text: message };
    }
    return { key: `msg:${message}`, text: message };
  }
  const type = r.feedback_type;
  if (type) {
    const text = templates.find((t) => t.feedbackType === type)?.message?.trim() || labels[type];
    if (text) return { key: `cue:${type}`, text };
  }
  return null;
}

/** 서버 ttsSpeed(0.5~2.0, 기본 1.0)를 expo-speech rate 로. 범위 밖·숫자 아님은 잘라내거나 기본값으로. */
export function speechRate(ttsSpeed: number | null | undefined): number {
  if (typeof ttsSpeed !== 'number' || !Number.isFinite(ttsSpeed)) return 1.0;
  return Math.min(2.0, Math.max(0.5, ttsSpeed));
}
