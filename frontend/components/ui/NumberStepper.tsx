import { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';

interface NumberStepperProps {
  /** 화면낭독기가 읽는 이름. 예: «키(cm)» */
  label: string;
  unit: string;
  min: number;
  max: number;
  value: number | null;
  /** 비었거나 숫자가 아니면 null. 범위를 벗어난 값은 그대로 준다 — 막는 것은 부르는 쪽이다. */
  onChange: (value: number | null) => void;
  testID?: string;
}

/**
 * 숫자를 직접 적거나 −/+ 로 1씩 고친다. 빈 값에서 시작할 수 있다 — 비어 있으면 −/+ 는 눌리지 않는다
 * (눌러서 시작하는 값이 있으면 그게 곧 기본값이다).
 */
export default function NumberStepper({ label, unit, min, max, value, onChange, testID }: NumberStepperProps) {
  const [text, setText] = useState(value === null ? '' : String(value));
  const outOfRange = value !== null && (value < min || value > max);
  // 적는 도중(«1» → «170»)에는 빨갛게 하지 않는다. 처음부터 벗어난 값이거나 칸을 벗어났을 때만.
  const [showError, setShowError] = useState(outOfRange);

  const type = (next: string) => {
    if (!/^\d{0,3}(\.\d?)?$/.test(next)) return;
    setText(next);
    setShowError(false);
    onChange(next === '' || next === '.' ? null : Number(next));
  };
  const step = (delta: number) => {
    if (value === null) return;
    const next = Math.min(max, Math.max(min, Math.round((value + delta) * 10) / 10));
    setText(String(next));
    setShowError(false);
    onChange(next);
  };
  const button = (delta: number, sign: string, name: string) => (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${label} ${name}`}
      accessibilityState={{ disabled: value === null }}
      disabled={value === null}
      onPress={() => step(delta)}
      style={[styles.button, value === null && styles.disabled]}
    >
      <Text style={styles.sign}>{sign}</Text>
    </TouchableOpacity>
  );

  return (
    <View>
      <View style={styles.row}>
        {button(-1, '−', '1 줄이기')}
        <View style={styles.field}>
          <TextInput
            accessibilityLabel={label}
            value={text}
            onChangeText={type}
            onBlur={() => setShowError(outOfRange)}
            keyboardType="decimal-pad"
            placeholder="입력"
            placeholderTextColor={COLORS.textPlaceholder}
            selectionColor={COLORS.action}
            style={styles.input}
            maxFontSizeMultiplier={1.2}
            testID={testID}
          />
          <Text style={styles.unit}>{unit}</Text>
        </View>
        {button(1, '+', '1 늘리기')}
      </View>
      <Text style={[styles.hint, showError && styles.error]} accessibilityLiveRegion="polite">
        {min}~{max}{unit} 사이로 입력해주세요
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  button: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.4 },
  sign: { fontSize: FONT_SIZE.xxl, color: COLORS.text },
  field: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: SPACING.xs,
    borderBottomWidth: 2,
    borderBottomColor: COLORS.cardBorder,
  },
  // 웹의 입력칸은 기본 폭이 커서 줄을 밀어낸다 — 폭을 못박는다.
  input: { width: 140, textAlign: 'center', fontSize: FONT_SIZE.hero, fontWeight: '700', color: COLORS.text },
  unit: { fontSize: FONT_SIZE.xl, color: COLORS.textSecondary },
  hint: { marginTop: SPACING.sm, textAlign: 'center', fontSize: FONT_SIZE.sm, color: COLORS.textMuted },
  error: { color: COLORS.error },
});
