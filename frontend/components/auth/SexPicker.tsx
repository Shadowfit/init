import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';

export type SexOption = 'MALE' | 'FEMALE' | 'NONE';

const SEX_OPTIONS: { key: SexOption; label: string }[] = [
  { key: 'MALE', label: '남성' },
  { key: 'FEMALE', label: '여성' },
  { key: 'NONE', label: '선택안함' },
];

/** 가입 화면의 성별 고르기 — 이메일 가입과 구글·카카오 가입이 같이 쓴다. */
export default function SexPicker({ value, onChange }: { value: SexOption; onChange: (sex: SexOption) => void }) {
  return (
    <>
      <Text style={styles.fieldLabel}>성별</Text>
      <View style={styles.sexRow}>
        {SEX_OPTIONS.map((opt) => (
          <TouchableOpacity
            accessibilityRole="radio"
            accessibilityLabel={`성별 ${opt.label}`}
            accessibilityState={{ checked: value === opt.key }}
            key={opt.key}
            style={[styles.sexChip, value === opt.key && styles.sexChipActive]}
            onPress={() => onChange(opt.key)}
            activeOpacity={0.7}
          >
            <Text style={[styles.sexChipLabel, value === opt.key && styles.sexChipLabelActive]}>{opt.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  fieldLabel: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  sexRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  sexChip: {
    flex: 1,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
  },
  sexChipActive: {
    borderColor: COLORS.selected,
    backgroundColor: COLORS.selectedSurface ?? COLORS.surface,
  },
  sexChipLabel: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  sexChipLabelActive: {
    color: COLORS.selected,
    fontWeight: '700',
  },
});
