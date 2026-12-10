import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Alert } from '@/utils/alert';
import { devWarn } from '@/utils/devLog';
import { aiService } from '@/services/aiService';
import { motionRecorder } from '@/lib/motion/recorder';
import { beepKindForResponse, type BeepKind } from '@/utils/beep';
import type { speechForResponse } from '@/utils/speech';
import { FrameBatcher } from '@/lib/devicePose/batcher';
import { cueForEvent, toDeviceFrame } from '@/lib/devicePose/events';
import { ensurePoseModel, POSE_MODELS, type PoseModelVariant } from '@/lib/devicePose/model';
import { selectTarget, type Torso } from '@/lib/devicePose/selectTarget';
import type { PoseErrorEvent, PoseFrameEvent } from '@/modules/pose-camera';
import type { PoseFramesResponse } from '@/types/pose';
import { exerciseTypeOf } from './exerciseType';
import type { LiveAnalysisActions } from './useLiveAnalysis';

/**
 * 폰에서 쓸 관절 모델을 준비한다. 실패하면 error 가 차고, 화면은 사진 경로로 돌아간다(세션 시작 전이라 섞이지 않는다).
 */
export function useDevicePoseModel(enabled: boolean, variant: PoseModelVariant) {
  const [path, setPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setError(null);
    ensurePoseModel(variant)
      .then((p) => { if (!cancelled) setPath(p); })
      .catch((e: Error) => {
        if (cancelled) return;
        devWarn('[device pose] 모델 준비 실패:', e.message);
        setError(e.message);
      });
    return () => { cancelled = true; };
  }, [enabled, variant]);
  return { path, error };
}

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
};

const FATAL = new Set(['NO_LEASE', 'SESSION_NOT_FOUND', 'UNSUPPORTED_EXERCISE']);

/**
 * ── 좌표 묶음 전송 (온디바이스 설계 2단계) ─────────────────────
 * usePoseStream(사진 경로)의 짝이다. 카메라 뷰(PoseCameraView)가 프레임마다 올리는 관절 좌표를 받아
 * 한 사람을 고르고(selectTarget), 묶어서(FrameBatcher) `/pose/frames` 로 보낸 뒤, 응답의 사건을 순서대로 재생한다.
 * 화면 상태·소리·음성·진동 규칙은 사진 경로와 같다(cueForEvent 가 같은 모양으로 바꾼다).
 *
 * 돌려주는 onPose·onPoseError 를 PoseCameraView 에 그대로 넘긴다.
 */
export function usePoseFrameStream({
  enabled, modelVariant, exerciseId, busy, isRecording, setIsRecording, sessionId, sessionNonce, aiWorkerIndex,
  isForeground, isScreenFocused, offline, live, beep, say,
}: Args) {
  const exerciseType = exerciseTypeOf(exerciseId);
  const running =
    enabled && !busy && isRecording && sessionId != null && sessionNonce != null &&
    isForeground && isScreenFocused && !offline && exerciseType != null;

  const batcher = useRef(new FrameBatcher());
  const target = useRef<Torso | null>(null);
  const inFlight = useRef(false);
  const lastRepCount = useRef<number | null>(null);
  // 프레임 콜백은 네이티브가 부른다 — 최신 값을 ref 로 읽는다(콜백을 다시 만들면 뷰에 새 prop 이 내려간다).
  const ctx = useRef({ running, sessionId, sessionNonce, aiWorkerIndex, generation: 0 });
  ctx.current.running = running;
  ctx.current.sessionId = sessionId;
  ctx.current.sessionNonce = sessionNonce;
  ctx.current.aiWorkerIndex = aiWorkerIndex;

  const apply = useCallback((r: PoseFramesResponse) => {
    if (!r.success) {
      if (r.skip_reason && FATAL.has(r.skip_reason)) {
        ctx.current.running = false;
        setIsRecording(false);
        Alert.alert('운동 세션 연결 끊김', r.message ?? '세션이 종료됐거나 서버가 재시작됐습니다. 다시 시작해주세요.');
      }
      return;
    }
    live.setGotResponse(true);
    live.setAiError(false);
    if (r.lunge) live.setLunge(r.lunge);
    if (r.squat) live.setSquat(r.squat);
    // 묶음 전체가 판정에 못 들어갔으면 마지막 이유를 배너에 올린다(RATE_LIMITED 는 «안 보임» 이 아니라 뺀다).
    const lastSkip = r.skipped.length > 0 ? r.skipped[r.skipped.length - 1].reason : null;
    if (r.accepted === 0 && lastSkip && lastSkip !== 'RATE_LIMITED') live.setLastSkip(lastSkip);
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
  }, [live, beep, say, setIsRecording]);

  const pump = useCallback(async () => {
    if (inFlight.current) return;
    const c = ctx.current;
    if (!c.running || c.sessionId == null || c.sessionNonce == null) return;
    const batch = batcher.current.take(Date.now());
    if (!batch) return;
    inFlight.current = true;
    const generation = c.generation;
    try {
      const res = await aiService.detectPoseFrames(
        {
          session_id: c.sessionId,
          session_nonce: c.sessionNonce,
          source: 'device',
          pose_model: POSE_MODELS[modelVariant].serverName,
          image_aspect_ratio: batch.aspect,
          frames: batch.frames,
        },
        c.aiWorkerIndex,
      );
      // 그새 세션이 끝났거나 바뀌었으면 옛 응답은 버린다.
      if (generation === ctx.current.generation && ctx.current.running) apply(res.data);
    } catch (e: any) {
      // 실패한 묶음은 다시 보내지 않는다 — 그 사이 다음 묶음이 쌓였고, 되돌아 보내면 서버가 OUT_OF_ORDER 로 버린다.
      if (generation === ctx.current.generation) live.setAiError(true);
      devWarn('[ai pose/frames] status=', e?.response?.status, e?.message);
    } finally {
      inFlight.current = false;
    }
    // 쌓인 게 있으면 이어서 보낸다.
    if (ctx.current.running && batcher.current.size > 0) void pump();
  }, [apply, live, modelVariant]);

  // 세션이 멈추거나 바뀌면 쌓인 프레임·고른 사람을 버린다(다음 세션으로 넘어가지 않게).
  useEffect(() => {
    if (running) return;
    ctx.current.generation += 1;
    batcher.current.clear();
    target.current = null;
    lastRepCount.current = null;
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
          `aspect=${aspect.toFixed(3)} running=${c.running} backlog=${batcher.current.size} dropped=${batcher.current.droppedCount}`,
      );
    }
    if (!c.running || c.sessionId == null) return;
    const picked = selectTarget(poses, target.current);
    // 사람을 놓치면 이어 볼 기준도 지운다 — 다시 나타나면 가장 큰 사람부터 고른다.
    target.current = picked?.torso ?? null;
    const frame = toDeviceFrame(tMs, picked?.pose ?? null);
    batcher.current.push(frame, aspect, Date.now());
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
    if (e.nativeEvent.code !== 'INFERENCE_FAILED') live.setCameraFailed(true);
  }, [live]);

  return { onPose, onPoseError };
}
