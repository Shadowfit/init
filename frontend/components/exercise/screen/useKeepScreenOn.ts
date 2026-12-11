import { useEffect } from 'react';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { devWarn } from '@/utils/devLog';

const TAG = 'shadowfit-workout';

/**
 * 운동 중에는 화면이 꺼지지 않게 한다.
 *
 * 운동 중에는 화면을 만지지 않으니 폰의 자동 잠금(보통 30초~1분)이 걸리면 카메라가 멈추고 세션이 끊긴다.
 * `active` 일 때만 켜고, 꺼지거나 화면을 떠나면(언마운트) 바로 푼다 — 운동하지 않을 때까지 배터리를 쓰지 않는다.
 * 웹은 브라우저가 지원하지 않으면 실패하는데, 운동은 계속돼야 하므로 경고만 남긴다.
 */
export function useKeepScreenOn(active: boolean) {
  useEffect(() => {
    if (!active) return;
    activateKeepAwakeAsync(TAG).catch((e) => devWarn('[keep-awake] 켜기 실패', e));
    return () => {
      deactivateKeepAwake(TAG).catch((e) => devWarn('[keep-awake] 끄기 실패', e));
    };
  }, [active]);
}
