import { useCallback } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Dumbbell, Zap } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import LoadError from '@/components/ui/LoadError';
import { queryClient, queryKeys, STALE } from '@/lib/queryClient';
import { reportService } from '@/services/reportService';
import { useReloadOnReconnect } from '@/utils/network';
import WeeklyStat from './WeeklyStat';

// AI 총평은 처음 조회할 때 생성이 걸리고 보통 몇 초 뒤 저장된다(서버 발행기 5초 주기). 30초까지만 다시 묻는다 —
// 그 뒤에도 안 되면 규칙 문장을 그대로 두고, 다음에 이 주를 열 때 다시 확인한다.
const AI_POLL_MS = 5000;
const AI_POLL_LIMIT = 7; // 첫 응답 1번 + 다시 묻기 6번

/** 끝난 주 하나의 리포트 — GET /reports/weekly-report?week= */
export default function PastWeekReport({ weekStart }: { weekStart: string }) {
  const { data, isError, refetch } = useQuery(
    {
      queryKey: queryKeys.weeklyReport(weekStart),
      queryFn: () => reportService.getWeeklyReport(weekStart).then((res) => res.data),
      networkMode: 'always',
      // 끝난 주는 안 바뀐다. AI 총평을 기다리는 중일 때만 낡은 것으로 본다.
      staleTime: (q) => (q.state.data?.aiSummarySource === 'PENDING' ? 0 : STALE.immutable),
      refetchInterval: (q) =>
        q.state.data?.aiSummarySource === 'PENDING' && q.state.dataUpdateCount < AI_POLL_LIMIT ? AI_POLL_MS : false,
    },
    queryClient,
  );
  const reload = useCallback(() => { void refetch(); }, [refetch]);
  useReloadOnReconnect(isError && !data, reload);

  if (!data) {
    return isError
      ? <LoadError message="이 주의 기록을 불러오지 못했어요. 네트워크를 확인해주세요." onRetry={reload} />
      : <ActivityIndicator color={COLORS.progress} style={styles.loading} />;
  }

  const { thisWeek: totals, sentences } = data.summary;
  if (totals.empty) {
    return (
      <View style={styles.section}>
        <View style={styles.card}>
          <Text style={styles.empty}>이 주에는 완료한 운동이 없어요</Text>
        </View>
      </View>
    );
  }

  const sync = totals.repWeightedSyncRate;
  const aiSummary = data.aiSummarySource === 'LLM' ? data.aiSummary : null;

  return (
    <>
      <View style={styles.statsRow}>
        <WeeklyStat Icon={CalendarDays} value={`${totals.activeDays}일`} label="운동한 날" />
        <WeeklyStat Icon={Dumbbell} value={`${totals.totalReps}회`} label={`${totals.sessions}번 운동`} />
        <WeeklyStat Icon={Zap} value={sync == null ? '–' : `${Math.round(sync)}%`} label="평균 싱크로율" />
      </View>

      {aiSummary ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>AI 총평</Text>
          <View style={styles.card}>
            <Text style={styles.body}>{aiSummary}</Text>
            <Text style={styles.note}>AI가 운동 기록의 숫자로 쓴 글이에요. 의학적 조언이 아니에요.</Text>
          </View>
        </View>
      ) : null}

      {sentences.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>한 주 요약</Text>
          <View style={styles.card}>
            {sentences.map((s) => <Text key={s} style={styles.body}>{s}</Text>)}
            {/* 문장은 서버가 «그 주» 를 기준으로 쓴다 — 지난 주를 보고 있으면 «이번 주» 가 헷갈린다. */}
            <Text style={styles.note}>글 속 «이번 주»는 지금 보고 있는 주를 말해요.</Text>
            {data.aiSummarySource === 'PENDING' && (
              <Text style={styles.note} accessibilityLiveRegion="polite">AI 총평을 준비하고 있어요.</Text>
            )}
          </View>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: SPACING.xxxl },
  statsRow: { flexDirection: 'row', paddingHorizontal: SPACING.xxl, gap: SPACING.md },
  section: { paddingHorizontal: SPACING.xxl, marginTop: SPACING.xxl },
  sectionTitle: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.md },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  body: { fontSize: FONT_SIZE.md, lineHeight: 23, color: COLORS.text },
  note: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  empty: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, textAlign: 'center', paddingVertical: SPACING.lg },
});
