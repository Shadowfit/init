import Constants from 'expo-constants';
import { devWarn } from '@/utils/devLog';
import { isStoredChoiceValid, type PoseInputChoice, type StoredChoice } from './autoSelect';

/**
 * 기기 자동 선택 결과 — 웹판. 앱(choiceStore.ts)은 문서 폴더의 JSON 파일에 두지만 브라우저에는 그 폴더가 없어 localStorage 에 둔다.
 * 형식·유효성 검사(isStoredChoiceValid)는 앱과 같다. 저장소를 못 쓰면(사생활 보호 모드 등) 매번 다시 잰다.
 */
const KEY = 'shadowfit.pose-input-choice';

export const appVersion = () => Constants.expoConfig?.version ?? 'unknown';

export async function loadChoice(now = Date.now()): Promise<StoredChoice | null> {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw == null) return null;
    const parsed: unknown = JSON.parse(raw);
    return isStoredChoiceValid(parsed, appVersion(), now) ? parsed : null;
  } catch (e) {
    devWarn('[device pose] 저장한 선택 읽기 실패:', (e as Error).message);
    return null;
  }
}

export function saveChoice(choice: PoseInputChoice, fps: number | null, now = Date.now()) {
  try {
    const value: StoredChoice = { v: 1, choice, fps: fps == null ? null : Math.round(fps * 10) / 10, appVersion: appVersion(), decidedAt: now };
    globalThis.localStorage?.setItem(KEY, JSON.stringify(value));
  } catch (e) {
    devWarn('[device pose] 선택 저장 실패:', (e as Error).message);
  }
}
