// 대시보드 집계 — 일별 통계 한 벌에서 KPI 비교·월별 합계를 만든다.
import { toDate } from '../../format';
import type { DailyStat } from '../../types';

export interface Point {
  date: Date;
  done: number;
  rest: number;
  total: number;
  sync: number | null;
  joined: number;
}

export function toPoints(daily: DailyStat[]): Point[] {
  return daily.flatMap((d) => {
    const date = toDate(d.date);
    return date
      ? [{ date, done: d.completedCount, rest: d.sessionCount - d.completedCount, total: d.sessionCount, sync: d.averageSyncRate, joined: d.newMemberCount }]
      : [];
  });
}

export const md = (d: Date) => `${d.getMonth() + 1}.${d.getDate()}`;

/** 증감 표시. 줄어든 것은 오류가 아니라서 색이 아닌 기호로 가른다. */
export function delta(now: number | null, before: number | null, unit: string, digits = 0): string {
  if (now == null || before == null) return '—';
  const diff = +(now - before).toFixed(digits);
  if (diff === 0) return `변화 없음`;
  return `${diff > 0 ? '▲' : '▼'} ${Math.abs(diff).toFixed(digits)}${unit}`;
}

export const sum = (list: Point[], pick: (p: Point) => number) => list.reduce((s, p) => s + pick(p), 0);

/** 일별 평균의 평균 — 싱크로율이 없는 날은 뺀다. */
export function meanSync(list: Point[]): number | null {
  const values = list.flatMap((p) => (p.sync == null ? [] : [p.sync]));
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
}

export interface Month {
  key: string;
  label: string;
  /** 일별 배열에서 이 달이 차지하는 첫·끝 칸 */
  from: number;
  to: number;
  done: number;
  rest: number;
  /** 조회 범위의 끝이거나 이번 달이라 하루가 다 차지 않음 */
  partial: boolean;
}

export function toMonths(points: Point[]): Month[] {
  const months: Month[] = [];
  points.forEach((p, i) => {
    const key = `${p.date.getFullYear()}-${p.date.getMonth() + 1}`;
    let m = months[months.length - 1];
    if (!m || m.key !== key) {
      m = { key, label: `${String(p.date.getFullYear()).slice(2)}.${p.date.getMonth() + 1}`, from: i, to: i, done: 0, rest: 0, partial: false };
      months.push(m);
    }
    m.to = i;
    m.done += p.done;
    m.rest += p.rest;
  });
  for (const m of months) {
    const first = points[m.from].date, last = points[m.to].date;
    const lastDay = new Date(last.getFullYear(), last.getMonth() + 1, 0).getDate();
    m.partial = first.getDate() !== 1 || last.getDate() !== lastDay;
  }
  return months;
}
