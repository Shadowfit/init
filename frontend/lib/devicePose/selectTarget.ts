import type { DeviceLandmark } from '@/modules/pose-camera';

/**
 * 한 프레임에서 찾은 여러 사람 중 운동하는 한 명을 고른다(온디바이스 설계 §11).
 *
 * 2026-12-10 시험 영상 05 에서 서버 MediaPipe(한 명만 찾는다)는 화면 속 코치를 잡았다. 폰은 maxPoses=2 로 찾고 여기서 고른다.
 * - 이전에 고른 사람이 있으면 **몸통 중심이 가장 가까운 사람**을 잇는다(사람이 바뀌어 횟수가 섞이지 않게).
 * - 처음이거나 이어 볼 사람을 잃었으면 **몸통이 가장 큰 사람**(카메라에 가장 가까운 사람)을 고른다.
 * 서버의 LiveTargetContinuity 가 그래도 튀는 경우(TARGET_CHANGED)를 한 번 더 막는다.
 */

const L_SHOULDER = 11;
const R_SHOULDER = 12;
const L_HIP = 23;
const R_HIP = 24;

/** 이전 사람과 이만큼(화면 너비 비율) 넘게 떨어지면 «같은 사람» 으로 잇지 않는다 — 서버 LIVE_MAX_TORSO_SHIFT_X 와 같다. */
export const MAX_CONTINUITY_SHIFT = 0.35;

export type Torso = { cx: number; cy: number; size: number };

export function torsoOf(pose: DeviceLandmark[]): Torso | null {
  if (pose.length < 33) return null;
  const ls = pose[L_SHOULDER];
  const rs = pose[R_SHOULDER];
  const lh = pose[L_HIP];
  const rh = pose[R_HIP];
  const sx = (ls[0] + rs[0]) / 2;
  const sy = (ls[1] + rs[1]) / 2;
  const hx = (lh[0] + rh[0]) / 2;
  const hy = (lh[1] + rh[1]) / 2;
  const size = Math.hypot(sx - hx, sy - hy);
  if (!Number.isFinite(size)) return null;
  return { cx: (sx + hx) / 2, cy: (sy + hy) / 2, size };
}

export type Selection = { pose: DeviceLandmark[]; torso: Torso } | null;

export function selectTarget(poses: DeviceLandmark[][], previous: Torso | null): Selection {
  const candidates = poses
    .map((pose) => ({ pose, torso: torsoOf(pose) }))
    .filter((c): c is { pose: DeviceLandmark[]; torso: Torso } => c.torso != null);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  if (previous) {
    let best = candidates[0];
    let bestDist = Infinity;
    for (const c of candidates) {
      const d = Math.hypot(c.torso.cx - previous.cx, c.torso.cy - previous.cy);
      if (d < bestDist) {
        best = c;
        bestDist = d;
      }
    }
    if (bestDist <= MAX_CONTINUITY_SHIFT) return best;
  }
  return candidates.reduce((a, b) => (b.torso.size > a.torso.size ? b : a));
}
