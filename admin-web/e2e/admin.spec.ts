// 관리자 웹의 핵심 흐름(#1462). 화면 문구만 보지 않고 회원 API 나 DB 에서 결과까지 확인한다.
// 정해진 시간만큼 기다리지 않는다 — 화면 요소와 상태가 될 때까지 기다린다.
import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { admin, call, member, must, signIn, signInAsAdmin, sql } from './helpers';

const unique = (label: string) => `${label} ${randomUUID().slice(0, 8)}`;

/** 모임원이 남긴 응원을 다른 모임원이 신고한 상태를 만든다. */
async function reportedCheer(request: APIRequestContext) {
  const [owner, joiner] = [await member(request), await member(request)];
  const group = await must<{ id: number }>(request, 'POST', '/groups', owner.token, { name: unique('모임') });
  const detail = await must<{ inviteCode: string }>(request, 'GET', `/groups/${group.id}`, owner.token);
  await must(request, 'POST', '/groups/join', joiner.token, { inviteCode: detail.inviteCode });
  const feed = await must<{ items: { seq: number }[] }>(request, 'GET', `/groups/${group.id}/feed`, owner.token);
  const seq = feed.items[0].seq;
  const message = unique('신고 대상 응원');
  await must(request, 'PUT', `/groups/${group.id}/events/${seq}/cheers`, owner.token, { message });
  const cheerId = Number(sql(`SELECT id FROM event_cheers WHERE message='${message}'`));
  await must(request, 'POST', '/reports', joiner.token, { targetType: 'CHEER', targetId: cheerId, reason: 'ABUSE' });
  // 신고한 사람에게는 바로 안 보인다 — 처리 결과는 쓴 사람이 아닌 셋째 모임원의 눈으로 본다
  const viewer = await member(request);
  await must(request, 'POST', '/groups/join', viewer.token, { inviteCode: detail.inviteCode });
  const visible = async () => {
    const page = await must(request, 'GET', `/groups/${group.id}/feed`, viewer.token);
    return JSON.stringify(page).includes(message);
  };
  const status = () => sql(`SELECT COALESCE(moderation_status, '공개') FROM event_cheers WHERE id=${cheerId}`);
  return { message, cheerId, visible, status };
}

const reportRow = (page: Page, message: string) => page.getByRole('row').filter({ hasText: message });

async function act(page: Page, message: string, button: '삭제' | '복구·기각') {
  await reportRow(page, message).getByRole('button', { name: button, exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: button, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('관리자는 로그인하고, 일반 회원은 화면과 API 모두에서 거절된다', async ({ page, request }) => {
  const user = await member(request);
  await signIn(page, user);
  await expect(page.getByText('관리자 계정이 아니에요')).toBeVisible();
  await page.goto('/members');
  await expect(page.getByRole('heading', { name: '관리자 로그인' })).toBeVisible();
  expect((await call(request, 'GET', '/admin/members', user.token)).status).toBe(403);

  await signInAsAdmin(page, await admin(request));
  await page.goto('/members');
  await expect(page.getByRole('cell', { name: user.email })).toBeVisible();
});

test('신고된 응원을 삭제하면 모임원에게서 사라지고 조치 기록이 남는다', async ({ page, request }) => {
  const target = await reportedCheer(request);
  expect(await target.visible()).toBe(true);

  await signInAsAdmin(page, await admin(request));
  await page.goto('/reports');
  await act(page, target.message, '삭제');

  await expect(reportRow(page, target.message)).toHaveCount(0);
  await expect.poll(target.status).toBe('REMOVED');
  expect(await target.visible()).toBe(false);
  expect(sql(`SELECT action FROM moderation_actions WHERE target_type='CHEER' AND target_id=${target.cheerId}`)).toBe('REMOVE_CONTENT');
});

test('두 관리자가 같은 신고를 처리하면 늦은 쪽이 앞의 삭제를 되돌리지 않는다', async ({ browser, request }) => {
  // 알려진 문제: 서버가 «이미 처리된 신고» 를 보지 않아, 옛 화면의 «복구·기각» 이 삭제를 조용히 취소한다.
  // 고쳐지면 이 시험이 «예상과 달리 통과» 로 실패한다 — 그때 아래 test.fail 줄을 지운다.
  // test.fail 은 마지막 확인 바로 앞에 둔다. 맨 앞에 두면 준비 단계가 깨져도 «예상한 실패» 로 지나간다.
  const target = await reportedCheer(request);
  const [first, second] = [await browser.newPage(), await browser.newPage()];
  for (const page of [first, second]) {
    await signInAsAdmin(page, await admin(request));
    await page.goto('/reports');
    await expect(reportRow(page, target.message)).toBeVisible();
  }

  await act(first, target.message, '삭제');
  await expect.poll(target.status).toBe('REMOVED');
  await act(second, target.message, '복구·기각');
  await expect(reportRow(second, target.message)).toHaveCount(0);

  test.fail(true, '옛 화면의 «복구·기각» 이 다른 관리자의 삭제를 되돌린다');
  expect(target.status()).toBe('REMOVED');
  await first.close();
  await second.close();
});

test('문의에 답하면 회원에게 그 답이 보인다', async ({ page, request }) => {
  const user = await member(request);
  const content = unique('문의 내용');
  const answer = unique('답변');
  await must(request, 'POST', '/inquiries', user.token, { category: 'OTHER', content });

  await signInAsAdmin(page, await admin(request));
  await page.goto('/inquiries');
  await page.getByRole('row').filter({ hasText: content }).getByRole('button', { name: /답변/ }).click();
  await page.getByRole('dialog').getByRole('textbox').fill(answer);
  await page.getByRole('dialog').getByRole('button', { name: '답변 보내기' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await expect.poll(async () => JSON.stringify((await call(request, 'GET', '/inquiries', user.token)).body)).toContain(answer);
});

test('게시한 공지는 회원에게 보이고, 지우면 사라진다', async ({ page, request }) => {
  const user = await member(request);
  const title = unique('공지');
  const notices = async () => JSON.stringify((await call(request, 'GET', '/notices', user.token)).body);

  await signInAsAdmin(page, await admin(request));
  await page.goto('/notices');
  await page.getByRole('button', { name: '새 공지' }).click();
  await page.getByLabel('제목').fill(title);
  await page.getByLabel(/^내용/).fill('점검 안내입니다.');
  await page.getByRole('dialog').getByRole('button', { name: '게시', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: title })).toBeVisible();
  await expect.poll(notices).toContain(title);

  await page.getByRole('row').filter({ hasText: title }).getByRole('button', { name: '지우기' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '지우기' }).click();
  await expect(page.getByRole('row').filter({ hasText: title })).toHaveCount(0);
  await expect.poll(notices).not.toContain(title);
});
