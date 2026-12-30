import { Text, StyleSheet } from 'react-native';
import type { LucideIcon } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import Card from '@/components/ui/Card';

/** 기록 탭의 숫자 카드 한 칸 — 이번 주와 지난 주 화면이 같이 쓴다. */
export default function WeeklyStat({ Icon, value, label }: { Icon: LucideIcon; value: string; label: string }) {
  return (
    <Card style={styles.statCard} accessible accessibilityLabel={`${label} ${value}`}>
      <Icon size={18} color={COLORS.decor} strokeWidth={2} />
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  statCard: { flex: 1, padding: SPACING.md, alignItems: 'center' },
  statValue: { fontSize: FONT_SIZE.xxl, fontWeight: '700', color: COLORS.text, marginTop: 4 },
  statLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },
});
