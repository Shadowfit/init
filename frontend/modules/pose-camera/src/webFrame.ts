import type { DeviceLandmark, PoseFrameEvent } from './PoseCamera.types';

/**
 * 웹 관절 찾기(PoseCameraView.web)의 순수 계산 — 브라우저 없이 시험할 수 있게 뺐다.
 *
 * 규약은 네이티브(android/.../PoseCameraView.kt)와 같다.
 * - 좌표: tasks-vision 의 정규화 좌표(0~1) 그대로. 전면 카메라여도 **반전하지 않는다**(미리보기만 거울로 그린다).
 * - visibility 가 없으면 0.
 * - tMs: 단조 시계(ms), 앞 프레임보다 반드시 커야 한다 — detectForVideo 가 같거나 작은 시각을 거절한다.
 * - aspect: 좌표를 정규화한 프레임의 너비/높이.
 */

/** tasks-vision `NormalizedLandmark` 중 쓰는 것만. */
export type WebLandmark = { x: number; y: number; z: number; visibility?: number };

export function toPoseFrameEvent(
  landmarks: WebLandmark[][],
  tMs: number,
  width: number,
  height: number,
  inferMs: number,
): PoseFrameEvent {
  const poses: DeviceLandmark[][] = landmarks.map((pose) =>
    pose.map((p): DeviceLandmark => [p.x, p.y, p.z, p.visibility ?? 0]),
  );
  return { tMs, aspect: width / height, poses, inferMs };
}

/**
 * 모델을 못 연 까닭이 «받지 못해서» 인가. 아니면 기기·브라우저가 못 돌리는 것이다.
 *
 * tasks-vision 은 WASM 로더를 script 태그로 받다 실패하면 Error 가 아니라 이벤트 객체를 던지고, 나머지 받기 실패는 브라우저마다 문구가
 * 다르다(Failed to fetch · Load failed · NetworkError). 문구로 모르면 그 파일에 지금 닿는지 직접 물어본다.
 */
export async function isDownloadFailure(error: unknown, reachable: () => Promise<boolean>): Promise<boolean> {
  if (!(error instanceof Error)) return true;
  if (/fetch|network|load failed|dynamically imported module/i.test(error.message)) return true;
  return !(await reachable().catch(() => false));
}

/** 이번 프레임 시각 — 시계가 멈추거나 되돌아가도 앞 프레임보다 1ms 는 크게. */
export function nextTimestamp(lastTMs: number, nowMs: number): number {
  const t = Math.round(nowMs);
  return t <= lastTMs ? lastTMs + 1 : t;
}

/** 목표 초당 장수에 맞춰 이 프레임을 처리할지. 네이티브처럼 1~30 으로 묶는다. */
export function shouldProcess(nowMs: number, lastProcessedMs: number | null, targetFps: number): boolean {
  if (lastProcessedMs == null) return true;
  const fps = Math.min(30, Math.max(1, targetFps));
  // 화면 갱신 간격(60Hz 면 16.7ms)과 맞물려 목표보다 한 칸씩 늦게 잡히지 않도록 반 프레임(약 8ms) 여유를 둔다.
  return nowMs - lastProcessedMs >= 1000 / fps - 8;
}
