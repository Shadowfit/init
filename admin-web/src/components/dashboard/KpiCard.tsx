import type { ReactNode } from 'react';

interface Props {
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: string;
  /** 비교 기간 한 줄 — «어제까지 7일 12회 ▲ 3회» */
  compare?: string;
  /** 최근 7일 값. 기록이 없는 날은 null */
  spark?: (number | null)[];
  sparkLabel?: string;
}

export default function KpiCard({ label, value, unit, sub, compare, spark, sparkLabel }: Props) {
  return (
    <div className="card kpi">
      <span className="label">{label}</span>
      <span className="value">{value}<small>{unit}</small></span>
      {sub && <span className="sub">{sub}</span>}
      {compare && <span className="compare">{compare}</span>}
      {spark && <Sparkline values={spark} label={sparkLabel ?? label} />}
    </div>
  );
}

function Sparkline({ values, label }: { values: (number | null)[]; label: string }) {
  const known = values.filter((v): v is number => v != null);
  if (!known.length) return null;
  const W = 120, H = 28, P = 3;
  const min = Math.min(...known), span = Math.max(...known) - min;
  const x = (i: number) => P + (i * (W - P * 2)) / Math.max(1, values.length - 1);
  const y = (v: number) => (span ? H - P - ((v - min) / span) * (H - P * 2) : H / 2);
  const points = values.flatMap((v, i) => (v == null ? [] : [[x(i), y(v)] as const]));
  const end = points[points.length - 1];
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label} 7일 흐름: ${values.map((v) => (v == null ? '없음' : +v.toFixed(1))).join(', ')}`}>
      <polyline points={points.map((p) => p.join(',')).join(' ')} />
      <circle cx={end[0]} cy={end[1]} r="2.8" />
    </svg>
  );
}
