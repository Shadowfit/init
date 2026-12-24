import type { DeviceFrame, DeviceLandmarkTuple, FrameEvent, PoseDetectResponse } from '@/types/pose';
import { FEEDBACK_TYPE_LABEL } from '@/types/feedback';
import { GO_DEEPER_TEXT } from '@/utils/speech';

/**
 * `/pose/frames` 응답의 사건 하나를, 사진 경로(`/pose`, 2026-12-20 삭제) 시절 응답과 같은 모양(PoseDetectResponse)으로 바꾼다.
 * 소리(beepKindForResponse)·음성(speechForResponse)·진동 규칙을 두 경로가 그대로 같이 쓰게 하려는 것이다.
 */
export function cueForEvent(ev: FrameEvent): PoseDetectResponse {
  switch (ev.type) {
    case 'REP_COMPLETED': {
      // 문구가 없으면 횟수로 대신한다 — message 가 비면 소리·음성이 둘 다 안 난다.
      const base = ev.message?.trim() || (ev.rep_count != null ? `${ev.rep_count}회` : null);
      // 한 회차에 안내는 하나만 — 허리 숙임과 얕은 깊이가 겹치면 다칠 위험이 큰 자세 결함을 먼저 알린다.
      // «Claude 선택(사용자 미확정)»
      const type = ev.feedback_type ?? null;
      const goDeeper = type == null && ev.go_deeper === true;
      const reason = type != null ? FEEDBACK_TYPE_LABEL[type] : goDeeper ? GO_DEEPER_TEXT : null;
      return {
        success: true,
        rep_completed: true,
        rep_count: ev.rep_count ?? null,
        sync_rate: ev.sync_rate ?? null,
        // 화면 토스트는 회차마다 이유를 같이 보여 준다(음성은 이어지면 줄인다 — useWorkoutCues).
        message: [base, reason].filter(Boolean).join(' · ') || null,
        go_deeper: goDeeper,
        feedback_type: type,
      };
    }
    case 'REJECTED':
      // 사진 경로 시절과 같다 — 미인정 자체는 진동만, 안내 문구는 같은 프레임의 COACHING 사건이 싣는다.
      return { success: true, rep_count: ev.rep_count ?? null, rejected_reason: ev.reason ?? null };
    case 'COACHING':
      return { success: true, message: ev.message ?? null };
    default:
      return { success: true };
  }
}

/** 서버가 받는 범위(DeviceFrame 검사)로 자르고 소수 4자리로 줄인다. 범위 밖 값 하나로 묶음 전체가 422 가 되지 않게. */
export function toDeviceFrame(tMs: number, pose: DeviceLandmarkTuple[] | null): DeviceFrame {
  const r4 = (v: number) => Math.round(v * 10000) / 10000;
  const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);
  return {
    t_ms: Math.max(0, Math.round(tMs)),
    lm: pose
      ? pose.map(([x, y, z, v]) => [r4(clamp(x, -0.5, 1.5)), r4(clamp(y, -0.5, 1.5)), r4(clamp(z, -10, 10)), r4(clamp(v, 0, 1))])
      : null,
  };
}
