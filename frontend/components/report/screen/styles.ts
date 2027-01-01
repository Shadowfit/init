// 리포트 상세 화면(app/report/[id].tsx)의 스타일. 화면 파일이 800줄을 넘어 나눴다(2026-12-09).
import { StyleSheet } from 'react-native';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';

export const styles = StyleSheet.create({
  errorText: { color: COLORS.textSecondary, textAlign: 'center', marginTop: SPACING.xxxl, fontSize: FONT_SIZE.md },
  zeroNote: { color: COLORS.textMuted, fontSize: FONT_SIZE.sm, paddingHorizontal: SPACING.xxl, marginTop: SPACING.md, lineHeight: 20 },
  compareRow: { flexDirection: 'row', gap: SPACING.sm, paddingHorizontal: SPACING.xxl, marginTop: SPACING.md },
  delta: { flex: 1 },
  deltaLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  deltaValue: { fontSize: FONT_SIZE.lg, fontWeight: '500', marginTop: 4 },
  trend: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 176 },
  trendLine: { position: 'absolute', left: -2, right: -2, height: 1, backgroundColor: COLORS.textMuted, opacity: 0.4 },
  trendCol: { flex: 1, alignItems: 'center', height: '100%', maxWidth: 28 },
  trendTrack: { flex: 1, width: '100%', justifyContent: 'flex-end' },
  trendBar: { width: '100%', borderRadius: 3 },
  // 칸보다 넓게 잡아야 좁은 막대에서 번호가 두 줄로 꺾이지 않는다
  trendLabel: { fontSize: 10, color: COLORS.textMuted, marginTop: 4, width: 16, textAlign: 'center' },
  trendBarWorst: { borderWidth: 2, borderColor: COLORS.text },
  trendLabelWorst: { color: COLORS.text, fontWeight: '700' },
  trendLabelRejected: { color: COLORS.warning, fontWeight: '700' },
  rejectedNote: { color: COLORS.warning },
  trendNote: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: SPACING.sm },
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.xxl,
    paddingVertical: SPACING.md,
  },
  title: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text },
  date: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },

  // Summary
  summary: { paddingHorizontal: SPACING.xxl, marginTop: SPACING.xxl, gap: SPACING.lg },
  summaryRate: { fontSize: FONT_SIZE.hero, fontWeight: '700', fontVariant: ['tabular-nums'] },
  summaryLevel: { fontSize: FONT_SIZE.md },
  summaryLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 4 },
  statRow: { flexDirection: 'row', gap: SPACING.sm },
  stat: { flex: 1 },
  statValue: { fontSize: FONT_SIZE.lg, fontWeight: '500', color: COLORS.text, fontVariant: ['tabular-nums'] },

  // Section — 카드 대신 가는 선으로 나눈다
  actions: { paddingHorizontal: SPACING.xxl, marginTop: SPACING.xl },
  section: { marginHorizontal: SPACING.xxl, marginTop: SPACING.xxl, paddingTop: SPACING.xl, borderTopWidth: 1, borderTopColor: COLORS.divider },
  deleteBtn: { alignSelf: 'center', justifyContent: 'center', minHeight: 48, marginTop: SPACING.xxl, paddingHorizontal: SPACING.lg },
  deleteText: { color: COLORS.error, fontSize: FONT_SIZE.sm, fontWeight: '500' },
  sectionTitle: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.md },

  // 자세 채점 축
  axisScoreRow: { flexDirection: 'row', alignItems: 'baseline', gap: SPACING.sm, marginBottom: SPACING.sm },
  axisScore: { color: COLORS.text, fontSize: FONT_SIZE.title, fontWeight: '700' },
  axisGradeText: { color: COLORS.textSecondary, fontWeight: '500', fontSize: FONT_SIZE.md },
  axisSub: { color: COLORS.textSecondary, fontSize: FONT_SIZE.sm, lineHeight: 20, marginBottom: 4 },
  axisLine: { color: COLORS.text, fontSize: FONT_SIZE.sm, lineHeight: 21, marginTop: 4 },

  // Exercise rows
  exerciseRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.sm },
  exerciseInfo: { flex: 1 },
  exerciseName: { fontSize: FONT_SIZE.md, fontWeight: '500', color: COLORS.text },
  exerciseSets: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, marginTop: 2 },
  exerciseSync: { fontSize: FONT_SIZE.xl, fontWeight: '700' },

  // Bar gauge
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.md,
    gap: SPACING.sm,
  },
  barLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, width: 80 },
  barBg: { flex: 1, height: 8, backgroundColor: COLORS.surfaceLight, borderRadius: 4 },
  barFill: { height: 8, borderRadius: 4 },
  barValue: { fontSize: FONT_SIZE.sm, fontWeight: '500', width: 40, textAlign: 'right' },

  // 자세 교정 집계
  feedbackBucket: { paddingVertical: SPACING.sm },
  feedbackBucketHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  feedbackBucketLabel: {
    fontSize: FONT_SIZE.md,
    fontWeight: '500',
    color: COLORS.text,
  },
  feedbackBucketCount: {
    fontSize: FONT_SIZE.md,
    fontWeight: '500',
    color: COLORS.warning,
  },
  feedbackBucketStat: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
  },

  // Worst
  worstTitle: { fontSize: FONT_SIZE.md, fontWeight: '500', color: COLORS.text, marginBottom: 4 },
  worstDesc: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary },

  // AI Report
  aiText: { fontSize: FONT_SIZE.md, color: COLORS.text, lineHeight: 24 },
});
