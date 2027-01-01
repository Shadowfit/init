/** 싱크로율의 색과 말 — 경계 점수와 점수가 없을 때(#1549) */
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import SyncScore from '@/components/ui/SyncScore';
import { COLORS } from '@/constants/Colors';

const colorOf = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style).color;

it.each([
  [80, '80%', '좋아요', COLORS.syncHigh],
  [79.6, '80%', '좋아요', COLORS.syncHigh],
  [79.4, '79%', '조금 더', COLORS.syncMid],
  [60, '60%', '조금 더', COLORS.syncMid],
  [59, '59%', '다시 보기', COLORS.syncLow],
  [0, '0%', '다시 보기', COLORS.syncLow],
])('%s 은 %s %s', async (rate, shown, label, color) => {
  await render(<SyncScore rate={rate} />);
  expect(colorOf(shown)).toBe(color);
  expect(colorOf(label)).toBe(color);
});

it('종목의 기준이 있으면 그것을 쓴다', async () => {
  await render(<SyncScore rate={72} thresholds={{ good: 70, warn: 50 }} />);
  expect(screen.getByLabelText('싱크로율 72%, 좋아요')).toBeTruthy();
});

it('점수가 없으면 0% 가 아니라 말로 알린다', async () => {
  await render(<SyncScore rate={null} />);
  expect(screen.getByText('점수 없음')).toBeTruthy();
});

it('어림한 점수는 단계를 그대로 두고 «참고용» 을 붙인다', async () => {
  await render(<SyncScore rate={72} rough />);
  expect(screen.getByText('조금 더 · 참고용')).toBeTruthy();
});
