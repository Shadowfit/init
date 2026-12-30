import { StyleSheet, TouchableOpacity, View, type StyleProp, type TouchableOpacityProps, type ViewStyle } from 'react-native';
import { COLORS, RADIUS, SPACING } from '@/constants/Colors';

interface CardProps extends Omit<TouchableOpacityProps, 'style'> {
  /** 안쪽 배치와 바깥 여백만 준다. 바탕·테두리·둥글기는 여기서 정한다. 붙여 그릴 내용이면 `padding: 0` */
  style?: StyleProp<ViewStyle>;
}

/**
 * 내용 한 덩어리를 담는 네모(#1554). onPress 를 주면 카드 전체가 버튼이 된다.
 * 입력 칸·고르는 칩·둥근 사진 자리에는 쓰지 않는다 — 모양은 비슷해도 하는 일이 다르다.
 */
export default function Card({ style, onPress, ...rest }: CardProps) {
  if (!onPress) return <View style={[styles.card, style]} {...rest} />;
  return <TouchableOpacity accessibilityRole="button" activeOpacity={0.8} style={[styles.card, style]} onPress={onPress} {...rest} />;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
  },
});
