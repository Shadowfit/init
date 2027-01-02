// 운동 추이 — 일별(막대 + 싱크로율 선, 두 칸) · 월별(누르면 그 달의 일별) · 아래 미니차트로 구간 선택.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { day } from '../../format';
import type { DailyStat } from '../../types';
import { delta, md, toMonths, toPoints, type Month, type Point } from './stats';

type Series = 'done' | 'rest' | 'sync';
type Shown = Record<Series, boolean>;
type Range = [number, number];

const LEGEND: { key: Series; label: string }[] = [
  { key: 'done', label: '완료' },
  { key: 'rest', label: '미완료' },
  { key: 'sync', label: '평균 싱크로율' },
];
const PRESETS = [14, 30, 90, 365];
const W = 640, L = 40, R = 14, IW = W - L - R;

const iso = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];
const lastDays = (n: number, length: number): Range => [Math.max(0, length - n), length - 1];

function scale(max: number) {
  // 눈금은 1·2·5 × 10ⁿ 으로 — 158, 316 같은 수는 읽기 어렵다.
  const raw = Math.max(4, max) / 4;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * unit).find((v) => v >= raw) ?? raw;
  return { step, top: step * 4 };
}

export default function TrendCard({ daily }: { daily: DailyStat[] }) {
  const points = toPoints(daily);
  const [view, setView] = useState<'day' | 'month'>('day');
  const [shown, setShown] = useState<Shown>({ done: true, rest: true, sync: true });
  const [picked, setPicked] = useState<Range | null>(null);
  const [drilled, setDrilled] = useState<string | null>(null);

  const [from, to] = picked ?? lastDays(14, points.length);
  const select = (range: Range) => {
    setPicked(range);
    setDrilled(null);
  };
  const drill = (m: Month) => {
    setPicked([m.from, m.to]);
    setDrilled(m.label);
    setView('day');
  };

  return (
    <div className="card">
      <div className="card-head">
        <h2>운동 추이</h2>
        <div className="seg" role="group" aria-label="묶는 단위">
          <button type="button" aria-pressed={view === 'day'} onClick={() => setView('day')}>일별</button>
          <button type="button" aria-pressed={view === 'month'} onClick={() => { setView('month'); setDrilled(null); }}>월별</button>
        </div>
      </div>
      <div className="trend-bar">
        <div className="legend">
          {LEGEND.filter((s) => view === 'day' || s.key !== 'sync').map((s) => (
            <button key={s.key} type="button" aria-pressed={shown[s.key]} onClick={() => setShown({ ...shown, [s.key]: !shown[s.key] })}>
              <i className={`key-${s.key}`} />{s.label}
            </button>
          ))}
        </div>
        {view === 'day' && (
          <div className="seg" role="group" aria-label="차트 구간">
            {PRESETS.map((n) => {
              const [a, b] = lastDays(n, points.length);
              return (
                <button key={n} type="button" aria-pressed={!drilled && from === a && to === b} onClick={() => select([a, b])}>
                  {n === 365 ? '1년' : `${n}일`}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {!points.length ? <p className="empty">보여 줄 기록이 없습니다.</p> : view === 'month' ? (
        <MonthChart months={toMonths(points)} shown={shown} onPick={drill} />
      ) : (
        <>
          {drilled && (
            <p className="drill">
              <b>{drilled}월 일별</b>
              <button type="button" className="btn-link" onClick={() => { setView('month'); setDrilled(null); }}>← 월별로 돌아가기</button>
            </p>
          )}
          <DayChart key={`${from}-${to}`} points={points} from={from} to={to} shown={shown} />
          <Brush points={points} range={[from, to]} onChange={select} />
        </>
      )}
    </div>
  );
}

function DayChart({ points, from, to, shown }: { points: Point[]; from: number; to: number; shown: Shown }) {
  const [hover, setHover] = useState<number | null>(null);
  const win = points.slice(from, to + 1);
  const n = win.length;
  const bars = shown.done || shown.rest;
  const T = 16, BH = bars ? 130 : 0, GAP = bars && shown.sync ? 30 : 0, LH = shown.sync ? 100 : 0;
  const H = T + BH + GAP + LH + 26;
  const { step, top } = scale(Math.max(0, ...win.map((p) => (shown.done ? p.done : 0) + (shown.rest ? p.rest : 0))));
  const slot = IW / n;
  const x = (i: number) => L + slot * (i + 0.5);
  const y = (v: number) => T + BH - (v / top) * BH;
  const lineTop = T + BH + GAP;
  const ys = (v: number) => lineTop + LH - (v / 100) * LH;
  const bw = Math.max(1, slot * 0.6);

  // 선은 기록이 없는 날에서 끊는다.
  const segments: string[][] = [[]];
  win.forEach((p, i) => {
    if (p.sync == null) segments.push([]);
    else segments[segments.length - 1].push(`${x(i)},${ys(p.sync)}`);
  });

  // 값 라벨: 14일까지는 모두, 더 길면 최고·최저·마지막만.
  const known = win.flatMap((p, i) => (p.sync == null ? [] : [{ i, v: p.sync }]));
  const labelled = new Set<number>(
    n <= 14 || !known.length
      ? known.map((k) => k.i)
      : [known.reduce((a, b) => (b.v > a.v ? b : a)).i, known.reduce((a, b) => (b.v < a.v ? b : a)).i, known[known.length - 1].i],
  );

  // 구간에서 세션이 가장 많은 날 하나만 표시한다.
  const volume = (d: Point) => (shown.done ? d.done : 0) + (shown.rest ? d.rest : 0);
  const peak = bars ? win.reduce((best, d, i) => (volume(d) > volume(win[best]) ? i : best), 0) : -1;
  const tick = Math.max(1, Math.ceil(n / 8));
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const vx = ((e.clientX - box.left) / box.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.floor((vx - L) / slot))));
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      setHover((h) => Math.max(0, Math.min(n - 1, h == null ? n - 1 : h + (e.key === 'ArrowLeft' ? -1 : 1))));
    } else if (e.key === 'Escape') setHover(null);
  };

  if (!bars && !shown.sync) return <p className="empty">범례를 눌러 볼 항목을 켜 주세요.</p>;

  const p = hover == null ? null : win[hover];
  const prev = hover == null ? undefined : points[from + hover - 1];

  return (
    <div className="plot">
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${H}`}
        tabIndex={0}
        role="slider"
        aria-valuemin={0}
        aria-valuemax={n - 1}
        aria-valuenow={hover ?? n - 1}
        aria-valuetext={md(win[hover ?? n - 1].date)}
        aria-label={`${md(win[0].date)}부터 ${md(win[n - 1].date)}까지 일별 세션 수와 평균 싱크로율. 좌우 화살표로 날짜를 옮깁니다.`}
        onPointerMove={move}
        onPointerLeave={() => setHover(null)}
        onKeyDown={key}
        onBlur={() => setHover(null)}
      >
        {bars && [0, 1, 2, 3, 4].map((k) => (
          <g key={k}>
            <line className="grid" x1={L} x2={W - R} y1={y(k * step)} y2={y(k * step)} />
            <text x={L - 8} y={y(k * step) + 4} textAnchor="end">{k * step}</text>
          </g>
        ))}
        {shown.sync && [0, 50, 100].map((v) => (
          <g key={v}>
            <line className="grid" x1={L} x2={W - R} y1={ys(v)} y2={ys(v)} />
            <text x={L - 8} y={ys(v) + 4} textAnchor="end">{v}%</text>
          </g>
        ))}
        {bars && win.map((d, i) => {
          const done = shown.done ? d.done : 0;
          return (
            <g key={i}>
              {done > 0 && <rect className="fill-done" x={x(i) - bw / 2} y={y(done)} width={bw} height={y(0) - y(done)} />}
              {shown.rest && d.rest > 0 && <rect className="fill-rest" x={x(i) - bw / 2} y={y(done + d.rest)} width={bw} height={y(done) - y(done + d.rest)} />}
            </g>
          );
        })}
        {peak >= 0 && volume(win[peak]) > 0 && (
          <text className="value-label" x={x(peak)} y={y(volume(win[peak])) - 5} textAnchor={peak === 0 ? 'start' : peak === n - 1 ? 'end' : 'middle'}>최고 {volume(win[peak])}회</text>
        )}
        {shown.sync && segments.map((s, i) => s.length > 1 && <polyline key={i} className="line-sync" points={s.join(' ')} />)}
        {shown.sync && known.map(({ i, v }) => (
          <g key={i}>
            {n <= 31 && <circle className="dot-sync" cx={x(i)} cy={ys(v)} r="3" />}
            {labelled.has(i) && <text className="value-label" x={x(i)} y={ys(v) - 8} textAnchor={i === n - 1 && n > 14 ? 'end' : 'middle'}>{v.toFixed(0)}</text>}
          </g>
        ))}
        {win.map((d, i) => (n - 1 - i) % tick === 0 && <text key={i} x={x(i)} y={H - 8} textAnchor="middle">{md(d.date)}</text>)}
        {hover != null && p && (
          <g className="crosshair">
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - 26} />
            {shown.sync && p.sync != null && <circle cx={x(hover)} cy={ys(p.sync)} r="5" />}
          </g>
        )}
      </svg>
      {hover != null && p && (
        <div className="tooltip" role="status" style={x(hover) > W / 2 ? { right: `${(1 - x(hover) / W) * 100 + 2}%` } : { left: `${(x(hover) / W) * 100 + 2}%` }}>
          <b>{day(iso(p.date))}</b>
          <dl>
            <dt>완료</dt><dd>{p.done}회</dd><dd className="d">{delta(p.done, prev?.done ?? null, '회')}</dd>
            <dt>미완료</dt><dd>{p.rest}회</dd><dd className="d">{delta(p.rest, prev?.rest ?? null, '회')}</dd>
            <dt>싱크로율</dt><dd>{p.sync == null ? '—' : `${p.sync.toFixed(1)}%`}</dd><dd className="d">{delta(p.sync, prev?.sync ?? null, '%p', 1)}</dd>
            <dt>신규 가입</dt><dd>{p.joined}명</dd><dd className="d">{delta(p.joined, prev?.joined ?? null, '명')}</dd>
          </dl>
          <small>증감은 전날 대비</small>
        </div>
      )}
    </div>
  );
}

function MonthChart({ months, shown, onPick }: { months: Month[]; shown: Shown; onPick: (m: Month) => void }) {
  const H = 260, T = 22, BH = 210;
  const value = (m: Month) => (shown.done ? m.done : 0) + (shown.rest ? m.rest : 0);
  const { step, top } = scale(Math.max(0, ...months.map(value)));
  const slot = IW / months.length;
  const bw = Math.min(40, slot * 0.62);
  const y = (v: number) => T + BH - (v / top) * BH;
  return (
    <div className="plot">
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="group" aria-label="월별 세션 수. 막대를 누르면 그 달의 일별 기록을 봅니다.">
        {[0, 1, 2, 3, 4].map((k) => (
          <g key={k}>
            <line className="grid" x1={L} x2={W - R} y1={y(k * step)} y2={y(k * step)} />
            <text x={L - 8} y={y(k * step) + 4} textAnchor="end">{k * step}</text>
          </g>
        ))}
        {months.map((m, i) => {
          const x = L + slot * (i + 0.5), done = shown.done ? m.done : 0;
          return (
            <g
              key={m.key}
              className="month"
              role="button"
              tabIndex={0}
              aria-label={`${m.label}월 완료 ${m.done}회, 미완료 ${m.rest}회${m.partial ? ' (일부 기간)' : ''} — 일별 보기`}
              onClick={() => onPick(m)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onPick(m);
                }
              }}
            >
              <rect className="hit" x={L + slot * i} y={T} width={slot} height={BH + 20} />
              {done > 0 && <rect className="fill-done" x={x - bw / 2} y={y(done)} width={bw} height={y(0) - y(done)} />}
              {shown.rest && m.rest > 0 && <rect className="fill-rest" x={x - bw / 2} y={y(done + m.rest)} width={bw} height={y(done) - y(done + m.rest)} />}
              <text className="value-label" x={x} y={y(value(m)) - 6} textAnchor="middle">{value(m)}</text>
              <text x={x} y={H - 10} textAnchor="middle">{m.label}{m.partial ? '*' : ''}</text>
            </g>
          );
        })}
      </svg>
      <p className="note">* 표시한 달은 일부 날짜만 들어 있습니다. 막대를 누르면 일별로 봅니다.</p>
    </div>
  );
}

/** 전체 기간 미니차트. 끌어서 새 구간을 고르고, 고른 구간을 끌면 옮겨지고, 양 끝을 끌면 늘거나 줄어든다. */
function Brush({ points, range, onChange }: { points: Point[]; range: Range; onChange: (r: Range) => void }) {
  const H = 56;
  const n = points.length;
  const slot = IW / n;
  const max = Math.max(1, ...points.map((p) => p.total));
  const drag = useRef<{ mode: 'new' | 'move' | 'from' | 'to'; start: number; range: Range } | null>(null);
  const [from, to] = range;

  const index = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const vx = ((e.clientX - box.left) / box.width) * W;
    return Math.max(0, Math.min(n - 1, Math.floor((vx - L) / slot) || 0));
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    const i = index(e);
    // 좁은 구간에서도 가운데를 잡아 옮길 수 있게 손잡이 영역은 길이의 1/4 까지만.
    const edge = Math.max(1, Math.min(Math.round(10 / slot), Math.floor((to - from) / 4)));
    const mode = Math.abs(i - from) <= edge && from !== to ? 'from' : Math.abs(i - to) <= edge && from !== to ? 'to' : i > from && i < to ? 'move' : 'new';
    drag.current = { mode, start: i, range };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const i = index(e);
    const [a, b] = d.range;
    let next: Range;
    if (d.mode === 'move') {
      const shift = Math.max(-a, Math.min(n - 1 - b, i - d.start));
      next = [a + shift, b + shift];
    } else {
      const other = d.mode === 'new' ? d.start : d.mode === 'from' ? b : a;
      next = [Math.min(i, other), Math.max(i, other)];
    }
    if (next[0] !== from || next[1] !== to) onChange(next);
  };
  const key = (e: KeyboardEvent) => {
    const dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    // Shift 는 끝 날짜만 옮겨 구간 길이를 바꾼다.
    if (e.shiftKey) onChange([from, Math.max(from, Math.min(n - 1, to + dir))]);
    else if (from + dir >= 0 && to + dir <= n - 1) onChange([from + dir, to + dir]);
  };

  return (
    <div className="plot">
      <svg
        className="chart brush"
        viewBox={`0 0 ${W} ${H}`}
        tabIndex={0}
        role="slider"
        aria-valuemin={0}
        aria-valuemax={n - 1}
        aria-valuenow={from}
        aria-valuetext={`${md(points[from].date)}부터 ${md(points[to].date)}까지`}
        aria-label={`구간 선택: ${md(points[from].date)}부터 ${md(points[to].date)}까지. 좌우 화살표로 옮기고 Shift 를 같이 누르면 늘립니다.`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onKeyDown={key}
      >
        <rect className="hit" x={L} y="0" width={IW} height={H} />
        <rect className="window" x={L + slot * from} y="1" width={slot * (to - from + 1)} height={H - 2} />
        {points.map((p, i) => p.total > 0 && (
          <rect key={i} className={i >= from && i <= to ? 'fill-done' : 'fill-rest'} x={L + slot * i} y={H - 3 - (p.total / max) * (H - 8)} width={Math.max(1, slot * 0.7)} height={(p.total / max) * (H - 8)} />
        ))}
        {[from, to + 1].map((edge, i) => <rect key={i} className="handle" x={L + slot * edge - (i === 0 ? 5 : 0)} y="10" width="5" height={H - 20} />)}
      </svg>
      <p className="note">{md(points[from].date)} – {md(points[to].date)} · 아래 막대를 끌어 구간을 고릅니다.</p>
    </div>
  );
}
