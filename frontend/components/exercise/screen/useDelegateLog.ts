import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { PoseReadyEvent } from '@/modules/pose-camera';

/**
 * 관절 찾기가 GPU 와 CPU 중 무엇을 쓰는지 개발 빌드의 Metro 터미널에 남긴다(#1501).
 *
 * 앱을 뒤로 보냈다 돌아오기를 되풀이하며 GPU 가 CPU 로 바뀌는지 세려는 것이다. 동작은 바꾸지 않는다.
 * 모델을 새로 만들지 않으면 준비 알림이 다시 오지 않으므로, 앱 상태가 바뀔 때마다 지금 쓰는 것을 같이 적는다.
 */
export function useDelegateLog(onReady: () => void) {
  const delegate = useRef<PoseReadyEvent['delegate'] | null>(null);

  useEffect(() => {
    if (!__DEV__) return;
    const sub = AppState.addEventListener('change', (next) => {
      // eslint-disable-next-line no-console
      console.log(`[pose delegate] ${new Date().toISOString()} 앱=${next} 지금=${delegate.current ?? '준비 전'}`);
    });
    return () => sub.remove();
  }, []);

  return useCallback((e: { nativeEvent: PoseReadyEvent }) => {
    const { delegate: used, fallbackReason } = e.nativeEvent;
    delegate.current = used;
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.log(`[pose delegate] ${new Date().toISOString()} 준비=${used}${fallbackReason ? ` 까닭=${fallbackReason}` : ''}`);
    }
    onReady();
  }, [onReady]);
}
