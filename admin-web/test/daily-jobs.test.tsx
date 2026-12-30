// 대시보드 «새벽 정기 작업» — 날짜별 결과 (#1453).
import { screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const OVERVIEW = {
  baseDate: '2026-12-30', todaySessionCount: 3, sessionCountByStatus: {}, todayAverageSyncRate: null,
  todayNewMemberCount: 1, activeMemberCount: 2, activeMemberWindowDays: 7,
};
const COMMUNITY = { groupCount: 0, activeMembershipCount: 0, sharedPostCount: 0, cheerCount: 0, todayNudgeCount: 0 };
const JOBS = [{
  jobName: 'poseDataPartition', label: '좌표 월 파티션 정리', days: [
    { date: '2026-12-30', status: 'SUCCESS', attempts: 2, startedAt: '2026-12-30T04:40:00' },
    { date: '2026-12-29', status: 'MISSED', attempts: 0 },
    { date: '2026-12-28', status: 'ABANDONED', attempts: 1, startedAt: '2026-12-28T04:00:00' },
  ],
}];

function dashboard(jobs: { status?: number; body?: unknown }) {
  signInAsAdmin();
  fakeServer((c) => ({
    '/admin/stats/overview': { body: OVERVIEW }, '/admin/stats/daily': { body: [] },
    '/admin/stats/community': { body: COMMUNITY }, '/admin/sessions': { body: page([]) },
    '/admin/stats/activation': { body: [] }, '/admin/stats/exercise-funnel': { body: { from: '', to: '', agreedMembers: 0, stages: [] } }, '/admin/daily-jobs': jobs,
  })[c.path]);
  open('/');
}

test('다시 돌려 끝낸 날, 안 돈 날, 도중에 멈춘 날을 구분해 보인다', async () => {
  dashboard({ body: JOBS });
  const row = (await screen.findByText('좌표 월 파티션 정리', {}, { timeout: 5000 })).closest('tr')!;
  expect(within(row).getAllByRole('cell').map((c) => c.textContent))
    .toEqual(['좌표 월 파티션 정리', '완료2번 실행', '안 돌았음', '도중에 멈춤']);
});

test('이 요청만 실패하면 대시보드의 나머지는 그대로 보인다', async () => {
  dashboard({ status: 500, body: { message: '기록을 못 읽었어요' } });
  expect(await screen.findByText('기록을 못 읽었어요', {}, { timeout: 5000 })).toBeTruthy();
  expect(screen.getByText('오늘 운동 세션')).toBeTruthy();
});
