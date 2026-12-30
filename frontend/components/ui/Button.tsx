import {
  TouchableOpacity,
  Text,
  StyleSheet,
  ActivityIndicator,
  type ViewStyle,
  type TextStyle,
} from 'react-native';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'outline' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
  icon?: React.ReactNode;
  /** 화면 흐름 시험(Maestro, .maestro/)이 이 버튼을 찾는 이름. 안드로이드에서는 resource-id 가 된다. */
  testID?: string;
}

export default function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'lg',
  loading = false,
  disabled = false,
  style,
  textStyle,
  icon,
  testID,
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <TouchableOpacity
      accessibilityRole="button"
      // 로딩 중에는 글자가 빙글이로 바뀐다 — 이름을 따로 주지 않으면 이름 없는 버튼이 된다.
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={[
        styles.base,
        styles[`size_${size}`],
        styles[`variant_${variant}`],
        isDisabled && styles.disabled,
        style,
      ]}
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.8}
      testID={testID}
    >
      {loading ? (
        <ActivityIndicator
          color={variant === 'primary' ? COLORS.onAction : COLORS.action}
          size="small"
        />
      ) : (
        <>
          {icon}
          <Text
            style={[
              styles.text,
              styles[`text_${variant}`],
              styles[`textSize_${size}`],
              textStyle,
            ]}
          >
            {title}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.xs, // 큰 글씨로 두 줄이 되면 버튼이 늘어난다(#1422)
  },

  // Sizes
  size_sm: {
    minHeight: 40,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADIUS.sm,
  },
  size_md: {
    minHeight: 48,
    paddingHorizontal: SPACING.xl,
    borderRadius: RADIUS.md,
  },
  size_lg: {
    minHeight: 56,
    paddingHorizontal: SPACING.xxl,
    borderRadius: RADIUS.md,
  },

  // Variants
  variant_primary: {
    backgroundColor: COLORS.action,
  },
  variant_outline: {
    backgroundColor: COLORS.transparent,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  variant_ghost: {
    backgroundColor: COLORS.transparent,
  },

  disabled: {
    opacity: 0.5,
  },

  // Text
  text: {
    flexShrink: 1,
    textAlign: 'center',
    fontWeight: '700',
  },
  text_primary: {
    color: COLORS.onAction,
  },
  text_outline: {
    color: COLORS.text,
  },
  text_ghost: {
    color: COLORS.action,
  },

  textSize_sm: { fontSize: FONT_SIZE.sm },
  textSize_md: { fontSize: FONT_SIZE.md },
  textSize_lg: { fontSize: FONT_SIZE.lg },
});
