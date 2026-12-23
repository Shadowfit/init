/**
 * 공유 시트의 사진 고르기 — 저장소 권한을 묻지 않고 바로 사진 선택창을 연다.
 *
 * 저장소 권한은 app.json 의 blockedPermissions 로 빼 두었다. 그래서 권한을 물으면 안드로이드 12 이하에서 항상 거절되고,
 * 거절되면 돌아가던 예전 코드에서는 사진을 고를 수 없었다.
 */
import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react-native';

const mockRequest = jest.fn(() => Promise.resolve({ granted: false }));
const mockLaunch = jest.fn();

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: () => mockRequest(),
  launchImageLibraryAsync: (...a: unknown[]) => mockLaunch(...a),
}));
jest.mock('@/services/groupService', () => ({
  groupService: {
    listMine: jest.fn(() => Promise.resolve({ data: [{ id: 3, name: '아침 스쿼트' }] })),
    getSharedGroupIds: jest.fn(() => Promise.resolve({ data: [] })),
  },
}));

import ShareSessionSheet from '@/components/social/ShareSessionSheet';

it('권한을 묻지 않고 사진 선택창을 열어 고른 사진을 보여 준다', async () => {
  mockLaunch.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.jpg', mimeType: 'image/jpeg' }] });
  await render(<ShareSessionSheet visible sessionId={7} defaultCaption="완료" onClose={jest.fn()} />);

  await waitFor(() => expect(screen.getByText('아침 스쿼트')).toBeTruthy());
  fireEvent.press(screen.getByText('사진 추가'));

  await waitFor(() => expect(screen.getByLabelText('사진 빼기')).toBeTruthy());
  expect(mockLaunch).toHaveBeenCalledTimes(1);
  expect(mockRequest).not.toHaveBeenCalled();
});
