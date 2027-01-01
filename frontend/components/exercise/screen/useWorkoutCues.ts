import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useAuthStore } from '@/stores/authStore';
import { queryClient, queryKeys, STALE } from '@/lib/queryClient';
import { preferenceService } from '@/services/preferenceService';
import { initBeeps, playBeep, releaseBeeps } from '@/lib/beepPlayer';
import { createBeepGate, decideBeep, shouldNoticeOnReadiness, type BeepKind } from '@/utils/beep';
import { speak, stopSpeaking } from '@/lib/speechPlayer';
import { createSpeechGate, decideSpeech, speechForResponse, speechRate } from '@/utils/speech';
import type { SpeechLevel } from '@/utils/speechQueue';
import { FEEDBACK_TYPE_LABEL, type FeedbackTemplate } from '@/types/feedback';
import type { ReadinessTone } from '@/components/exercise/ReadinessBanner';
import type { SyncThresholds } from '@/constants/sync';
import type { ExerciseKind } from './exerciseType';
import { positionOf, setEndSpeech, type SetPlan } from '@/utils/workoutSets';

/** 횟수를 세지 못하게 된 이유와 그때 하는 말(#1499, 2026-12-30 사용자 결정). 문장은 Claude 선택(사용자 미확정). */
const OUTAGE_SPEECH = {
  offline: '인터넷 연결이 끊겼어요. 횟수 세기를 잠시 멈췄어요',
  camera: '카메라 영상을 가져오지 못했어요. 휴대폰을 확인해주세요',
  // 인터넷은 있는데 AI 서버가 답하지 않는다
  server: '연결이 불안정해요. 횟수 세기를 잠시 멈췄어요',
};
export type Outage = keyof typeof OUTAGE_SPEECH;
/** 이만큼(ms) 이어져야 말한다. 잠깐 끊겼다 붙을 때마다 말하면 운동을 방해한다. Claude 선택(사용자 미확정). */
const OUTAGE_SPEAK_AFTER_MS = 2000;

type Args = {
  isRecording: boolean;
  kind: ExerciseKind;
  syncRate: number;
  thresholds: SyncThresholds;
  readinessTone: ReadinessTone;
  /** 페르소나 멘트(자세 결함 cue 를 말할 문장) — 세션 시작 때 채워진다(useWorkoutSession) */
  feedbackTemplatesRef: RefObject<FeedbackTemplate[]>;
  /** 세트 목표 — 있으면 횟수를 세트 안의 번호로 말하고, 세트를 채운 회차에 휴식을 알린다 */
  setPlan: SetPlan | null;
  restSec: number;
  /** 쉬는 중에는 자세 안내를 소리로 내지 않는다 — 앉거나 화면 밖으로 나가도 된다. 화면(RestCard)에는 그대로 나온다 */
  resting: boolean;
  /** 운동 중 횟수를 세지 못하는 상태. 화면을 떠났거나 종료를 기다리는 중이면 null */
  outage: Outage | null;
};

/**
 * ── 소리·진동 안내: 효과음(비프) + 음성(TTS) + 싱크로율 진동 ───────────────────────
 * 비프음은 utils/beep.ts → lib/beepPlayer.ts, 음성은 utils/speech.ts → lib/speechPlayer.ts.
 * 마이페이지의 «소리 안내»(서버 ttsEnabled)가 꺼져 있으면 둘 다 내지 않는다. 진동·화면 문구는 그대로다.
 * 음성 속도는 서버 ttsSpeed.
 *
 * 돌려주는 beep·say 는 렌더마다 같은 함수다 — 좌표 루프(usePoseFrameStream)의 effect 의존성에 넣어도 루프가 다시 시작되지 않는다.
 */
export function useWorkoutCues({ isRecording, kind, syncRate, thresholds, readinessTone, feedbackTemplatesRef, setPlan, restSec, resting, outage }: Args) {
  const user = useAuthStore((s) => s.user);
  const beepEnabledRef = useRef(true);
  const speechRateRef = useRef(1.0);
  const beepGateRef = useRef(createBeepGate());
  const speechGateRef = useRef(createSpeechGate());
  // 직전 인정 회차가 얕았는가(#256) — 얕은 회차가 이어지면 첫 회에만 말한다.
  const prevRepShallowRef = useRef(false);
  // 직전 인정 회차의 자세 결함 — 같은 결함이 이어질 때도 첫 회에만 말한다.
  const prevRepDefectRef = useRef<string | null>(null);
  const prevToneRef = useRef<ReadinessTone | null>(null);
  // say 는 렌더마다 같은 함수여야 해서(아래) 세트 값은 ref 로 읽는다.
  const setsRef = useRef({ setPlan, restSec, resting });
  setsRef.current = { setPlan, restSec, resting };

  // 플레이어를 미리 만들어 둔다(울릴 때 만들면 첫 소리가 늦다). 화면을 떠나면 하던 말도 멈춘다.
  useEffect(() => {
    void initBeeps();
    return () => {
      releaseBeeps();
      stopSpeaking();
    };
  }, []);

  // 설정은 화면이 보일 때마다 확인한다 — 마이페이지에서 방금 바꾼 값이 캐시에 있으므로 서버까지 가지 않는다.
  // 조회 실패 시 켜진 채로 둔다(백엔드 기본값이 ttsEnabled=true).
  useFocusEffect(
    useCallback(() => {
      const email = user?.email;
      if (!email) return;
      queryClient
        .fetchQuery({
          queryKey: queryKeys.tts(email),
          queryFn: () => preferenceService.getTts().then((res) => res.data),
          staleTime: STALE.profile,
        })
        .then((pref) => {
          beepEnabledRef.current = pref.ttsEnabled;
          speechRateRef.current = speechRate(pref.ttsSpeed);
        })
        .catch(() => {});
    }, [user?.email]),
  );

  const beep = useCallback((kind: BeepKind) => {
    if (kind === 'warning' && setsRef.current.resting) return;
    const decision = decideBeep(beepGateRef.current, kind, Date.now(), beepEnabledRef.current);
    beepGateRef.current = decision.gate;
    if (decision.play) playBeep(kind);
  }, []);

  // AI 응답 한 건 → 말할 것이 있으면 말한다(같은 안내는 4초 안에 되풀이하지 않는다).
  const say = useCallback((r: Parameters<typeof speechForResponse>[0]) => {
    if (r.rep_completed !== true && setsRef.current.resting) return;
    // «조금 더 앉아보세요» 를 매 회 들으면 잔소리가 된다 — 얕은 회차가 이어지면 첫 회에만 붙이고, 깊게 앉았다가 다시
    // 얕아지면 또 말한다. 화면 토스트에는 매번 나온다.
    // 자세 결함(허리 숙임)도 같은 규칙이다.
    let spoken = r;
    if (r.rep_completed === true) {
      const defect = r.feedback_type ?? null;
      spoken = {
        ...r,
        go_deeper: r.go_deeper === true && !prevRepShallowRef.current,
        feedback_type: defect === prevRepDefectRef.current ? null : defect,
      };
      prevRepShallowRef.current = r.go_deeper === true;
      prevRepDefectRef.current = defect;
    }
    const { setPlan: plan, restSec: rest } = setsRef.current;
    const total = r.rep_completed === true ? r.rep_count : null;
    if (plan != null && total != null && total > 0) spoken = { ...spoken, rep_count: positionOf(plan, total).repInSet };
    const cue = speechForResponse(spoken, feedbackTemplatesRef.current, FEEDBACK_TYPE_LABEL);
    if (!cue) return;
    if (plan != null && total != null) {
      // 새 횟수는 하던 말을 끊으므로(utils/speechQueue.ts) 세트 안내는 횟수와 한 문장으로 말한다.
      const end = setEndSpeech(plan, total, rest);
      if (end) cue.text = `${cue.text}. ${end}`;
      // 같은 번호가 세트마다 나온다 — 쿨다운은 총 횟수로 가른다.
      cue.key = `rep:${total}`;
    }
    const decision = decideSpeech(speechGateRef.current, cue.key, Date.now(), beepEnabledRef.current);
    speechGateRef.current = decision.gate;
    if (!decision.speak) return;
    if (r.rep_completed === true) speak(cue.text, speechRateRef.current);
    else speak(cue.text, speechRateRef.current, 'guide');
  }, [feedbackTemplatesRef]);

  /** AI 응답과 상관없는 안내(휴식 끝, 카메라 위치, 멈춤). 소리 안내를 꺼 두면 말하지 않는다. */
  const announce = useCallback((text: string, level: SpeechLevel = 'count') => {
    if (beepEnabledRef.current) speak(text, speechRateRef.current, level);
  }, []);

  // 운동을 시작할 때마다 쿨다운 이력과 «직전 준비 상태» 를 비운다(이전 운동의 이력이 새 운동의 첫 소리를 막지 않게).
  // 운동이 끝나면 하던 말을 멈춘다 — 리포트 화면에서 «3회» 가 늦게 들리지 않게.
  useEffect(() => {
    if (isRecording) {
      beepGateRef.current = createBeepGate();
      speechGateRef.current = createSpeechGate();
      prevRepShallowRef.current = false;
      prevRepDefectRef.current = null;
      prevToneRef.current = null;
    } else {
      stopSpeaking();
    }
  }, [isRecording]);

  // 운동 중 «전신이 안 보여요» 로 막 바뀐 순간에 한 번만(이어지는 동안 반복하지 않는다).
  useEffect(() => {
    if (!resting && shouldNoticeOnReadiness(prevToneRef.current, readinessTone, isRecording)) beep('notice');
    prevToneRef.current = readinessTone;
  }, [readinessTone, isRecording, resting, beep]);

  // 막 끊긴 때 한 번만 말한다(이어지는 동안 반복하지 않는다). 쉬는 중에도 말한다 — 모르면 다음 세트를 헛한다.
  useEffect(() => {
    if (!outage) return;
    const t = setTimeout(() => announce(OUTAGE_SPEECH[outage], 'stop'), OUTAGE_SPEAK_AFTER_MS);
    return () => clearTimeout(t);
  }, [outage, announce]);

  // 싱크로율이 위험 기준(warn) 아래로 떨어지면 진동 — 화면을 보지 않아도 알 수 있게.
  // 싱크로율은 반복 1회가 끝날 때 갱신되므로(AI 가 rep 단위로 채점) 진동도 반복마다 한 번이다.
  // 0 은 «아직 측정 전» 이라 진동하지 않는다. 런지·푸시업은 횟수만 세는 종목이라 싱크로율이 없다.
  const prevSyncRef = useRef(syncRate);
  useEffect(() => {
    const prev = prevSyncRef.current;
    prevSyncRef.current = syncRate;
    if (!isRecording || kind !== 'squat' || syncRate <= 0 || syncRate === prev || Platform.OS === 'web') return;
    if (syncRate < thresholds.warn) {
      // 위험 구간에 처음 들어오면 경고 진동, 계속 머물면 약한 진동
      if (prev >= thresholds.warn || prev <= 0) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  }, [syncRate, isRecording, kind, thresholds]);

  return { beep, say, announce };
}
