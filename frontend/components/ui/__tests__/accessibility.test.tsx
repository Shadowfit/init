/** 공용 컴포넌트가 스크린리더에 역할·이름·상태를 알리는지 (문서 38 F6). */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import TabSwitch from '@/components/ui/TabSwitch';
import { MemberRow } from '@/components/group/screen/sections';

it('Button — 로딩 중에도 이름이 있고, 바쁨·비활성을 알린다', async () => {
  const view = await render(<Button title="저장" onPress={() => {}} />);
  expect(screen.getByRole('button', { name: '저장' })).toBeTruthy();
  await view.rerender(<Button title="저장" onPress={() => {}} loading />);
  expect(screen.queryByText('저장')).toBeNull(); // 글자는 빙글이로 바뀐다
  expect(screen.getByRole('button', { name: '저장', disabled: true, busy: true })).toBeTruthy();
});

it('TabSwitch — 지금 고른 탭을 알린다', async () => {
  const onTabChange = jest.fn();
  await render(<TabSwitch tabs={['로그인', '회원가입']} activeIndex={0} onTabChange={onTabChange} />);
  expect(screen.getByRole('tab', { name: '로그인', selected: true })).toBeTruthy();
  await fireEvent.press(screen.getByRole('tab', { name: '회원가입', selected: false }));
  expect(onTabChange).toHaveBeenCalledWith(1);
});

it('Input — 오류 문구를 경고로 알린다', async () => {
  await render(<Input label="이메일" error="이메일을 입력해주세요" />);
  expect(screen.getByRole('alert')).toHaveTextContent('이메일을 입력해주세요');
});

it('멤버 줄 — 나는 버튼이 아니고, 차단한 사람은 그렇게 읽힌다', async () => {
  const members = [{ memberId: 1, username: '지호', role: 'OWNER' }, { memberId: 2, username: '민서', role: 'MEMBER' }] as never;
  const props = { members, meId: 1, onPressMember: jest.fn(), onInvite: jest.fn() };
  const view = await render(<MemberRow {...props} blockedIds={new Set()} />);
  expect(screen.getByLabelText('지호 (나), 그룹장').props.accessibilityRole).toBe('text');
  expect(screen.getByRole('button', { name: '민서' })).toBeTruthy();
  await view.rerender(<MemberRow {...props} blockedIds={new Set([2])} />);
  expect(screen.getByRole('button', { name: '민서, 차단함' })).toBeTruthy();
});
