import { devError } from '@/utils/devLog';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Timer,
  Flame,
} from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import { reportService } from '@/services/reportService';
import LoadError from '@/components/ui/LoadError';
import WeeklyStat from '@/components/activity/WeeklyStat';
import SyncTrendCard from '@/components/activity/SyncTrendCard';
import PastWeekReport from '@/components/activity/PastWeekReport';
import { MAX_WEEKS_BACK, weekLabel, weekStartOf } from '@/components/activity/week';
import { useReloadOnReconnect } from '@/utils/network';
import type { WeeklyActivityResponse } from '@/types/report';

export default function ActivityScreen() {
  const router = useRouter();
  const [data, setData] = useState<WeeklyActivityResponse | null>(null);
  // 몇 주 전을 보고 있나. 0 = 이번 주
  const [weeksAgo, setWeeksAgo] = useState(0);
  const [loading, setLoading] = useState(true);
  // 실패를 «기록 없음» 과 구분한다 — 안 그러면 네트워크가 끊긴 사용자가 0회·0분 화면을 보고 기록이 사라졌다고 오해한다.
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setLoadError(false);
    reportService
      .getWeeklySummary()
      .then((res) => setData(res.data))
      .catch((e) => {
        devError('[weekly-summary] status=', e.response?.status, 'data=', e.response?.data);
        setLoadError(true);
      })
      .finally(() => setLoading(false));
  }, []);

  useFocusEffect(load);
  useReloadOnReconnect(loadError && !data, load);

  const weekStart = weekStartOf(weeksAgo);
  const dailyLogs = data?.dailyLogs ?? [];
  const maxMin = Math.max(...dailyLogs.map((d) => d.workoutMinutes), 1);
  // 오늘 인덱스 (없으면 첫 번째 항목)
  // 서버 필드는 `today` 다 — DTO 의 `boolean isToday` 를 Lombok 이 isToday() 로 만들어 Jackson 이 «today» 로 쓴다.
  // 예전 손 타입은 isToday 라 늘 undefined 였고, 오늘 막대 강조가 한 번도 안 켜졌다(생성 타입으로 옮기며 발견, 2026-12-09).
  const todayIdx = dailyLogs.findIndex((d) => d.today);
  const detailLabel =
    todayIdx >= 0 && dailyLogs[todayIdx]
      ? `${dailyLogs[todayIdx].dayOfWeek}요일 운동 상세`
      : '오늘 운동 상세';

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {/* 헤더 */}
        <View style={styles.header}>
          <Text style={styles.title}>운동 기록</Text>
        </View>

        {/* 주간 네비게이션 — 0 이면 이번 주 화면, 그 전이면 끝난 주 리포트 */}
        <View style={styles.weekNav}>
          <WeekButton label="이전 주" disabled={weeksAgo >= MAX_WEEKS_BACK} onPress={() => setWeeksAgo((n) => n + 1)} Icon={ChevronLeft} />
          <Text style={styles.weekRange} accessibilityLiveRegion="polite">
            {weeksAgo > 0 ? weekLabel(weekStart) : data?.dateRange ?? '이번 주'}
          </Text>
          <WeekButton label="다음 주" disabled={weeksAgo === 0} onPress={() => setWeeksAgo((n) => n - 1)} Icon={ChevronRight} />
        </View>

        {weeksAgo > 0 ? (
          <PastWeekReport key={weekStart} weekStart={weekStart} />
        ) : loading && !data ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator color={COLORS.primary} />
          </View>
        ) : loadError && !data ? (
          <LoadError message="이번 주 운동 기록을 불러오지 못했어요. 네트워크를 확인해주세요." onRetry={load} />
        ) : (
          <>
            {/* 주간 통계 */}
            <View style={styles.statsRow}>
              <WeeklyStat Icon={Dumbbell} value={String(data?.totalWorkouts ?? 0)} label="완료 횟수" />
              <WeeklyStat Icon={Timer} value={String(data?.totalMinutes ?? 0)} label="운동 시간(분)" />
              <WeeklyStat Icon={Flame} value={String(data?.totalCalories ?? 0)} label="소모 열량(kcal)" />
            </View>

            {/* 운동일지 */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>운동일지</Text>

              <View style={styles.summaryCard}>
                <Text style={styles.summaryText}>
                  {data?.totalWorkouts ?? 0}회 완료 · {data?.totalMinutes ?? 0}분 운동
                </Text>
                <ChevronRight size={14} color={COLORS.textMuted} strokeWidth={2} />
              </View>

              {/* 바 차트 - dailyLogs 기준 */}
              <View style={styles.chartContainer}>
                {dailyLogs.length === 0 ? (
                  <Text style={styles.emptyText}>이번 주 운동 기록이 없습니다</Text>
                ) : (
                  dailyLogs.map((d, i) => (
                    <View key={i} style={styles.chartCol}>
                      <View style={styles.barWrapper}>
                        <View
                          style={[
                            styles.bar,
                            {
                              height: d.workoutMinutes > 0
                                ? Math.max((d.workoutMinutes / maxMin) * 80, 8)
                                : 0,
                              backgroundColor: d.today ? COLORS.warning : COLORS.primary,
                            },
                          ]}
                        />
                      </View>
                      <Text style={[styles.chartLabel, d.today && styles.chartLabelToday]}>
                        {d.dayOfWeek}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            </View>

            <SyncTrendCard />

            {/* 운동 상세 */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{detailLabel}</Text>
              {(data?.todayDetails ?? []).length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyText}>오늘 운동 기록이 없습니다</Text>
                </View>
              ) : (
                data!.todayDetails.map((ex) => (
                  <TouchableOpacity
                    accessibilityRole="button"
                    key={ex.sessionId}
                    style={styles.exerciseCard}
                    activeOpacity={0.7}
                    // 측정된 것이 없는 세션은 리포트로 보낸다 — 거기에 «전신이 보이게 다시 시도» 안내가 있다.
                    // 횟수만 재는 종목(측정은 됐고 점수만 없음)은 기존대로 알림만 띄운다.
                    onPress={() => ex.measured !== false && ex.scoreAvailable === false
                      ? Alert.alert(ex.exerciseName, `${ex.setSummary}\n자세 점수는 측정하지 않았습니다.`)
                      : router.push(`/report/${ex.sessionId}` as any)}
                  >
                    <View style={styles.exerciseInfo}>
                      <Text style={styles.exerciseName}>{ex.exerciseName}</Text>
                      <Text style={styles.exerciseSets}>{ex.setSummary}</Text>
                    </View>
                    <View style={styles.detailBadge}>
                      <Text style={styles.detailText}>{ex.measured === false ? '측정 안 됨' : ex.scoreAvailable === false ? '횟수 기록' : '기록 보기'}</Text>
                      <ChevronRight size={14} color={COLORS.textMuted} strokeWidth={2} />
                    </View>
                  </TouchableOpacity>
                ))
              )}
            </View>
          </>
        )}

        <View style={{ height: 80 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function WeekButton({ label, disabled, onPress, Icon }: { label: string; disabled: boolean; onPress: () => void; Icon: typeof ChevronLeft }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.weekBtn, disabled && styles.weekBtnDisabled]}
    >
      <Icon size={20} color={COLORS.text} strokeWidth={2} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: { paddingHorizontal: SPACING.xxl, paddingTop: SPACING.md },
  title: { fontSize: FONT_SIZE.title, fontWeight: '800', color: COLORS.text },

  weekNav: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.xxl,
    paddingVertical: SPACING.lg,
  },
  weekBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  weekBtnDisabled: { opacity: 0.3 },
  weekRange: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text },

  statsRow: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.xxl,
    gap: SPACING.md,
  },
  section: { paddingHorizontal: SPACING.xxl, marginTop: SPACING.xxl },
  sectionTitle: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.md },

  summaryCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  summaryText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.text },

  chartContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 120,
    marginBottom: SPACING.lg,
  },
  chartCol: { flex: 1, alignItems: 'center' },
  barWrapper: { height: 80, justifyContent: 'flex-end' },
  bar: {
    width: 20,
    backgroundColor: COLORS.primary,
    borderRadius: 4,
  },
  chartLabel: { fontSize: 11, color: COLORS.textMuted, marginTop: 4 },
  chartLabelToday: { color: COLORS.warning, fontWeight: '700' },

  exerciseCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
    marginBottom: SPACING.sm,
  },
  exerciseInfo: { flex: 1 },
  exerciseName: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text },
  exerciseSets: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, marginTop: 2 },
  detailBadge: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  detailText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textSecondary },

  loadingBox: {
    paddingVertical: SPACING.xxxl,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textMuted,
    textAlign: 'center',
    paddingVertical: SPACING.xl,
  },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
});
