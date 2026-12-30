// 운동 세션 «전달 중 빠진 세션» (#1454).
import { screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const SLOW = { timeout: 5000 };
const NONE = { days: 7, ok: 0, lost: 0, unknown: 0, phoneToAi: 0, aiToBackend: 0, backendToDb: 0, recent: [] };

function sessions(delivery: { status?: number; body?: unknown }) {
  signInAsAdmin();
  fakeServer((c) => ({
    '/admin/exercises': { body: page([]) }, '/admin/sessions': { body: page([]) }, '/admin/sessions/delivery': delivery,
  })[c.path]);
  open('/sessions');
}

test('비율과 구간, 빠진 회차를 보인다. 모르는 숫자는 0 이라고 하지 않는다', async () => {
  sessions({ body: { ...NONE, ok: 18, lost: 2, unknown: 3, phoneToAi: 1, aiToBackend: 1, recent: [
    { sessionId: 7, comparedAt: '2026-12-30T10:00:00', repsCounted: 5, repsSaved: 4, framesMade: null, framesLost: null, lostReps: [{ repNumber: 3, stage: 'AI_TO_BACKEND' }] },
    { sessionId: 6, comparedAt: '2026-12-30T09:00:00', repsCounted: 5, repsSaved: 5, framesMade: 300, framesLost: 41, lostReps: [] },
  ] } });
  await screen.findByText(/비교한 20건 중 2건\(10\.0%\)/, {}, SLOW);
  expect(screen.getByText(/알 수 없는 세션은 3건/)).toBeTruthy();
  const cells = (id: string) => within(screen.getByText(id).closest('tr')!).getAllByRole('cell').map((c) => c.textContent).slice(2);
  expect(cells('#7')).toEqual(['5 / 4', '3회 AI→백엔드', '모름']);
  expect(cells('#6')).toEqual(['5 / 5', '—', '41 / 300']);
});

test('비교한 세션이 없으면 0% 라고 하지 않는다', async () => {
  sessions({ body: NONE });
  expect(await screen.findByText('비교할 수 있는 세션이 아직 없어요.', {}, SLOW)).toBeTruthy();
});
