/**
 * 리포트 첫 화면의 새 안(#1498) — 기록마다 «다음에 할 것» 을 하나만, 맞게 고르는가. 지어낸 기록은 testing/sampleReports.ts.
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import FocusReport from '@/components/report/FocusReport';
import { buildFocusReport } from '@/components/report/buildFocusReport';
import { SAMPLE_REPORTS } from '@/testing/sampleReports';

const sample = (title: string) => {
  const s = SAMPLE_REPORTS.find((x) => x.title === title)!;
  return { ...s, content: buildFocusReport(s.report, s.feedback) };
};

describe('buildFocusReport', () => {
  it.each([
    ['얕게 앉은 날', 'fix', '조금 더 깊이 앉아 보세요'],
    ['허리를 숙인 날', 'fix', '허리를 펴고 앉아 보세요'],
    ['잘한 날', 'good', '다음에도 이대로 해 보세요'],
    ['기록이 적은 날', 'few', '다음에는 3회 이상 이어서 해 보세요'],
    ['센 회차가 없는 날', 'none', '더 앉아서 잠깐 멈췄다 일어나 보세요'],
    ['연결이 끊겼던 날', 'good', '다음에도 이대로 해 보세요'],
  ])('%s → %s «%s»', (title, kind, next) => {
    const { content } = sample(title);
    expect([content.kind, content.next.title]).toEqual([kind, next]);
  });

  it('믿기 어려운 결과에는 이유를 붙인다', () => {
    expect(sample('연결이 끊겼던 날').content.caution).toContain('참고로만');
    expect(sample('기록이 적은 날').content.caution).toContain('일러요');
    expect(sample('잘한 날').content.caution).toBeNull();
  });

  it('한 번 나온 자세 결함은 고칠 점으로 삼지 않는다', () => {
    const { report, feedback } = sample('잘한 날');
    const once = { ...feedback, totalCount: 1, byType: [{ feedbackType: 'BACK_BENT' as const, count: 1, avgSyncRate: 70, maxSyncRate: 70, minSyncRate: 70 }] };
    expect(buildFocusReport(report, once).kind).toBe('good');
  });

  it('센 것보다 뺀 것이 많으면 횟수로 세어지는 방법을 먼저 알린다', () => {
    const { report, feedback } = sample('허리를 숙인 날');
    const c = buildFocusReport({ ...report, rejectedReps: 9, rejectedRepsByReason: { SPLIT_STANCE: 9 } }, feedback);
    expect(c.next.title).toBe('두 발을 나란히 두고 앉아 보세요');
  });

  it('점수가 낮은데 이유를 못 찾으면 잘했다고 하지 않는다', () => {
    const { report, feedback } = sample('잘한 날');
    const c = buildFocusReport({ ...report, avgSyncRate: 52 }, feedback);
    expect(c.kind).toBe('fix');
    expect(c.caution).toContain('찾지 못했어요');
  });

  it('횟수만 재는 종목은 시범과 비슷했다고 말하지 않는다', () => {
    const { report, feedback } = sample('잘한 날');
    expect(buildFocusReport({ ...report, scoreAvailable: false }, feedback).summary).toBe('스쿼트 10회를 했어요');
  });
});

it('화면에는 점수를 보이지 않고 요약·할 것·근거 장면만 보인다', async () => {
  await render(<FocusReport content={sample('얕게 앉은 날').content} />);
  expect(screen.getByText('스쿼트 10회를 했어요')).toBeTruthy();
  expect(screen.getByText('조금 더 깊이 앉아 보세요')).toBeTruthy();
  expect(screen.getByLabelText('가장 낮게 점수가 나온 순간의 자세')).toBeTruthy();
  expect(screen.queryByText(/%|점/)).toBeNull();
});
