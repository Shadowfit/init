import { Text, StyleSheet } from 'react-native';
import type { LucideIcon } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import Card from '@/components/ui/Card';
import SyncScore from '@/components/ui/SyncScore';
import { SYNC_LEVEL_LABEL, syncLevel } from '@/constants/sync';

/** 숫자 카드 한 칸 — 홈과 기록 탭이 같이 쓴다. 싱크로율은 value 대신 sync 로 준다(색과 말이 붙는다, null 은 «점수 없음»). */
export default function WeeklyStat({ Icon, label, ...rest }: { Icon: LucideIcon; label: string } & ({ value: string } | { sync: number | null })) {
  const spoken = 'value' in rest
    ? rest.value === '-' ? '기록 없음' : rest.value
    : rest.sync == null ? '점수 없음' : `${Math.round(rest.sync)}%, ${SYNC_LEVEL_LABEL[syncLevel(rest.sync)]}`;
  return (
    <Card style={styles.statCard} accessible accessibilityLabel={`${label} ${spoken}`}>
      <Icon size={18} color={COLORS.decor} strokeWidth={2} />
      {'value' in rest
        ? <Text style={styles.statValue}>{rest.value}</Text>
        : <SyncScore rate={rest.sync} style={styles.statValue} stacked />}
      <Text style={styles.statLabel}>{label}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  statCard: { flex: 1, padding: SPACING.md, alignItems: 'center' },
  statValue: { fontSize: FONT_SIZE.xxl, fontWeight: '700', color: COLORS.text, marginTop: 4 },
  statLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },
});
