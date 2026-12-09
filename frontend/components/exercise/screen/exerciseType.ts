/**
 * 백엔드 exerciseId → AI exercise_type. **앱이 분석하는 종목만** 돌려주고 나머지는 null (문서 38 E7).
 *
 * 백엔드 시드에는 3=플랭크도 있지만 AI 는 스쿼트·런지만 판정한다(플랭크를 보내면 UNSUPPORTED_EXERCISE).
 * 예전에는 모르는 id 를 'squat' 로 돌려줘서, 다른 종목 세션을 이어받으면 스쿼트로 채점될 수 있었다.
 */
export function exerciseTypeOf(exerciseId: number): 'squat' | 'lunge' | null {
  switch (exerciseId) {
    case 1: return 'squat';
    case 2: return 'lunge';
    default: return null;
  }
}
