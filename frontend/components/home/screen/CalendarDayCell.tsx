import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import type { DayProps } from 'react-native-calendars/src/calendar/day';
import type { DateData } from 'react-native-calendars';
import { COLORS, FONT_SIZE } from '@/constants/Colors';

/**
 * 홈 달력의 날짜 칸. 기본 점은 색으로만 단계를 가려서, 색 대신 모양으로도 읽히는 기호를 숫자 아래에 찍는다(#1549).
 * 화면 읽기 문구는 달력이 만들어 accessibilityLabel 로 내려준다.
 */
type Props = Omit<DayProps, 'date' | 'marking'> & {
  marking?: DayProps['marking'] & { symbol?: string };
  date?: DateData;
  accessibilityLabel?: string;
  children?: React.ReactNode;
};

export default function CalendarDayCell({ date, state, marking, onPress, accessibilityLabel, children, testID }: Props) {
  const selected = marking?.selected;
  const color = selected
    ? COLORS.onSelected
    : state === 'disabled' ? COLORS.textMuted : state === 'today' ? COLORS.emphasis : COLORS.text;
  return (
    <TouchableOpacity
      testID={testID}
      style={[styles.cell, selected && styles.selected]}
      onPress={() => date && onPress?.(date)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Text allowFontScaling={false} style={[styles.number, { color }]}>{children}</Text>
      <Text allowFontScaling={false} style={[styles.symbol, { color: selected ? COLORS.onSelected : marking?.dotColor }]}>
        {marking?.symbol ?? ' '}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  cell: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  selected: { backgroundColor: COLORS.selected },
  number: { fontSize: FONT_SIZE.md, lineHeight: 19 },
  symbol: { fontSize: FONT_SIZE.xs, lineHeight: 12 },
});
