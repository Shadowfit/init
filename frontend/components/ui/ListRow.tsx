import type { ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import { ChevronRight, type LucideIcon } from '@/components/ui/icons';
import Card from '@/components/ui/Card';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';

interface ListRowProps {
  title: string;
  sub?: string | null;
  Icon?: LucideIcon;
  /** 제목 옆의 짧은 표시(«새 답변») */
  badge?: string;
  /** 오른쪽 끝의 값이나 버튼. 줄어들지 않으니 짧게 쓴다 */
  right?: ReactNode;
  /** 줄 전체를 누른다. 주면 오른쪽에 «>» 가 붙고, 없으면 붙지 않는다 */
  onPress?: () => void;
  disabled?: boolean;
  /** 창 안처럼 이미 바탕이 있는 곳에서는 false */
  card?: boolean;
  accessibilityLabel?: string;
  /** 바깥 여백만 준다 */
  style?: StyleProp<ViewStyle>;
}

/**
 * 목록 한 줄(#1554) — 제목, 설명, 오른쪽 값. «>» 는 눌리는 줄에만 붙는다.
 * 여러 개 중 고르는 줄(라디오·체크)과 글 속의 짧은 링크에는 쓰지 않는다.
 */
export default function ListRow({ title, sub, Icon, badge, right, onPress, disabled, card = true, accessibilityLabel, style }: ListRowProps) {
  const content = (
    <>
      {Icon && <Icon size={18} color={COLORS.decor} strokeWidth={2} />}
      <View style={styles.texts}>
        <View style={styles.titleRow}>
          <Text style={styles.title} numberOfLines={2}>{title}</Text>
          {badge && <Text style={styles.badge}>{badge}</Text>}
        </View>
        {!!sub && <Text style={styles.sub} numberOfLines={2}>{sub}</Text>}
      </View>
      {right}
      {onPress && <ChevronRight size={16} color={COLORS.textMuted} strokeWidth={2} />}
    </>
  );
  if (card) {
    return <Card style={[styles.row, styles.card, style]} onPress={onPress} disabled={disabled} accessibilityLabel={accessibilityLabel}>{content}</Card>;
  }
  if (!onPress) return <View style={[styles.row, style]}>{content}</View>;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      activeOpacity={0.7}
      disabled={disabled}
      onPress={onPress}
      style={[styles.row, style]}
    >
      {content}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 48 },
  card: { minHeight: 56, paddingVertical: SPACING.md },
  texts: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  title: { flexShrink: 1, fontSize: FONT_SIZE.md, fontWeight: '600', color: COLORS.text },
  badge: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.highlight },
  sub: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, marginTop: 2 },
});
