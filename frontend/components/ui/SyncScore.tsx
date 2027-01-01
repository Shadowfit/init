import { View, Text, StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import { SYNC_LEVEL_LABEL, syncColor, syncLevel, type SyncThresholds } from '@/constants/sync';

interface SyncScoreProps {
  /** 없으면(null) 0% 가 아니라 emptyLabel 을 보인다 */
  rate: number | null | undefined;
  /** 종목별 판정 기준. 모르면 기본 80 / 60 */
  thresholds?: SyncThresholds;
  /** 바탕색 때문에 단계 색을 못 쓸 때만 준다(횟수가 오른 순간의 초록 바탕). 말은 그대로 남는다 */
  color?: string;
  /** 점수가 없을 때의 말. 운동 중이면 «측정 전» */
  emptyLabel?: string;
  /** 끝까지 분석하지 못해 어림한 점수 — 말 뒤에 «참고용» 을 붙인다 */
  rough?: boolean;
  style?: StyleProp<TextStyle>;
  labelStyle?: StyleProp<TextStyle>;
  /** 말을 숫자 옆이 아니라 아래에 둔다 */
  stacked?: boolean;
  maxFontSizeMultiplier?: number;
}

/**
 * 싱크로율 한 개 — 숫자·색·짧은 말을 늘 같이 보인다(#1549). 색을 구분하지 못해도 말로 단계를 안다.
 * 싱크로율이 아닌 점수(3D 비교의 유사도, 깊이·보폭 채점)에는 쓰지 않는다.
 */
export default function SyncScore({ rate, thresholds, color, emptyLabel = '점수 없음', rough = false, style, labelStyle, stacked = false, maxFontSizeMultiplier }: SyncScoreProps) {
  if (rate == null) return <Text style={styles.none} maxFontSizeMultiplier={maxFontSizeMultiplier}>{emptyLabel}</Text>;
  const shown = Math.round(rate);
  const label = `${SYNC_LEVEL_LABEL[syncLevel(rate, thresholds)]}${rough ? ' · 참고용' : ''}`;
  const tint = { color: color ?? syncColor(rate, thresholds) };
  return (
    <View style={stacked ? styles.stacked : styles.row} accessible accessibilityLabel={`싱크로율 ${shown}%, ${label}`}>
      <Text style={[style, tint]} maxFontSizeMultiplier={maxFontSizeMultiplier}>{shown}%</Text>
      <Text style={[styles.label, labelStyle, tint]} maxFontSizeMultiplier={maxFontSizeMultiplier}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  stacked: { alignItems: 'center' },
  label: { fontSize: FONT_SIZE.xs, fontWeight: '700' },
  none: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary },
});
