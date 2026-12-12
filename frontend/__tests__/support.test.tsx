/**
 * 문의하기 — 주소가 있으면 메일 앱을, 없거나 메일 앱이 없으면 안내를 띄운다.
 */
import { Linking } from 'react-native';

const mockAlert = jest.fn();
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...args: unknown[]) => mockAlert(...args) } }));

import { openSupportEmail, supportMailto } from '@/utils/support';

beforeEach(() => {
  mockAlert.mockReset();
  jest.restoreAllMocks();
  jest.clearAllMocks(); // jest-expo 의 Linking.openURL 은 이미 목이라 호출 기록이 남는다
});

test('주소가 있으면 제목을 붙여 메일 앱을 연다', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  await openSupportEmail('help@example.com');
  expect(open).toHaveBeenCalledWith(supportMailto('help@example.com'));
  expect(supportMailto('help@example.com')).toMatch(/^mailto:help@example\.com\?subject=/);
  expect(mockAlert).not.toHaveBeenCalled();
});

test('주소가 정해지지 않았으면 지어내지 않고 준비 중이라고 알린다', async () => {
  const open = jest.spyOn(Linking, 'openURL');
  await openSupportEmail(undefined);
  expect(open).not.toHaveBeenCalled();
  expect(mockAlert).toHaveBeenCalledWith('문의하기', expect.stringContaining('준비'));
});

test('메일 앱이 없으면 주소를 보여 준다', async () => {
  jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no mail app'));
  await openSupportEmail('help@example.com');
  expect(mockAlert).toHaveBeenCalledWith('문의하기', expect.stringContaining('help@example.com'));
});
