/** «오늘의 코칭» 이 고르는 것 — 할 동작이 점수보다 먼저이고, 세는 방법은 한 번만 말한다. */
import { buildCoaching } from '@/components/report/CoachingSummary';
import { SAMPLE_REPORTS } from '@/testing/sampleReports';

const sample = (id: number) => SAMPLE_REPORTS.find((s) => s.report.sessionId === id)!;

it('반복된 자세 교정 알림이 있으면 싱크로율이 아니라 그 동작을 말한다', () => {
  const { report, feedback } = sample(-2);
  expect(buildCoaching(report, feedback)!.headline).toBe('허리를 펴고 앉아 보세요');
});

it('센 회차가 없는 날은 세는 방법을 제목에서만 말한다', () => {
  const { report, feedback } = sample(-5);
  const c = buildCoaching(report, feedback)!;
  expect(c.headline).toBe('더 앉아서 잠깐 멈췄다 일어나 보세요');
  expect(c.rejected).toBe('6회는 횟수에서 뺐어요(바닥 자세가 확인되지 않음).');
  expect(c.why).toBeNull();
});

it('할 동작이 없으면 점수가 가장 낮은 항목을 말한다', () => {
  const { report, feedback } = sample(-3);
  expect(buildCoaching(report, feedback)!.headline).toBe('전반적으로 좋아요. 다음엔 스쿼트 깊이만 더 신경 써보세요.');
});
