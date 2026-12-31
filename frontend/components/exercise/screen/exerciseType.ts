import { exercisesService } from '@/services/exercisesService';
import type { components } from '@/types/api.gen';

export type ExerciseKind = 'squat' | 'lunge' | 'push_up';
export type ExerciseCatalogItem = components['schemas']['ExerciseCatalogItemDto'];

export const PUSH_UP_CODE = 'PUSH_UP';

/** 푸시업의 DB id. 스쿼트·런지와 달리 환경마다 다를 수 있어(V67) 종목 목록에서 코드로 찾아 둔다. */
let pushUpId: number | null = null;

/** 회원용 종목 목록 — 받으면서 푸시업 id 를 기억한다. 한 번 안 뒤에는 목록 조회가 실패해도 종목을 안다. */
export async function loadExerciseCatalog(): Promise<ExerciseCatalogItem[]> {
  const items = (await exercisesService.getCatalog()).data;
  pushUpId = items.find((x) => x.code === PUSH_UP_CODE)?.id ?? null;
  return items;
}

/**
 * 백엔드 exerciseId → AI exercise_type. **앱이 분석하는 종목만** 돌려주고 나머지는 null (문서 38 E7).
 *
 * 백엔드 시드에는 3=플랭크도 있지만 AI 는 판정하지 않는다(플랭크를 보내면 UNSUPPORTED_EXERCISE).
 * 예전에는 모르는 id 를 'squat' 로 돌려줘서, 다른 종목 세션을 이어받으면 스쿼트로 채점될 수 있었다.
 */
export function exerciseTypeOf(exerciseId: number): ExerciseKind | null {
  if (exerciseId === 1) return 'squat';
  if (exerciseId === 2) return 'lunge';
  return exerciseId === pushUpId ? 'push_up' : null;
}
