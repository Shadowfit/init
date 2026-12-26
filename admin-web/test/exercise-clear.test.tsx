// 종목 수정에서 칸을 비우고 저장 — null 은 «안 바꿈» 이라 옛 값이 남았다. 빈 문자열을 보내야 지워진다.
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import { fakeServer, open, page, signInAsAdmin } from './helpers';

const DETAIL = {
  id: 1, name: '플랭크', code: 'PLANK', categoryId: 2, categoryName: '코어', description: '옛 설명', preferredUrl: 'https://youtu.be/a',
  targetJoints: '["hip"]', expectedDurationMinutes: 15, analysisSupported: false, repetitionOnly: false,
  syncGoodThreshold: 80, syncWarnThreshold: 60, createdAt: '2026-12-01T00:00:00', referenceStatus: 'NONE',
};
const SLOW = { timeout: 5000 };

async function openEdit() {
  signInAsAdmin();
  const sent: { method: string; body: any }[] = [];
  fakeServer((c: any) => {
    if (c.method === 'PATCH') sent.push({ method: c.method, body: c.body });
    if (c.path === '/admin/exercises') return { body: page([DETAIL]) };
    if (c.path === '/admin/exercises/1') return { body: DETAIL };
    if (c.path.includes('categories')) return { body: [{ id: 2, name: '코어' }] };
    return { body: [] };
  });
  open('/exercises');
  fireEvent.click(await screen.findByText('플랭크', {}, SLOW));
  fireEvent.click(await screen.findByText('정보 수정', {}, SLOW));
  await screen.findByText('종목 정보 수정', {}, SLOW);
  return sent;
}
const type = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });

test('설명·영상 URL·관절을 비우면 빈 문자열을 보낸다', async () => {
  const sent = await openEdit();
  type('ex-desc', ''); type('ex-url', ''); type('ex-joints', '');
  fireEvent.click(screen.getByText('저장'));
  await waitFor(() => expect(sent).toHaveLength(1), SLOW);
  expect(sent[0].body).toMatchObject({ description: '', preferredUrl: '', targetJoints: '', name: '플랭크', code: 'PLANK' });
});

test('비울 수 없는 코드·시간은 보내지 않고 알려 준다', async () => {
  const sent = await openEdit();
  type('ex-code', '');
  fireEvent.click(screen.getByText('저장'));
  expect(await screen.findByText('코드는 비울 수 없어요.')).toBeTruthy();
  type('ex-code', 'PLANK'); type('ex-duration', '');
  fireEvent.click(screen.getByText('저장'));
  expect(await screen.findByText('예상 운동 시간을 입력해주세요.')).toBeTruthy();
  expect(sent).toHaveLength(0);
});
