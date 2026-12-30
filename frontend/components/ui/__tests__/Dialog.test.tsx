/** 창은 ✕ 와 뒤로 가기로 닫히고, 보내는 중에는 닫히지 않는다(#1554). «움직임 줄이기» 면 떠오르는 움직임이 없다(#1422). */
import React from 'react';
import { AccessibilityInfo, Text, type ModalProps } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

let mockModalProps: ModalProps;
jest.mock('react-native/Libraries/Modal/Modal', () => ({
  __esModule: true,
  default: (props: ModalProps) => { mockModalProps = props; return props.children; },
}));

import Dialog from '@/components/ui/Dialog';

const pressBack = () => mockModalProps.onRequestClose?.({} as never);

afterEach(() => jest.restoreAllMocks());

it('✕ 와 뒤로 가기로 닫는다', async () => {
  const onClose = jest.fn();
  await render(<Dialog visible title="제목" onClose={onClose}><Text>내용</Text></Dialog>);
  await fireEvent.press(screen.getByLabelText('닫기'));
  pressBack();
  expect(onClose).toHaveBeenCalledTimes(2);
});

it('보내는 중에는 닫히지 않는다', async () => {
  const onClose = jest.fn();
  await render(<Dialog visible busy title="제목" onClose={onClose} />);
  await fireEvent.press(screen.getByLabelText('닫기'));
  pressBack();
  expect(onClose).not.toHaveBeenCalled();
});

it('«움직임 줄이기» 를 켜면 움직임 없이 뜬다', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  await render(<Dialog visible title="제목" onClose={jest.fn()} />);
  await waitFor(() => expect(mockModalProps.animationType).toBe('none'));
});
