import { useCallback, useEffect, useRef } from 'react';
import { beginAttempt, setWorkoutActive, trackEvent } from '@/lib/appEvents';
import type { AppEvents } from '@/types/appEvents.gen';
import type { CameraCheckStatus } from '@/utils/cameraCheck';

type Args = {
  exerciseId: number;
  isScreenFocused: boolean;
  /** 세션을 시작하는 중이거나 하는 중이거나 끝내는 중 — 이때 화면에 돌아온 것은 새로 연 것이 아니다. */
  working: boolean;
  /** 설정에서만 켤 수 있는 권한 화면을 보고 있다. */
  permissionBlocked: boolean;
  /** «지원하지 않는 기기» 화면을 보고 있으면 그 이유. */
  unsupported: AppEvents['device_unsupported']['value'] | null;
  checking: boolean;
  checkStatus: CameraCheckStatus;
};

/**
 * 운동 화면에서 어디까지 갔는지 남긴다 (#1452). 화면의 상태를 보기만 하고 바꾸지 않는다.
 * 건강 안내는 lib/healthNotice, 세션 시작은 useWorkoutSession 이 남긴다.
 */
export function useExerciseEvents({ exerciseId, isScreenFocused, working, permissionBlocked, unsupported, checking, checkStatus }: Args) {
  const now = useRef({ exerciseId, working, checkStatus });
  now.current = { exerciseId, working, checkStatus };

  // 아래 효과들보다 먼저 있어야 한다 — 같은 렌더에서 남기는 것이 새 번호로 들어간다.
  useEffect(() => {
    if (isScreenFocused && !now.current.working) beginAttempt(now.current.exerciseId);
  }, [isScreenFocused]);

  useEffect(() => { setWorkoutActive(working); }, [working]);
  useEffect(() => () => setWorkoutActive(false), []);

  useEffect(() => {
    if (isScreenFocused && permissionBlocked) trackEvent('camera_permission_result', 'blocked');
  }, [isScreenFocused, permissionBlocked]);

  useEffect(() => {
    if (isScreenFocused && unsupported) trackEvent('device_unsupported', unsupported);
  }, [isScreenFocused, unsupported]);

  // 위치 확인은 통과·건너뛰기 말고는 모두(취소, 뒤로가기, 다른 탭) 그만둔 것이다.
  const outcome = useRef<{ value: 'passed' | 'skipped'; status: CameraCheckStatus } | null>(null);
  useEffect(() => {
    if (!checking) return;
    outcome.current = null;
    return () => {
      const done = outcome.current;
      trackEvent('camera_check_result', done?.value ?? 'cancelled', done?.status ?? now.current.checkStatus);
    };
  }, [checking]);

  return useCallback((value: 'passed' | 'skipped', status: CameraCheckStatus) => { outcome.current = { value, status }; }, []);
}
