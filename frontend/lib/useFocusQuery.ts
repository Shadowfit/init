import { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import { useQuery, type QueryKey, type UseQueryOptions } from '@tanstack/react-query';
import { queryClient } from './queryClient';
import { useReloadOnReconnect } from '@/utils/network';

/**
 * 화면이 포커스될 때마다 새로 받되, 받는 동안에는 가진 값을 그대로 보여 주는 조회.
 *
 * 화면마다 손으로 짜던 «로딩·실패·취소·다시 시도·연결 복귀» 를 여기로 모은다. 신선도(staleTime) 안이면 포커스돼도
 * 서버에 안 간다. 기본은 0 — 매번 받는다. 로그아웃하면 캐시가 비지만(sessionVersion.ts) 떠 있는 화면은 마지막 값을 들고
 * 있을 수 있으므로, enabled 가 false 면 data 도 없는 것으로 돌려준다.
 */
export function useFocusQuery<T>(
  options: Pick<UseQueryOptions<T, unknown, T, QueryKey>, 'queryKey' | 'retry' | 'retryDelay' | 'staleTime'> & {
    queryFn: () => Promise<T>;
    enabled?: boolean;
  },
) {
  const { enabled = true, queryKey } = options;
  const query = useQuery(
    {
      ...options,
      enabled,
      // 끊겨 있으면 «영원히 로딩» 이 아니라 바로 실패로 보여 준다. 복귀 때 다시 받기는 아래가 맡는다.
      networkMode: 'always',
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    },
    queryClient,
  );

  const hash = JSON.stringify(queryKey);
  useFocusEffect(
    useCallback(() => {
      // 처음 뜰 때는 useQuery 가 이미 받고 있다 — cancelRefetch: false 라 겹치지 않는다.
      if (enabled) void queryClient.refetchQueries({ queryKey: JSON.parse(hash), exact: true, stale: true }, { cancelRefetch: false });
    }, [enabled, hash]),
  );

  const { refetch } = query;
  const reload = useCallback(() => void refetch({ cancelRefetch: false }), [refetch]);
  const failed = enabled && query.isError && !query.isFetching;
  useReloadOnReconnect(failed, reload);

  return {
    data: enabled ? query.data : undefined,
    /** 보여 줄 값이 아직 없고 받는 중 */
    loading: enabled && query.data === undefined && !failed,
    /** 마지막 조회가 실패했다. 예전 값이 있으면 data 는 그대로다. */
    failed,
    error: failed ? query.error : null,
    /** 이번 조회에서 지금까지 실패한 횟수(재시도 중일 때) */
    failureCount: query.failureCount,
    reload,
  };
}
