import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { devWarn } from '@/utils/devLog';
import { aiService } from '@/services/aiService';
import { motionRecorder } from '@/lib/motion/recorder';
import { beepKindForResponse, type BeepKind } from '@/utils/beep';
import type { speechForResponse } from '@/utils/speech';
import { FrameBatcher } from '@/lib/devicePose/batcher';
import { frameCounts } from '@/lib/devicePose/frameCounts';
import { sendWithResend } from '@/lib/devicePose/resend';
import { cueForEvent, toDeviceFrame } from '@/lib/devicePose/events';
import { POSE_MODELS, type PoseModelVariant } from '@/lib/devicePose/model';
import { selectTarget, type Torso } from '@/lib/devicePose/selectTarget';
import type { PoseErrorEvent, PoseFrameEvent } from '@/modules/pose-camera';
import type { DeviceFrame, PoseFramesResponse } from '@/types/pose';
import { exerciseTypeOf } from './exerciseType';
import type { LiveAnalysisActions } from './useLiveAnalysis';
import { SessionLinkGrace } from '@/lib/sessionLinkGrace';
import { LOWER_BODY, PUSH_UP_JOINTS, lowVisibilityCause } from '@/lib/visibilityCause';

type Args = {
  enabled: boolean;
  modelVariant: PoseModelVariant;
  exerciseId: number;
  busy: boolean;
  isRecording: boolean;
  setIsRecording: (v: boolean) => void;
  sessionId: number | null;
  sessionNonce: string | null;
  aiWorkerIndex: number | null;
  isForeground: boolean;
  isScreenFocused: boolean;
  offline: boolean;
  live: LiveAnalysisActions;
  beep: (kind: BeepKind) => void;
  say: (r: Parameters<typeof speechForResponse>[0]) => void;
  /** «세션 없음» 이 이어질 때 재부착을 한 번 부른다(useWorkoutSession.relink). */
  relink: () => void;
  /** 재부착을 해도 안 풀려 운동을 멈췄다 — 사용자는 폰에서 떨어져 있으므로 알림창이 아니라 화면 안에 알린다(#1494). */
  onLinkLost: (message: string) => void;
};

/** 묶음 하나를 보낼 세션 — 보내기 직전에 확인한 값이다(보내는 동안 세션이 바뀌면 generation 이 다르다). */
type SendTarget = { sessionId: number; sessionNonce: string; aiWorkerIndex: number | null; generation: number };


/**
 * ── 좌표 묶음 전송 (온디바이스 설계 2단계) ─────────────────────
 * 유일한 프레임 경로다(사진 루프 usePoseStream 은 2026-12-20 삭제). 카메라 뷰(PoseCameraView)가 프레임마다 올리는 관절 좌표를 받아
 * 한 사람을 고르고(selectTarget), 묶어서(FrameBatcher) `/pose/frames` 로 보낸 뒤, 응답의 사건을 순서대로 재생한다.
 * 화면 상태·소리·음성·진동 규칙은 사진 경로 시절과 같다(cueForEvent 가 그때 응답 모양으로 바꿔 규칙을 그대로 쓴다).
 *
 * 돌려주는 onPose·onPoseError 를 PoseCameraView 에 그대로 넘긴다.
 */
export function usePoseFrameStream({
  enabled, modelVariant, exerciseId, busy, isRecording, setIsRecording, sessionId, sessionNonce, aiWorkerIndex,
  isForeground, isScreenFocused, offline, live, beep, say, relink, onLinkLost,
}: Args) {
  const exerciseType = exerciseTypeOf(exerciseId);
  const running =
    enabled && !busy && isRecording && sessionId != null && sessionNonce != null &&
    isForeground && isScreenFocused && !offline && exerciseType != null;

  const batcher = useRef(new FrameBatcher());
  const target = useRef<Torso | null>(null);
  const inFlight = useRef(false);
  // 다시 보내도 끝내 못 보낸 프레임 수(진단용, #643). 서버는 1초 넘는 빈 구간만 센다 — 그보다 작은 유실은 여기서만 보인다.
  const lostFrames = useRef(0);
  const lastRepCount = useRef<number | null>(null);
  /** 가장 최근에 보낸 프레임의 관절 좌표 — LOW_VISIBILITY 원인을 가를 때 쓴다(#596) */
  const lastLandmarks = useRef<DeviceFrame['lm']>(null);
  // 시작 직후 «세션 없음» 은 AI 배정이 아직 안 끝난 것일 수 있다 — 몇 초 기다리고, 안 풀리면 재부착한다(lib/sessionLinkGrace.ts).
  const linkGrace = useRef(new SessionLinkGrace());
  // 프레임 콜백은 네이티브가 부른다 — 최신 값을 ref 로 읽는다(콜백을 다시 만들면 뷰에 새 prop 이 내려간다).
  const ctx = useRef({ running, sessionId, sessionNonce, aiWorkerIndex, generation: 0 });
  ctx.current.running = running;
  ctx.current.sessionId = sessionId;
  ctx.current.sessionNonce = sessionNonce;
  ctx.current.aiWorkerIndex = aiWorkerIndex;

  const apply = useCallback((r: PoseFramesResponse) => {
    if (!r.success) {
      const verdict = linkGrace.current.onSkip(r.skip_reason, Date.now());
      if (verdict === 'relink') relink();
      if (verdict === 'stop') {
        ctx.current.running = false;
        setIsRecording(false);
        onLinkLost(r.message ?? '운동이 끝났거나 서버가 다시 시작됐어요. 다시 시작해주세요.');
      }
      return;
    }
    linkGrace.current.onOk();
    live.setGotResponse(true);
    live.setAiError(false);
    if (r.lunge) live.setLunge(r.lunge);
    if (r.squat) live.setSquat(r.squat);
    // 묶음 전체가 판정에 못 들어갔으면 마지막 이유를 배너에 올린다(RATE_LIMITED 는 «안 보임» 이 아니라 뺀다).
    const lastSkip = r.skipped.length > 0 ? r.skipped[r.skipped.length - 1].reason : null;
    if (r.accepted === 0 && lastSkip && lastSkip !== 'RATE_LIMITED') {
      live.setLastSkip(lastSkip);
      // 폰 방식은 관절 좌표가 기기에 있다 — 가장 최근 프레임으로 «화면 밖 / 흐릿함» 을 가른다(#596)
      live.setVisibilityCause(lastSkip === 'LOW_VISIBILITY' ? lowVisibilityCause(lastLandmarks.current, exerciseType === 'push_up' ? PUSH_UP_JOINTS : LOWER_BODY) : null);
    }
    else if (r.accepted > 0) live.setLastSkip(null);
    if (r.sync_rate != null) live.setSyncRate(Math.round(r.sync_rate));

    for (const ev of r.events) {
      const cue = cueForEvent(ev);
      if (cue.message) {
        live.setCoachingNotice({ message: cue.message, success: cue.rep_completed === true });
        live.setLastFeedback(null);
      }
      const kind = beepKindForResponse(cue);
      if (kind) beep(kind);
      say(cue);
      if (ev.type === 'REJECTED' && Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
    }
    if (r.rep_count != null) {
      live.setRepCount(r.rep_count);
      lastRepCount.current = r.rep_count;
    }
    if (r.rejected_count != null) live.setRejectedCount(r.rejected_count);
  }, [live, beep, say, setIsRecording, relink, onLinkLost]);

  const sendBatch = useCallback(async (c: SendTarget, batch: NonNullable<ReturnType<FrameBatcher['take']>>) => {
    const generation = c.generation;
    const stillWanted = () => generation === ctx.current.generation && ctx.current.running;
    // 실패하면 이 묶음부터 다시 보낸다(#643, lib/devicePose/resend.ts) — 한 번에 한 묶음씩 보내므로 다음 묶음은 아직 안 나갔고,
    // 이미 처리된 묶음이면 서버가 촬영 시각으로 전부 건너뛴다(두 번 세지 않는다).
    frameCounts.sending(c.sessionId, batch.frames.length);
    const result = await sendWithResend(
      () => aiService.detectPoseFrames(
        {
          session_id: c.sessionId,
          session_nonce: c.sessionNonce,
          source: 'device',
          pose_model: POSE_MODELS[modelVariant].serverName,
          image_aspect_ratio: batch.aspect,
          frames: batch.frames,
        },
        c.aiWorkerIndex,
      ),
      { now: Date.now, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), stillWanted },
    );
    frameCounts.settled(c.sessionId, batch.frames.length, !result.ok && !stillWanted());
    if (result.ok) {
      if (!result.value.data.success) frameCounts.discarded(c.sessionId, batch.frames.length);
      // 그새 세션이 끝났거나 바뀌었으면 옛 응답은 버린다.
      if (stillWanted()) apply(result.value.data);
      return;
    }
    const e = result.error as { response?: { status?: number }; message?: string };
    if (generation === ctx.current.generation) {
      live.setAiError(true);
      lostFrames.current += batch.frames.length;
      if (linkGrace.current.onSendFailed(e?.response?.status, Date.now())) relink();
    }
    devWarn('[ai pose/frames] status=', e?.response?.status, e?.message,
      `attempts=${result.attempts} lost=${lostFrames.current}`);
  }, [apply, live, modelVariant, relink]);

  // 한 번에 한 묶음씩 보내고, 그 사이 쌓인 게 있으면 이어서 보낸다(자기 자신을 다시 부르지 않고 돈다 — useCallback 안에서
  // 만드는 중인 자기 자신을 부르면 그 렌더의 함수에 묶인다).
  const pump = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      while (true) {
        const c = ctx.current;
        if (!c.running || c.sessionId == null || c.sessionNonce == null) return;
        const batch = batcher.current.take(Date.now());
        if (!batch) return;
        await sendBatch({ sessionId: c.sessionId, sessionNonce: c.sessionNonce, aiWorkerIndex: c.aiWorkerIndex, generation: c.generation }, batch);
      }
    } finally {
      inFlight.current = false;
    }
  }, [sendBatch]);

  // 세션이 멈추거나 바뀌면 쌓인 프레임·고른 사람을 버린다(다음 세션으로 넘어가지 않게).
  useEffect(() => {
    if (running) return;
    ctx.current.generation += 1;
    frameCounts.discarded(sessionId, batcher.current.size);
    batcher.current.clear();
    lostFrames.current = 0;
    target.current = null;
    lastRepCount.current = null;
    linkGrace.current.reset();
  }, [running, sessionId]);

  // 묵은 묶음 내보내기 — 프레임이 끊겨도(사람 사라짐 아님, 카메라 멈춤) 남은 꼬리가 330ms 안에 나간다.
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => { void pump(); }, 100);
    return () => clearInterval(id);
  }, [running, pump]);

  const devFrames = useRef(0);
  const onPose = useCallback((e: { nativeEvent: PoseFrameEvent }) => {
    const c = ctx.current;
    const { tMs, poses, aspect, inferMs } = e.nativeEvent;
    if (__DEV__ && ++devFrames.current % 30 === 1) {
      // 실기기·에뮬레이터 확인용 — 세션 없이도 카메라·관절 찾기가 도는지 Metro 터미널에서 본다.
      // eslint-disable-next-line no-console
      console.log(
        `[device pose ${devFrames.current}] t=${Math.round(tMs)} poses=${poses.length} infer=${inferMs.toFixed(1)}ms ` +
          `aspect=${aspect.toFixed(3)} running=${c.running} backlog=${batcher.current.size} dropped=${batcher.current.droppedCount} lost=${lostFrames.current}`,
      );
    }
    if (!c.running || c.sessionId == null) return;
    const picked = selectTarget(poses, target.current);
    // 사람을 놓치면 이어 볼 기준도 지운다 — 다시 나타나면 가장 큰 사람부터 고른다.
    target.current = picked?.torso ?? null;
    const frame = toDeviceFrame(tMs, picked?.pose ?? null);
    lastLandmarks.current = frame.lm;
    batcher.current.push(frame, aspect, Date.now());
    frameCounts.made(c.sessionId);
    live.setCameraFailed(false);
    // 3D 동작 비교 — 사진 경로와 같이 좌표 없는 프레임도 시간 간격을 남긴다.
    motionRecorder.push(c.sessionId, {
      atMs: Date.now(),
      landmarks: frame.lm?.map(([x, y, z, visibility], index) => ({ index, x, y, z, visibility })) ?? null,
      aspect,
      repCount: lastRepCount.current,
    });
    void pump();
  }, [live, pump]);

  const onPoseError = useCallback((e: { nativeEvent: PoseErrorEvent }) => {
    devWarn('[device pose]', e.nativeEvent.code, e.nativeEvent.message);
    // 프로그램을 못 받은 것은 «다시 시도» 화면이 따로 알린다(useDevicePoseChoice) — 카메라 고장이 아니다.
    if (e.nativeEvent.code !== 'INFERENCE_FAILED' && e.nativeEvent.code !== 'RUNTIME_DOWNLOAD_FAILED') live.setCameraFailed(true);
  }, [live]);

  return { onPose, onPoseError };
}
