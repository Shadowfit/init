// 운동 화면(app/(tabs)/exercise.tsx)의 스타일. 화면 파일이 1,100줄을 넘어 나눴다(2026-12-09).
import { StyleSheet } from 'react-native';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';

export const styles = StyleSheet.create({
  exercisePicker: { flexDirection: 'row', gap: 8, marginHorizontal: 20, marginTop: 12 },
  exerciseChoice: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.6)', borderWidth: 1, borderColor: 'transparent' },
  setPicker: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 20, marginTop: 8 },
  setPickerLabel: { color: COLORS.text, fontWeight: '700', marginRight: 2 },
  setChoice: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.6)', borderWidth: 1, borderColor: 'transparent' },
  exerciseSelected: { borderColor: COLORS.selected },
  exerciseChoiceText: { color: COLORS.text, fontWeight: '700' },
  lungePanel: { margin: 20, padding: 16, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.75)', gap: 8 },
  lungeTitle: { color: COLORS.emphasis, fontSize: FONT_SIZE.lg, fontWeight: '700' },
  container: { flex: 1, backgroundColor: COLORS.black },
  center: {
    flex: 1,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.xxl,
  },
  permText: { color: COLORS.textSecondary, fontSize: FONT_SIZE.md },
  permTitle: {
    color: COLORS.text,
    fontSize: FONT_SIZE.lg,
    fontWeight: '700',
    marginTop: SPACING.xl,
  },
  permDesc: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZE.sm,
    textAlign: 'center',
    marginTop: SPACING.sm,
  },

  camera: { flex: 1 },
  cameraErrorPanel: {
    position: 'absolute',
    top: '32%',
    left: SPACING.lg,
    right: SPACING.lg,
    zIndex: 20,
    padding: SPACING.xl,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
  },

  // Top overlay
  topOverlay: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
  },
  topRight: { flexDirection: 'row', gap: SPACING.md },
  iconBtnActive: { backgroundColor: 'rgba(255,255,255,0.35)' },
  gridLine: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.45)' },
  gridV: { top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
  gridH: { left: 0, right: 0, height: StyleSheet.hairlineWidth },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Bottom overlay
  bottomOverlay: {
    position: 'absolute',
    bottom: 30,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xxl,
  },
  bottomCenter: { alignItems: 'center', flex: 1 },
  recordBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 4,
    borderColor: COLORS.white,
    justifyContent: 'center',
    alignItems: 'center',
  },
  startFill: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.action,
    justifyContent: 'center',
    alignItems: 'center',
  },
  startText: { color: COLORS.onAction, fontSize: FONT_SIZE.lg, fontWeight: '700' },

  refVideoBtn: {
    position: 'absolute',
    right: SPACING.xxl,
    bottom: 10,
    alignItems: 'center',
    gap: 4,
  },
  checkBtn: {
    position: 'absolute',
    left: SPACING.xxl,
    bottom: 10,
    alignItems: 'center',
    gap: 4,
  },
  refVideoText: { color: COLORS.textSecondary, fontSize: FONT_SIZE.xs },

  // 3D 시범 패널
  demoPanel: {
    position: 'absolute',
    left: SPACING.lg,
    right: SPACING.lg,
    top: '20%',
    height: 340,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    backgroundColor: 'rgba(13,15,21,0.94)',
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  demoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: SPACING.lg,
    paddingRight: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  demoTitle: { color: COLORS.text, fontSize: FONT_SIZE.md, fontWeight: '700' },
  demoClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },

  // 촬영 가이드
  guideToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    backgroundColor: 'rgba(0,0,0,0.6)',
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.sm,
    borderRadius: RADIUS.sm,
    minHeight: 44,
  },
  guideToggleText: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
  },
  guidePanel: {
    backgroundColor: 'rgba(0,0,0,0.6)',
    marginHorizontal: SPACING.lg,
    marginTop: 4,
    borderRadius: RADIUS.sm,
    padding: SPACING.md,
    gap: SPACING.xs,
  },
  guideRow: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
    lineHeight: 20,
  },

});
