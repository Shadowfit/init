/** 목록 한 줄 — 눌리는 줄에만 버튼 역할과 «>» 가 붙는다(#1554) */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import ListRow from '@/components/ui/ListRow';

jest.mock('@/components/ui/icons', () => {
  const { Text: T } = jest.requireActual('react-native');
  return { ChevronRight: () => <T>{'>'}</T> };
});

it.each([true, false])('card=%s: 누르면 불리고, 누를 것이 없으면 버튼이 아니다', async (card) => {
  const onPress = jest.fn();
  const { rerender } = await render(<ListRow card={card} title="이용약관" sub="설명" onPress={onPress} />);
  await fireEvent.press(screen.getByRole('button'));
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(screen.getByText('>')).toBeTruthy();

  await rerender(<ListRow card={card} title="이용약관" sub="설명" right={<Text>값</Text>} />);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText('>')).toBeNull();
  expect(screen.getByText('값')).toBeTruthy();
});

it('막힌 줄은 눌리지 않는다', async () => {
  const onPress = jest.fn();
  await render(<ListRow card={false} title="차단" disabled onPress={onPress} />);
  await fireEvent.press(screen.getByText('차단'));
  expect(onPress).not.toHaveBeenCalled();
});
