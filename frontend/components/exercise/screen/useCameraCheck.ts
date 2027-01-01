import { useCallback, useEffect, useRef, useState } from 'react';
import { selectTarget, type Torso } from '@/lib/devicePose/selectTarget';
import type { ExerciseKind } from '@/components/exercise/screen/exerciseType';
import type { PoseFrameEvent } from '@/modules/pose-camera';
import { CameraCheckTracker, cameraCheckText, type CameraCheckStatus } from '@/utils/cameraCheck';

/** 상태가 이만큼 이어지면 말한다 — 물러나는 동안 바뀌는 상태를 다 말하지 않게. */
const SPEAK_AFTER_MS = 1500;
/** 그대로면 이 간격으로 다시 말한다. */
const SPEAK_AGAIN_MS = 8000;

type Args = {
  active: boolean;
  kind: ExerciseKind;
  announce: (text: string) => void;
  /** 자리를 잡았다 — 한 번만 부른다. */
  onPass: (status: CameraCheckStatus) => void;
};

/** 운동 시작 전 카메라 위치 확인. 판정 규칙은 utils/cameraCheck.ts, 화면은 CameraCheckOverlay. */
export function useCameraCheck({ active, kind, announce, onPass }: Args) {
  const [status, setStatus] = useState<CameraCheckStatus>('WAITING');
  const tracker = useRef<CameraCheckTracker | null>(null);
  const target = useRef<Torso | null>(null);
  const onPassRef = useRef(onPass);
  useEffect(() => { onPassRef.current = onPass; });

  useEffect(() => {
    if (!active) return;
    tracker.current = new CameraCheckTracker(kind);
    target.current = null;
    setStatus('WAITING');
    return () => { tracker.current = null; };
  }, [active, kind]);

  // 폰에서 떨어져 있어 화면을 못 볼 수 있다 — 고칠 것이 있으면 말로도 알린다.
  useEffect(() => {
    const text = active ? cameraCheckText(status, kind).speech : null;
    if (text == null) return;
    let again: ReturnType<typeof setInterval> | undefined;
    const first = setTimeout(() => {
      announce(text);
      again = setInterval(() => announce(text), SPEAK_AGAIN_MS);
    }, SPEAK_AFTER_MS);
    return () => { clearTimeout(first); clearInterval(again); };
  }, [active, status, kind, announce]);

  // 네이티브가 프레임마다 부른다 — 안정된 함수여야 한다. 같은 상태면 setStatus 는 다시 그리지 않는다.
  const onPose = useCallback((e: { nativeEvent: PoseFrameEvent }) => {
    if (!tracker.current) return;
    const { tMs, poses, aspect } = e.nativeEvent;
    const picked = selectTarget(poses, target.current);
    target.current = picked?.torso ?? null;
    const result = tracker.current.push(tMs, picked?.pose ?? null, aspect);
    setStatus(result.status);
    if (result.pass) {
      tracker.current = null;
      onPassRef.current(result.status);
    }
  }, []);

  return { status, onPose };
}
