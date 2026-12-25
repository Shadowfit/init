/**
 * 운동 중 세트 진행 — 총 횟수 하나로 «몇 세트째 몇 회» 를 계산한다. React Native 를 import 하지 않는 순수 함수다.
 *
 * 세트 번호는 서버(SessionSetAssembler)와 같은 식 ceil(총 횟수 / 세트당 목표)이다. 다르게 세면 운동 화면과 리포트의
 * 세트가 어긋난다. 그래서 목표는 세션 도중 바꾸지 않고, 목표를 넘긴 회차는 다음 세트의 것이다.
 */
export interface SetPlan {
  /** 세트당 목표 횟수. 세션을 시작할 때 서버가 정한다. */
  repsPerSet: number;
  /** 목표 세트 수. null 이면 정하지 않음(끝낼 때까지). */
  sets: number | null;
}

/** 추천을 못 받았을 때의 휴식(초). Claude 선택(사용자 미확정) — 추천 공식의 범위 30~90초의 가운데. */
export const DEFAULT_REST_SEC = 60;
/** 시작 전에 고르는 세트 수. null 은 «자유». Claude 선택(사용자 미확정). */
export const SET_CHOICES: readonly (number | null)[] = [null, 2, 3, 4, 5];

const positiveInt = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : null);

/** 서버 응답 → 세트 목표. 세트 도입 전 세션·구버전 서버면 null — 화면은 예전처럼 총 횟수만 보여 준다. */
export function setPlanFrom(r: { targetRepsPerSet?: number | null; targetSets?: number | null }): SetPlan | null {
  const repsPerSet = positiveInt(r.targetRepsPerSet);
  return repsPerSet == null ? null : { repsPerSet, sets: positiveInt(r.targetSets) };
}

/** 이 회차로 세트 하나를 채웠는가. */
export const isSetEnd = (plan: SetPlan, reps: number): boolean => reps > 0 && reps % plan.repsPerSet === 0;

/** 목표한 세트를 모두 채웠는가. */
export const isAllDone = (plan: SetPlan, reps: number): boolean => plan.sets != null && reps >= plan.sets * plan.repsPerSet;

/** 이 회차가 속한 세트와 그 안에서의 번호. */
export function positionOf(plan: SetPlan, reps: number): { setNo: number; repInSet: number } {
  if (reps <= 0) return { setNo: 1, repInSet: 0 };
  return { setNo: Math.ceil(reps / plan.repsPerSet), repInSet: ((reps - 1) % plan.repsPerSet) + 1 };
}

/** 화면에 보여 줄 위치 — 세트를 채우고 쉬는 동안은 «12/12», 휴식이 끝나면 다음 세트 «0/12». */
export function displayPosition(plan: SetPlan, reps: number, resting: boolean): { setNo: number; repInSet: number } {
  const at = positionOf(plan, reps);
  return isSetEnd(plan, reps) && !resting && !isAllDone(plan, reps) ? { setNo: at.setNo + 1, repInSet: 0 } : at;
}

/** «2/3세트», 세트 수를 안 정했으면 «2세트». 목표를 넘겨 더 하는 세트는 «4세트». */
export const setLabel = (plan: SetPlan, setNo: number): string =>
  plan.sets != null && setNo <= plan.sets ? `${setNo}/${plan.sets}세트` : `${setNo}세트`;

/** 세트를 채운 회차의 횟수 뒤에 붙일 말. 아니면 null. 목표를 다 채운 말은 딱 채운 회차에 한 번만 한다. */
export function setEndSpeech(plan: SetPlan, reps: number, restSec: number): string | null {
  if (!isSetEnd(plan, reps)) return null;
  const { setNo } = positionOf(plan, reps);
  if (plan.sets === setNo) return `목표한 ${setNo}세트를 모두 끝냈어요`;
  if (isAllDone(plan, reps) || restSec <= 0) return `${setNo}세트 끝`;
  return `${setNo}세트 끝. ${restSec}초 쉬세요`;
}

/** 추천의 휴식 시간. 못 받았거나 이상한 값이면 기본값, 0 이면 쉬지 않는다. */
export const restSecFrom = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : DEFAULT_REST_SEC;
