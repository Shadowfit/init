import { useEffect } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { X } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';

export interface WorkoutNotice {
  /** info 는 잠시 뒤 저절로 사라진다. error 는 닫거나 운동을 다시 시작할 때까지 남는다 */
  kind: 'info' | 'error';
  title: string;
  message?: string | null;
}

/** 운동을 이어 하는 동안 숫자판을 오래 가리지 않게 한다. Claude 선택(사용자 미확정) — 읽는 시간을 재지 않았다. */
export const NOTICE_INFO_MS = 8000;

/** 운동 화면 안에 보이는 안내 — 알림창과 달리 하던 일을 막지 않는다(#1494). */
export default function WorkoutNoticeCard({ notice, onDismiss }: { notice: WorkoutNotice; onDismiss: () => void }) {
  useEffect(() => {
    // accessibilityLiveRegion 은 안드로이드에만 있다.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility([notice.title, notice.message].filter(Boolean).join('. '));
    if (notice.kind !== 'info') return;
    const t = setTimeout(onDismiss, NOTICE_INFO_MS);
    return () => clearTimeout(t);
  }, [notice, onDismiss]);

  const color = notice.kind === 'error' ? COLORS.error : COLORS.highlight;
  return (
    <View style={[styles.card, { borderColor: color }]} accessibilityLiveRegion="assertive" testID="workout-notice">
      <View style={styles.body}>
        <Text style={styles.title} accessibilityRole="alert" lineBreakStrategyIOS="hangul-word">{notice.title}</Text>
        {!!notice.message && <Text style={styles.message} lineBreakStrategyIOS="hangul-word">{notice.message}</Text>}
      </View>
      <TouchableOpacity onPress={onDismiss} style={styles.close} accessibilityRole="button" accessibilityLabel="안내 닫기">
        <X size={20} color={COLORS.text} strokeWidth={2} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.md,
    paddingLeft: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.lg,
    borderWidth: 2,
    backgroundColor: COLORS.surface,
  },
  body: { flex: 1, gap: SPACING.xs, paddingVertical: SPACING.xs },
  title: { fontSize: FONT_SIZE.xl, fontWeight: '700', color: COLORS.text },
  message: { fontSize: FONT_SIZE.md, lineHeight: 22, color: COLORS.textSecondary },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
