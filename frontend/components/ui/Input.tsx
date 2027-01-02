import { useState } from 'react';
import {
  View,
  TextInput,
  Text,
  TouchableOpacity,
  StyleSheet,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import type { Ref } from 'react';
import { Eye, EyeOff, type LucideIcon } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';

interface InputProps extends TextInputProps {
  label?: string;
  /** Lucide 아이콘 컴포넌트. 예: <Input icon={Mail} ... /> */
  icon?: LucideIcon;
  error?: string;
  /** 입력 조건처럼 늘 보이는 한 줄. 오류가 있으면 오류가 그 자리를 쓴다. */
  hint?: string;
  inputRef?: Ref<TextInput>;
  isPassword?: boolean;
  containerStyle?: ViewStyle;
}

export default function Input({
  label,
  icon: Icon,
  error,
  hint,
  inputRef,
  isPassword = false,
  containerStyle,
  ...props
}: InputProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [isFocused, setIsFocused] = useState(false);

  return (
    <View style={containerStyle}>
      {label && <Text style={styles.label}>{label}</Text>}
      <View
        style={[
          styles.inputContainer,
          isFocused && styles.inputFocused,
          error && styles.inputError,
        ]}
      >
        {Icon && (
          <View style={styles.icon}>
            <Icon size={18} color={COLORS.textMuted} strokeWidth={2} />
          </View>
        )}
        <TextInput
          ref={inputRef}
          // 이름은 위의 label, 없으면 자리표시자. 호출하는 쪽이 accessibilityLabel 을 주면 그게 이긴다({...props} 가 뒤).
          accessibilityLabel={label ?? props.placeholder}
          style={styles.input}
          placeholderTextColor={COLORS.textPlaceholder}
          selectionColor={COLORS.action}
          secureTextEntry={isPassword && !showPassword}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          {...props}
        />
        {isPassword && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
            onPress={() => setShowPassword(!showPassword)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            {showPassword ? (
              <EyeOff size={18} color={COLORS.textMuted} strokeWidth={2} />
            ) : (
              <Eye size={18} color={COLORS.textMuted} strokeWidth={2} />
            )}
          </TouchableOpacity>
        )}
      </View>
      {error ? (
        <Text style={styles.errorText} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text>
      ) : (
        hint && <Text style={styles.hintText}>{hint}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    color: COLORS.text,
    fontSize: FONT_SIZE.sm,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    paddingHorizontal: SPACING.lg,
    minHeight: 52,
  },
  inputFocused: {
    borderColor: COLORS.selected,
  },
  inputError: {
    borderColor: COLORS.error,
  },
  icon: {
    marginRight: SPACING.md,
  },
  input: {
    flex: 1,
    color: COLORS.text,
    fontSize: FONT_SIZE.md,
  },
  hintText: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZE.xs,
    marginTop: SPACING.xs,
  },
  errorText: {
    color: COLORS.error,
    fontSize: FONT_SIZE.xs,
    marginTop: SPACING.xs,
  },
});
