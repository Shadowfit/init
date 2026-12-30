// 홈 화면(app/(tabs)/index.tsx)의 스타일. 화면 파일이 700줄을 넘어 나눴다(2026-12-09).
import { StyleSheet } from 'react-native';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';

export const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.xxl,
    paddingVertical: SPACING.md,
  },
  appTitle: { fontSize: FONT_SIZE.xl, fontWeight: '700', color: COLORS.brand },
  appSubtitle: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },

  statsRow: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.xxl,
    gap: SPACING.md,
    marginVertical: SPACING.md,
  },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.md,
    alignItems: 'center',
  },
  statCardHighlight: { borderColor: COLORS.highlight },
  statValue: { fontSize: FONT_SIZE.xl, fontWeight: '700', color: COLORS.text, marginTop: 4 },
  statValueHighlight: { color: COLORS.emphasis },
  statLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },

  // 나의 운동 약속
  goalCard: {
    marginHorizontal: SPACING.xxl,
    marginBottom: SPACING.lg,
    padding: SPACING.xl,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
  },
  goalHeading: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  goalEyebrow: { color: COLORS.textSecondary, fontSize: FONT_SIZE.sm, fontWeight: '700' },
  goalTitle: { color: COLORS.text, fontSize: FONT_SIZE.xl, fontWeight: '700', marginTop: SPACING.md },
  goalDescription: { color: COLORS.textSecondary, fontSize: FONT_SIZE.sm, lineHeight: 20, marginTop: SPACING.sm },
  goalTrack: { height: 9, borderRadius: RADIUS.full, backgroundColor: COLORS.surfaceLight, overflow: 'hidden', marginTop: SPACING.lg },
  goalFill: { height: '100%', backgroundColor: COLORS.progress, borderRadius: RADIUS.full },
  goalOptions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.lg },
  goalOption: { flex: 1, borderWidth: 1, borderColor: COLORS.cardBorder, borderRadius: RADIUS.sm, paddingVertical: SPACING.md, alignItems: 'center' },
  goalOptionSelected: { borderColor: COLORS.selected, backgroundColor: COLORS.selectedSurface },
  goalOptionText: { color: COLORS.text, fontSize: FONT_SIZE.md, fontWeight: '700' },
  goalEditButton: { alignSelf: 'flex-start', marginTop: SPACING.md, paddingVertical: SPACING.sm },
  goalEditText: { color: COLORS.action, fontSize: FONT_SIZE.sm, fontWeight: '700' },
  goalActions: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg },
  goalDeleteText: { color: COLORS.textMuted, fontSize: FONT_SIZE.sm, fontWeight: '700' },
  goalFootnote: { color: COLORS.textMuted, fontSize: FONT_SIZE.xs, marginTop: SPACING.md, lineHeight: 17 },

  // 친구 운동 현황
  friendsSection: { paddingHorizontal: SPACING.xxl, marginBottom: SPACING.lg },
  friendsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: SPACING.sm },
  friendsTitle: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text },
  friendsSub: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },
  friendsMore: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.action },
  friendsAll: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: SPACING.sm },
  friendsAllText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.action },
  headerIcons: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg },
  badge: {
    position: 'absolute',
    top: -5,
    right: -7,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: COLORS.error,
    borderWidth: 1.5,
    borderColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 10, fontWeight: '700', color: COLORS.white },

  calendarContainer: {
    marginHorizontal: SPACING.xxl,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  calendar: { borderRadius: RADIUS.lg },

  dateInfo: { paddingHorizontal: SPACING.xxl, paddingVertical: SPACING.lg },
  dateInfoText: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary },
  dailyLoading: { minHeight: 24 },
  noRecordText: { fontSize: FONT_SIZE.sm, color: COLORS.textMuted, marginTop: 4 },
  dailyCountText: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, fontWeight: '700', marginTop: 4 },

  // 일별 운동 카드
  dailyCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    marginHorizontal: SPACING.xxl,
    marginBottom: SPACING.sm,
  },
  dailyCardLeft: { flex: 1 },
  dailyCardName: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text },
  dailyCardSets: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },
  dailyCardRight: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  dailyCardSync: { fontSize: FONT_SIZE.lg, fontWeight: '700' },
  dailyCardCountOnly: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textSecondary },

  scrollContent: {
    paddingBottom: SPACING.xxxl,
  },

  // 촬영 가이드
  guideBox: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    marginHorizontal: SPACING.xxl,
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  guideHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.xs,
  },
  guideHeader: {
    fontSize: FONT_SIZE.sm,
    fontWeight: '700',
    color: COLORS.text,
  },
  guideItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  guideText: {
    flex: 1,
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
    lineHeight: 20,
  },

  startBtn: {
    marginHorizontal: SPACING.xxl,
    marginBottom: SPACING.lg,
  },
});
