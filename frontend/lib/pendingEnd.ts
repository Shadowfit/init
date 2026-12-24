import AsyncStorage from '@react-native-async-storage/async-storage';
import { devWarn } from '@/utils/devLog';

/**
 * 사용자가 끝냈지만 서버에 아직 알리지 못한 운동 세션 번호.
 *
 * 종료를 누른 순간 망이 끊겨 있으면 화면이 연결을 기다렸다 다시 보낸다(useWorkoutSession). 그 사이 앱이 꺼지면 다음에 켰을 때
 * 서버에는 «진행 중» 으로 보여 이어하기가 운동을 다시 시작시킨다 — 그래서 번호만 폰에 남긴다. 세션 비밀값(nonce)은 남기지 않는다.
 * 저장소가 실패해도 운동 화면은 그대로 돈다(앱을 껐다 켰을 때만 이어하기로 보인다).
 */
export const PENDING_END_KEY = 'workout.pendingEndSessionId';

export async function loadPendingEnd(): Promise<number | null> {
  try {
    const n = Number(await AsyncStorage.getItem(PENDING_END_KEY));
    return n > 0 ? n : null;
  } catch (e) {
    devWarn('[pending end] 읽기 실패', (e as Error)?.message);
    return null;
  }
}

export async function savePendingEnd(sessionId: number): Promise<void> {
  try {
    await AsyncStorage.setItem(PENDING_END_KEY, String(sessionId));
  } catch (e) {
    devWarn('[pending end] 저장 실패', (e as Error)?.message);
  }
}

export async function clearPendingEnd(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PENDING_END_KEY);
  } catch (e) {
    devWarn('[pending end] 삭제 실패', (e as Error)?.message);
  }
}

/**
 * 연결돼 있는데도 종료가 안 닿을 때 다시 보내는 간격. 마지막 값을 계속 쓴다.
 * ⚠️ Claude 선택(사용자 미확정, 2026-12-25): 짧은 끊김은 몇 초 안에 끝내고, 서버 장애가 길면 15초에 한 번만 두드린다.
 * 종료 API 는 멱등이라(SessionService.endSession) 답만 잃은 요청을 다시 보내도 결과가 같다.
 */
const END_RETRY_MS = [1000, 3000, 7000, 15_000] as const;
export const endRetryDelay = (attempt: number): number => END_RETRY_MS[Math.min(attempt, END_RETRY_MS.length - 1)];
