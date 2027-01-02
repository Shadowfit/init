import { useEffect, useState } from 'react';
import { queryClient, queryKeys, STALE } from '@/lib/queryClient';
import { recommendationService } from '@/services/recommendationService';
import { DEFAULT_REST_SEC, restSecFrom } from '@/utils/workoutSets';

/**
 * 세트 사이 휴식(초) — 홈 추천 카드와 같은 값. 운동을 시작할 때 한 번 받고, 못 받으면 기본값으로 쉰다.
 *
 * 추천 API 는 스쿼트 기준뿐이라 런지도 같은 값을 쓴다. 휴식은 난이도 한 단계에 5초 차이라 크게 어긋나지 않는다.
 */
export function useRestSec(enabled: boolean, override: number | null = null): number {
  const [sec, setSec] = useState(DEFAULT_REST_SEC);
  useEffect(() => {
    if (!enabled || override != null) return;
    let stale = false;
    queryClient
      .fetchQuery({ queryKey: queryKeys.nextSession, queryFn: () => recommendationService.getNextSession().then((res) => res.data), staleTime: STALE.records })
      .then((rec) => { if (!stale) setSec(restSecFrom(rec?.restTimeSec)); })
      .catch(() => {});
    return () => { stale = true; };
  }, [enabled, override]);
  // 루틴 카드에 적은 휴식이 있으면 그것을 쓴다.
  return override ?? sec;
}
