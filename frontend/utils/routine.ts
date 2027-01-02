/**
 * 루틴 — 운동 카드를 순서대로 하는 기능의 자료 모양과 순수 함수. React Native 를 import 하지 않는다.
 *
 * 카드 하나가 운동 세션 하나다. 서버는 루틴을 모른다 — 루틴과 진행 위치는 폰에만 남는다(stores/routineStore.ts).
 */
export interface RoutineCard {
  exerciseId: number;
  name: string;
  sets: number;
  reps: number;
  /** 세트 사이 휴식(초). null 이면 추천 값(useRestSec). */
  restSec: number | null;
  /** 이 운동 뒤, 다음 운동까지 쉬는 시간(초). null 이면 버튼을 누를 때까지 기다린다. */
  moveRestSec: number | null;
}

/** 입력 범위. 서버는 1 이상만 검사한다 — 위쪽 값은 잘못 누른 입력을 막는 용도로 Claude 가 골랐다. */
export const ROUTINE_LIMITS = {
  sets: { min: 1, max: 10 },
  reps: { min: 1, max: 100 },
  rest: { min: 0, max: 600, step: 10 },
} as const;

/** 카드를 새로 넣을 때의 값. Claude 선택(사용자가 화면에서 고친다). */
export const newCard = (exerciseId: number, name: string): RoutineCard => ({
  exerciseId, name, sets: 3, reps: 10, restSec: null, moveRestSec: null,
});

const int = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const optionalRest = (v: unknown): boolean => v === null || int(v, ROUTINE_LIMITS.rest.min, ROUTINE_LIMITS.rest.max);

export function isCard(v: unknown): v is RoutineCard {
  const c = v as RoutineCard | null;
  return c != null && typeof c === 'object' && int(c.exerciseId, 1, Number.MAX_SAFE_INTEGER) && typeof c.name === 'string'
    && int(c.sets, ROUTINE_LIMITS.sets.min, ROUTINE_LIMITS.sets.max) && int(c.reps, ROUTINE_LIMITS.reps.min, ROUTINE_LIMITS.reps.max)
    && optionalRest(c.restSec) && optionalRest(c.moveRestSec);
}

/** 한 칸 위(-1)·아래(+1)로. 끝에서는 그대로다. */
export function moveCard<T>(cards: readonly T[], from: number, delta: -1 | 1): T[] {
  const to = from + delta;
  const next = [...cards];
  if (to < 0 || to >= next.length) return next;
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** 휴식이 끝나고 폰을 어디에 둘지 — 종목마다 카메라 자리가 다르다(운동 화면의 촬영 가이드와 같은 내용). */
export function placementText(kind: 'squat' | 'lunge' | 'push_up'): string {
  if (kind === 'lunge') return '폰을 몸 옆에 두세요';
  if (kind === 'push_up') return '폰을 몸 옆, 바닥 가까이에 두세요';
  return '폰을 정면에서 45도 위치에 두세요';
}
