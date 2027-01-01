/** 게시 주소가 없으면 «보기» 가 앱 안의 초안 화면을 열고, 화면에 초안 표시가 붙는지. */
import { render, screen } from '@testing-library/react-native';
import LegalScreen from '@/app/legal/[doc]';
import { openLegalDocument } from '@/utils/legalLinks';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
  useRouter: () => ({ back: jest.fn() }),
  useLocalSearchParams: () => ({ doc: 'privacy' }),
}));

it('«보기» 는 초안 화면으로 보낸다', async () => {
  await openLegalDocument('terms');
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/legal/[doc]', params: { doc: 'terms' } });
});

it('초안 표시와 처리방침 본문을 보여 준다', async () => {
  await render(<LegalScreen />);
  expect(screen.getByText(/초안 — 법률 검토를 받기 전/)).toBeTruthy();
  expect(screen.getByText('1. 수집하는 개인정보')).toBeTruthy();
  expect(screen.queryByText(/게시하거나 배포하지 않습니다/)).toBeNull();
}, 120_000);
