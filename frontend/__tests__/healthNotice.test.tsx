/**
 * 건강 관련 안내(면책) — 첫 운동 전 한 번 확인받고, 확인하면 다시 묻지 않는다.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.unmock('@/lib/healthNotice');

type Button = { text: string; style?: string; onPress?: () => void };
const mockAlert = jest.fn();
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...args: unknown[]) => mockAlert(...args) } }));

import { ensureHealthNoticeAcknowledged, HEALTH_NOTICE_KEY, showHealthNotice } from '@/lib/healthNotice';

function pressButton(label: string) {
  const buttons = mockAlert.mock.calls[mockAlert.mock.calls.length - 1][2] as Button[];
  buttons.find((b) => b.text === label)!.onPress!();
}

beforeEach(async () => {
  mockAlert.mockReset();
  await AsyncStorage.clear();
});

test('처음이면 안내를 띄우고, 확인하면 기록한 뒤 시작을 허락한다', async () => {
  mockAlert.mockImplementation(() => pressButton('확인했어요'));
  await expect(ensureHealthNoticeAcknowledged()).resolves.toBe(true);
  expect(mockAlert).toHaveBeenCalledTimes(1);
  expect(mockAlert.mock.calls[0][1]).toContain('의료');
  await expect(AsyncStorage.getItem(HEALTH_NOTICE_KEY)).resolves.toBe('1');
});

test('취소하면 시작하지 않고 기록하지 않는다', async () => {
  mockAlert.mockImplementation(() => pressButton('취소'));
  await expect(ensureHealthNoticeAcknowledged()).resolves.toBe(false);
  await expect(AsyncStorage.getItem(HEALTH_NOTICE_KEY)).resolves.toBeNull();
});

test('이미 확인했으면 다시 묻지 않는다', async () => {
  await AsyncStorage.setItem(HEALTH_NOTICE_KEY, '1');
  await expect(ensureHealthNoticeAcknowledged()).resolves.toBe(true);
  expect(mockAlert).not.toHaveBeenCalled();
});

test('마이페이지에서 언제든 다시 볼 수 있다', () => {
  showHealthNotice();
  expect(mockAlert).toHaveBeenCalledWith('건강 관련 안내', expect.stringContaining('전문가와 상담'));
});
