/** 모임 초대 거절은 되돌릴 수 없어 한 번 묻는다. */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import GroupsScreenRoute from '@/app/(tabs)/groups';

const mockAlert = jest.fn();
const mockDecline = jest.fn().mockResolvedValue({});
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock('@/constants/features', () => ({ COMMUNITY_ENABLED: true }));
jest.mock('@/components/ui/CommunityRoute', () => ({ children }: { children: React.ReactNode }) => children);
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@/lib/queryClient', () => ({
  queryClient: { invalidateQueries: jest.fn() }, queryKeys: { myGroups: ['g'], myInvitations: ['i'], groupAll: ['group'] }, STALE: {},
}));
jest.mock('@/lib/useFocusQuery', () => ({
  useFocusQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === 'i' ? [{ id: 7, groupName: '새벽반', status: 'PENDING' }] : [],
    loading: false, failed: false, reload: jest.fn(),
  }),
}));
jest.mock('@/services/groupService', () => ({ groupService: { declineInvitation: (id: number) => mockDecline(id) } }));

it('✕ 를 눌러도 바로 거절하지 않고, «거절» 을 고르면 보낸다', async () => {
  await render(<GroupsScreenRoute />);
  await fireEvent.press(screen.getByLabelText('새벽반 초대 거절'));
  expect(mockDecline).not.toHaveBeenCalled();
  const buttons = mockAlert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
  buttons.find((b) => b.text === '거절')!.onPress!();
  await waitFor(() => expect(mockDecline).toHaveBeenCalledWith(7));
});
