/** 오픈소스 라이선스 화면 — 이름을 누르면 저작권 표시와 원문이 펼쳐지는지. */
import { fireEvent, render, screen } from '@testing-library/react-native';
import LicensesScreen from '@/app/licenses';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));

it('이름을 누르면 저작권 표시와 원문이 나오고, 다시 누르면 접힌다', async () => {
  await render(<LicensesScreen />);
  const row = screen.getByRole('button', { name: /^@babel\/runtime/ });
  expect(screen.queryByText(/Permission is hereby granted/)).toBeNull();
  await fireEvent.press(row);
  expect(screen.getByText(/Sebastian McKenzie[\s\S]*Permission is hereby granted/)).toBeTruthy();
  await fireEvent.press(row);
  expect(screen.queryByText(/Permission is hereby granted/)).toBeNull();
});
