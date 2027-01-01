/** 내 기록에 묻기(#1684) — 답과 거절을 보여 주고, 실패하면 이유를 보이고 쓴 질문을 남긴다. 보내는 중에는 또 보내지 않는다. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockAsk = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('@/services/recordQuestionService', () => ({ recordQuestionService: { ask: (q: string) => mockAsk(q) } }));

import AskScreen from '@/app/ask';

beforeEach(() => jest.clearAllMocks());
afterEach(cleanup);

it('질문을 다듬어 보내고 답을 질문과 함께 보여 준다', async () => {
  mockAsk.mockResolvedValue({ data: { answered: true, answer: '이번 주에는 2번 운동했어요.' } });
  await render(<AskScreen />);
  await fireEvent.press(screen.getByTestId('ask-send'));
  expect(mockAsk).not.toHaveBeenCalled();

  await fireEvent.changeText(screen.getByTestId('ask-question'), '  이번 주에? ');
  await fireEvent.press(screen.getByTestId('ask-send'));
  await waitFor(() => expect(screen.getByText('이번 주에는 2번 운동했어요.')).toBeTruthy());
  expect(mockAsk).toHaveBeenCalledWith('이번 주에?');
  expect(screen.getByText('이번 주에?')).toBeTruthy();
  expect(screen.getByTestId('ask-question').props.value).toBe('');
});

it('실패하면 서버가 준 이유를 보여 주고 쓴 질문을 남긴다', async () => {
  mockAsk.mockRejectedValue({ response: { status: 429, data: { code: 'RQ002', message: '내일 다시 물어봐 주세요.' } } });
  await render(<AskScreen />);
  await fireEvent.changeText(screen.getByTestId('ask-question'), '이번 주에?');
  await fireEvent.press(screen.getByTestId('ask-send'));
  await waitFor(() => expect(screen.getByText('내일 다시 물어봐 주세요.')).toBeTruthy());
  expect(screen.getByTestId('ask-question').props.value).toBe('이번 주에?');
});

it('답을 기다리는 동안 예시를 눌러도 또 보내지 않는다', async () => {
  let finish: (v: unknown) => void = () => {};
  mockAsk.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  await render(<AskScreen />);
  await fireEvent.press(screen.getByText('지난달보다 나아졌어?'));
  await fireEvent.press(screen.getByText('이번 주에 몇 번 운동했어?'));
  expect(mockAsk).toHaveBeenCalledTimes(1);
  await act(async () => { finish({ data: { answered: true, answer: '비교했어요.' } }); });
  await waitFor(() => expect(screen.getByText('비교했어요.')).toBeTruthy());
});
