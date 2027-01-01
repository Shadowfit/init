import { act, fireEvent, screen } from '@testing-library/react-native';

type Button = { text: string; onPress?: () => void };

/** 종료 버튼을 누르고 확인창에서 «종료하고 리포트 보기» 를 고른다. 확인창 호출은 지운다 — 뒤의 단언이 다른 알림만 보게. */
export async function pressStop(alert: jest.Mock) {
  await fireEvent.press(screen.getByLabelText('운동 종료'));
  const buttons = alert.mock.calls[alert.mock.calls.length - 1][2] as Button[];
  alert.mockClear();
  await act(async () => {
    buttons.find((b) => b.text === '종료하고 리포트 보기')?.onPress?.();
  });
}
