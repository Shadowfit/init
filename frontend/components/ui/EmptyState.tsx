import { View, Text, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import Button from '@/components/ui/Button';
import type { LucideIcon } from '@/components/ui/icons';

interface EmptyStateProps {
  /** 무엇이 없는지 */
  title: string;
  /** 왜 비어 있는지, 언제 채워지는지 */
  message?: string;
  /** 다음에 할 일 하나. 같은 화면에 이미 그 버튼이 있으면 넣지 않는다. */
  action?: { label: string; onPress: () => void };
  Icon?: LucideIcon;
  /** 카드 안에 넣을 때 false — 테두리가 겹치지 않게 한다 */
  card?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * 서버가 «없다» 고 답했을 때만 쓰는 안내. 못 불러온 것은 LoadError, 받는 중은 Loading 이다(#1493).
 * 셋을 같은 모습으로 보이면 사용자가 자기 기록이 사라졌다고 오해한다.
 */
export default function EmptyState({ title, message, action, Icon, card = true, style }: EmptyStateProps) {
  return (
    <View style={[styles.wrap, card && styles.card, style]}>
      {Icon && <Icon size={28} color={COLORS.textMuted} strokeWidth={1.5} />}
      <Text style={styles.title}>{title}</Text>
      {message && <Text style={styles.message}>{message}</Text>}
      {action && <Button title={action.label} onPress={action.onPress} variant="outline" size="sm" style={styles.action} />}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: SPACING.xs, paddingVertical: SPACING.xl, paddingHorizontal: SPACING.lg },
  card: { backgroundColor: COLORS.card, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.cardBorder },
  title: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textSecondary, textAlign: 'center' },
  message: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted, textAlign: 'center', lineHeight: 18 },
  action: { marginTop: SPACING.sm },
});
