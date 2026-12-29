// 리포트 상세 화면(app/report/[id].tsx)의 스타일. 화면 파일이 800줄을 넘어 나눴다(2026-12-09).
import { StyleSheet } from 'react-native';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';

export const styles = StyleSheet.create({
  errorText: { color: COLORS.textSecondary, textAlign: 'center', marginTop: SPACING.xxxl, fontSize: FONT_SIZE.md },
  zeroNote: { color: COLORS.textMuted, fontSize: FONT_SIZE.sm, paddingHorizontal: SPACING.xxl, marginTop: SPACING.md, lineHeight: 20 },
  compareRow: { flexDirection: 'row', gap: SPACING.sm, paddingHorizontal: SPACING.xxl, marginTop: SPACING.md },
  delta: { flex: 1, backgroundColor: COLORS.card, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.cardBorder, padding: SPACING.md, alignItems: 'center' },
  deltaLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  deltaValue: { fontSize: FONT_SIZE.lg, fontWeight: '800', marginTop: 2 },
  trend: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 120, backgroundColor: COLORS.card, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.cardBorder, padding: SPACING.md },
  trendCol: { flex: 1, alignItems: 'center', height: '100%', maxWidth: 28 },
  trendTrack: { flex: 1, width: '100%', justifyContent: 'flex-end' },
  trendBar: { width: '100%', borderRadius: 3 },
  // 칸보다 넓게 잡아야 좁은 막대에서 번호가 두 줄로 꺾이지 않는다
  trendLabel: { fontSize: 10, color: COLORS.textMuted, marginTop: 4, width: 16, textAlign: 'center' },
  trendBarWorst: { borderWidth: 2, borderColor: COLORS.text },
  trendLabelWorst: { color: COLORS.text, fontWeight: '800' },
  trendLabelRejected: { color: COLORS.warning, fontWeight: '800' },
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
  title: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.text },
  date: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },

  // Summary
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.md,
    paddingHorizontal: SPACING.xxl,
    marginTop: SPACING.md,
  },
  summaryCard: {
    width: '47%',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
    alignItems: 'center',
  },
  summaryCardPrimary: { borderColor: COLORS.highlight },
  summaryValue: { fontSize: FONT_SIZE.xxl, fontWeight: '800', color: COLORS.text, marginTop: 4 },
  summaryLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 4 },

  // Section
  section: { paddingHorizontal: SPACING.xxl, marginTop: SPACING.xxl },
  deleteBtn: { alignSelf: 'center', marginTop: SPACING.xxl, paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg },
  deleteText: { color: COLORS.error, fontSize: FONT_SIZE.sm, fontWeight: '600' },
  sectionTitle: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.md },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },

  // 자세 채점 축
  axisCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
  },
  axisScoreRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginBottom: SPACING.sm },
  axisScore: { color: COLORS.emphasis, fontSize: 32, fontWeight: '800' },
  axisGradeBadge: { paddingHorizontal: SPACING.md, paddingVertical: 4, borderRadius: RADIUS.md, backgroundColor: COLORS.decorSurface },
  axisGradeText: { color: COLORS.emphasis, fontWeight: '700', fontSize: FONT_SIZE.sm },
  axisSub: { color: COLORS.textSecondary, fontSize: FONT_SIZE.sm, lineHeight: 20, marginBottom: 4 },
  axisLine: { color: COLORS.text, fontSize: FONT_SIZE.sm, lineHeight: 21, marginTop: 3 },

  // Exercise rows
  exerciseRow: {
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
  exerciseSync: { fontSize: FONT_SIZE.xl, fontWeight: '800' },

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
  barValue: { fontSize: FONT_SIZE.sm, fontWeight: '700', width: 40, textAlign: 'right' },

  // 자세 교정 집계
  feedbackBucket: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
    marginBottom: SPACING.sm,
  },
  feedbackBucketHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  feedbackBucketLabel: {
    fontSize: FONT_SIZE.md,
    fontWeight: '700',
    color: COLORS.text,
  },
  feedbackBucketCount: {
    fontSize: FONT_SIZE.md,
    fontWeight: '800',
    color: COLORS.warning,
  },
  feedbackBucketStat: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
  },

  // Worst
  worstCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
  },
  worstHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.sm },
  worstTitle: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text },
  worstDesc: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary },

  // AI Report
  aiCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
  },
  aiText: { fontSize: FONT_SIZE.md, color: COLORS.text, lineHeight: 24 },
});
