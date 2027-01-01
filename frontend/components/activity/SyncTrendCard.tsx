import { useCallback } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import Card from '@/components/ui/Card';
import EmptyState from '@/components/ui/EmptyState';
import LoadError from '@/components/ui/LoadError';
import Loading from '@/components/ui/Loading';
import SyncScore from '@/components/ui/SyncScore';
import { SYNC_LEVEL_LABEL, syncColor, syncLevel } from '@/constants/sync';
import { queryClient, queryKeys } from '@/lib/queryClient';
import { reportService } from '@/services/reportService';
import { useReloadOnReconnect } from '@/utils/network';
import { shortDate, weekLabel } from './week';

const PLOT_HEIGHT = 96;

/**
 * 최근 4주 싱크로율 추세 — GET /patterns/intensity-trend. 마지막 칸이 진행 중인 이번 주다.
 *
 * 막대 높이는 0~100 고정이다. 최댓값에 맞춰 늘리면 71점과 73점이 크게 달라 보인다.
 * 점수가 없는 주는 0 이 아니라 «기록 없음» 이다(서버가 null 로 구분해 준다).
 */
export default function SyncTrendCard() {
  const { data, isError, refetch } = useQuery(
    {
      queryKey: queryKeys.intensityTrend,
      queryFn: () => reportService.getIntensityTrend().then((res) => res.data),
      networkMode: 'always',
    },
    queryClient,
  );
  // cancelRefetch: false — 이미 받는 중이면 거기에 합친다. 없으면 지난 주를 보다 돌아올 때(마운트 + 포커스) 두 번 요청한다.
  const reload = useCallback(() => { void refetch({ cancelRefetch: false }); }, [refetch]);
  // 운동을 끝내고 돌아오면 이번 주 값이 바뀐다.
  useFocusEffect(reload);
  useReloadOnReconnect(isError && !data, reload);

  const weeks = data?.weeklyTrend ?? [];
  const hasScore = weeks.some((w) => w.avgSyncRate != null);

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>최근 4주 싱크로율</Text>
      <Card>
        {!data ? (
          isError
            ? <LoadError message="싱크로율 추세를 불러오지 못했어요." onRetry={reload} />
            : <Loading />
        ) : !hasScore ? (
          <EmptyState card={false} title="최근 4주 동안 점수가 측정된 운동이 없어요" message="자세 점수를 재는 운동을 하면 주마다 여기에 보여요" />
        ) : (
          <>
            <View style={styles.chart}>
              {weeks.map((w, i) => {
                const rate = w.avgSyncRate == null ? null : Math.round(w.avgSyncRate);
                const current = i === weeks.length - 1;
                return (
                  <View
                    key={w.weekStart}
                    style={styles.col}
                    accessible
                    accessibilityLabel={`${current ? '이번 주' : weekLabel(w.weekStart)}, ${
                      rate == null ? '기록 없음' : `평균 싱크로율 ${rate}%, ${SYNC_LEVEL_LABEL[syncLevel(rate)]}, ${w.totalMinutes}분 운동`}`}
                  >
                    <View style={styles.plot}>
                      {rate == null ? <Text style={styles.none}>기록 없음</Text> : <SyncScore rate={rate} style={styles.value} stacked />}
                      {rate != null && (
                        <View style={[styles.bar, { height: Math.max(2, (Math.min(100, rate) / 100) * PLOT_HEIGHT), backgroundColor: syncColor(rate) }]} />
                      )}
                    </View>
                    <Text style={styles.label}>{current ? '이번 주' : `${shortDate(w.weekStart)}~`}</Text>
                  </View>
                );
              })}
            </View>
            {!data.sufficientData && (
              <Text style={styles.note}>가입한 지 4주가 안 돼 앞쪽 주는 비어 있을 수 있어요.</Text>
            )}
          </>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: SPACING.xxl, marginTop: SPACING.xxl },
  sectionTitle: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.md },
  chart: { flexDirection: 'row' },
  col: { flex: 1, alignItems: 'center' },
  // 막대 위 숫자와 말의 자리 40 을 더 둔다 — 100% 여도 잘리지 않게
  plot: {
    height: PLOT_HEIGHT + 40,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'flex-end',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  bar: { width: 24, marginTop: 4, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  value: { fontSize: FONT_SIZE.sm, fontWeight: '700' },
  none: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginBottom: 4 },
  label: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 6 },
  note: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: SPACING.md },
});
