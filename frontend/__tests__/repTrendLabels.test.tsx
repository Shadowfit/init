/** 회차별 그래프 — 회차가 많아 칸이 좁으면 번호를 건너뛰어 적는다(#1311). */
import { trendLabelShown } from '@/components/report/screen/sections';

const shown = (count: number, worst: number, width: number) =>
  trendLabelShown(count, worst, width).flatMap((on, i) => (on ? [i] : []));

it('칸이 넓으면 모두 적는다', () => {
  expect(shown(10, -1, 300)).toHaveLength(10);
});

it('칸이 좁으면 번호 사이를 14 이상 띄운다', () => {
  for (const count of [20, 30, 60, 100]) {
    const indexes = shown(count, 7, 300);
    const gaps = indexes.slice(1).map((v, i) => v - indexes[i]);
    expect(Math.min(...gaps) * (300 / count)).toBeGreaterThanOrEqual(14);
  }
});

it('가장 낮은 회차는 건너뛰는 자리여도 적는다', () => {
  expect(shown(30, 7, 300)).toContain(7);
});
