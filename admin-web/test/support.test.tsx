// 문의에 붙은 기기 정보(#1507)와 운동 시간표(#1508) — 문의에서 운동으로, 운동에서 시간표로.
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const INQUIRY = {
  id: 1, memberId: 7, username: 'jiwoo', email: 'jiwoo@test.invalid', category: 'WORKOUT', content: '횟수가 안 세져요',
  createdAt: '2026-12-30T09:00:00', answer: null, answeredAt: null, answeredBy: null, answerRead: false,
  diagnostics: { appVersion: '1.0.0', os: 'Android 14', device: 'SM-S918N', poseModel: 'lite', fps: 8.4, network: 'wifi', errorId: '3f2a-01' },
};
const SESSION = {
  id: 31, username: 'jiwoo', exerciseName: '스쿼트', status: 'COMPLETED', startTime: '2026-12-30T08:00:00', endTime: '2026-12-30T08:10:00',
  totalReps: 12, avgSyncRate: 80,
};
const TIMELINE = {
  sessionId: 31, username: 'jiwoo', exerciseName: '스쿼트', status: 'COMPLETED', endReason: 'TIMEOUT', totalReps: 12, measurementStatus: null,
  events: [
    { at: '2026-12-30T08:00:00', title: '운동 시작', detail: null },
    { at: '2026-12-30T08:00:30', title: '인정하지 않은 시도', detail: '충분히 앉은 것이 확인되지 않음' },
  ],
  notRecorded: ['휴대폰이 끊겼다가 다시 연결된 시각'],
};

let server: ReturnType<typeof fakeServer>;
beforeEach(() => {
  signInAsAdmin();
  server = fakeServer((c) => (c.path === '/admin/inquiries' ? { body: page([INQUIRY, { ...INQUIRY, id: 2, content: '옛 앱', diagnostics: null }]) }
    : c.path === '/admin/inquiries/causes' ? { body: { month: '2026-12', total: 0, causes: [], issues: [] } }
    : c.path === '/admin/sessions' ? { body: page([SESSION]) }
      : c.path === '/admin/sessions/31/timeline' ? { body: TIMELINE } : undefined));
});

test('문의에서 기기 정보를 보고, 그 회원의 운동 시간표까지 간다', async () => {
  open('/inquiries');
  const row = (await screen.findByText('횟수가 안 세져요')).closest('tr')!;
  expect(within(row).getByText(/앱 1\.0\.0 · Android 14 · SM-S918N · 가벼운 모델 · 1초에 8\.4장 · 와이파이 · 문의 번호 3f2a-01/)).toBeTruthy();
  expect(within(screen.getByText('옛 앱').closest('tr')!).getByText(/기기 정보 없음/)).toBeTruthy();

  await userEvent.click(within(row).getByRole('link', { name: '운동 보기' }));
  expect((await screen.findByLabelText('회원') as HTMLInputElement).value).toBe('jiwoo@test.invalid');
  await userEvent.click(await screen.findByRole('button', { name: '시간표' }));
  const dialog = await screen.findByRole('dialog');
  expect(await within(dialog).findByText('시간 초과')).toBeTruthy();
  expect(within(dialog).getByText('2026.12.30 08:00:30')).toBeTruthy();
  expect(within(dialog).getByText('충분히 앉은 것이 확인되지 않음')).toBeTruthy();
  expect(within(dialog).getByText(/기록 없음: 휴대폰이 끊겼다가/)).toBeTruthy();
  expect(server.writes()).toEqual([]);
});
