import { useCallback, useState } from 'react';
import type { CameraInterruptionReason, CameraStateEvent, PoseErrorEvent } from '@/modules/pose-camera';

export type CameraInterruption = { state: 'interrupted' | 'failed'; reason: CameraInterruptionReason };

export const INTERRUPTION_TEXT: Record<CameraInterruptionReason, string> = {
  IN_USE: '다른 앱이나 전화가 카메라를 쓰고 있어요. 그쪽을 끝내면 이어서 셀게요.',
  SPLIT_VIEW: '화면을 나눠 쓰는 동안에는 카메라를 쓸 수 없어요. 전체 화면으로 돌아와 주세요.',
  HOT: '휴대폰이 뜨거워 카메라가 멈췄어요. 잠시 식힌 뒤 다시 시도해 주세요.',
  BLOCKED: '이 기기에서 카메라 사용이 막혀 있어요. 설정을 확인해 주세요.',
  ERROR: '카메라를 쓰는 다른 앱을 닫고 다시 시도해 주세요.',
};

/**
 * 카메라를 빼앗긴 상태(#1503). 네이티브의 onCameraState 와 CAMERA_FAILED 를 받아 두고, 프레임이 다시 오면 지운다.
 * retry 는 상태를 지우지 않는다 — 네이티브는 같은 오류를 두 번 올리지 않아서, 지우면 다시 실패했을 때 버튼이 사라진다.
 */
export function useCameraInterruption() {
  const [interruption, setInterruption] = useState<CameraInterruption | null>(null);
  const [restartKey, setRestartKey] = useState(0);

  const onCameraState = useCallback((e: { nativeEvent: CameraStateEvent }) => {
    const { state, reason } = e.nativeEvent;
    setInterruption(state === 'running' ? null : { state, reason: reason || 'ERROR' });
  }, []);
  const onPoseError = useCallback((e: { nativeEvent: PoseErrorEvent }) => {
    if (e.nativeEvent.code === 'CAMERA_FAILED') setInterruption({ state: 'failed', reason: 'ERROR' });
  }, []);
  const onFrame = useCallback(() => setInterruption(null), []);
  const retry = useCallback(() => setRestartKey((k) => k + 1), []);

  return { interruption, restartKey, retry, onCameraState, onPoseError, onFrame };
}
