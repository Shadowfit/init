/** «지난번 대비» 색 — 조금 줄어든 것은 빨강이 아니다(#1311). */
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { Delta } from '@/components/report/screen/sections';
import { COLORS } from '@/constants/Colors';

const colorOf = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style).color;

it.each([
  [3, '+3%p', COLORS.primary],
  [-5, '-5%p', COLORS.textSecondary],
  [-5.1, '-5.1%p', COLORS.error],
])('싱크로율 변화 %s', async (value, text, color) => {
  await render(<Delta label="싱크로율" value={value} unit="%p" redBelow={-5} />);
  expect(colorOf(text)).toBe(color);
});

it('기준을 주지 않은 항목은 줄어도 빨강이 아니다', async () => {
  await render(<Delta label="칼로리" value={-100} unit="" />);
  expect(colorOf('-100')).toBe(COLORS.textSecondary);
});
