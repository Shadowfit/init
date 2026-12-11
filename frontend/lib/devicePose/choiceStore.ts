import Constants from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';
import { devWarn } from '@/utils/devLog';
import { isStoredChoiceValid, type PoseInputChoice, type StoredChoice } from './autoSelect';

/**
 * 기기 자동 선택 결과를 문서 폴더의 작은 JSON 파일로 남긴다(모델 파일 옆). 운동 화면을 열 때마다 다시 재지 않으려는 것이다.
 * AsyncStorage 는 네이티브 모듈 판이 어긋나 있어 쓰지 않는다(lib/motion/recorder.ts 머리말).
 */
const file = () => new File(new Directory(Paths.document, 'pose-models'), 'input-choice.json');

export const appVersion = () => Constants.expoConfig?.version ?? 'unknown';

export async function loadChoice(now = Date.now()): Promise<StoredChoice | null> {
  try {
    const f = file();
    if (!f.exists) return null;
    const parsed: unknown = JSON.parse(await f.text());
    return isStoredChoiceValid(parsed, appVersion(), now) ? parsed : null;
  } catch (e) {
    devWarn('[device pose] 저장한 선택 읽기 실패:', (e as Error).message);
    return null;
  }
}

export function saveChoice(choice: PoseInputChoice, fps: number | null, now = Date.now()) {
  try {
    const dir = new Directory(Paths.document, 'pose-models');
    dir.create({ idempotent: true, intermediates: true });
    const f = file();
    if (!f.exists) f.create();
    const value: StoredChoice = { v: 1, choice, fps: fps == null ? null : Math.round(fps * 10) / 10, appVersion: appVersion(), decidedAt: now };
    f.write(JSON.stringify(value));
  } catch (e) {
    devWarn('[device pose] 선택 저장 실패:', (e as Error).message);
  }
}
