/**
 * 공통 입력창의 스크린리더 이름 (문서 38 F6).
 * 자리표시자는 입력하면 사라지고 스크린리더가 이름으로 읽지 않을 수 있다 — 위의 label 을 이름으로 쓴다.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import Input from '@/components/ui/Input';

describe('Input 접근성', () => {
  it('label 을 입력창 이름으로 쓴다', async () => {
    await render(<Input label="이메일" placeholder="example@shadowfit.com" />);
    expect(screen.getByLabelText('이메일')).toBeTruthy();
  });

  it('label 이 없으면 자리표시자를 이름으로 쓴다', async () => {
    await render(<Input placeholder="검색" />);
    expect(screen.getByLabelText('검색')).toBeTruthy();
  });

  it('호출하는 쪽의 accessibilityLabel 이 이긴다', async () => {
    await render(<Input label="이메일" accessibilityLabel="로그인 이메일" />);
    expect(screen.getByLabelText('로그인 이메일')).toBeTruthy();
    expect(screen.queryByLabelText('이메일')).toBeNull();
  });

  it('비밀번호 보기 버튼은 상태에 맞는 이름을 갖는다', async () => {
    await render(<Input label="비밀번호" isPassword />);
    await fireEvent.press(screen.getByLabelText('비밀번호 보기'));
    expect(screen.getByLabelText('비밀번호 숨기기')).toBeTruthy();
  });
});
