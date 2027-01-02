import { Link } from 'react-router-dom';
import { api } from '../api';
import ActivationCard from '../components/ActivationCard';
import KpiCard from '../components/dashboard/KpiCard';
import { mockActiveMembers } from '../components/dashboard/mockActiveMembers';
import { delta, md, meanSync, sum, toPoints } from '../components/dashboard/stats';
import TodoStrip from '../components/dashboard/TodoStrip';
import TrendCard from '../components/dashboard/TrendCard';
import DailyJobsCard from '../components/DailyJobsCard';
import ExerciseFunnelCard from '../components/ExerciseFunnelCard';
import { day, dt, SESSION_STATUS, syncLabel } from '../format';
import type { CommunityStats, DailyStat, Page, SessionListItem, SessionStatus, StatsOverview } from '../types';
import { Badge, ErrorBox, PageHead, Spinner, Sync, useLoad } from '../ui';

// 월별 막대·구간 선택까지 한 번 받아 나눠 쓴다.
const DAYS = 365;

export default function Dashboard() {
  const { data, error, loading } = useLoad(async () => {
    const [overview, daily, community, recent] = await Promise.all([
      api<StatsOverview>('/admin/stats/overview'),
      api<DailyStat[]>('/admin/stats/daily', { query: { days: DAYS } }),
      api<CommunityStats>('/admin/stats/community'),
      api<Page<SessionListItem>>('/admin/sessions', { query: { size: 6 } }),
    ]);
    return { overview, daily, community, recent };
  }, []);

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} />;
  if (!data) return null;
  const { overview: o, daily, community: c, recent } = data;
  // 오늘은 하루가 덜 지나 비교하면 늘 낮게 보인다 — 어제까지 7일과 그 전 7일을 견준다.
  const points = toPoints(daily);
  const week = points.slice(-8, -1);
  const before = points.slice(-15, -8);
  const full = week.length === 7 && before.length === 7;
  const period = full ? `${md(week[0].date)}–${md(week[6].date)} 를 ${md(before[0].date)}–${md(before[6].date)} 와 비교` : null;
  const weekSessions = sum(week, (p) => p.total);
  const weekJoined = sum(week, (p) => p.joined);
  const weekSync = meanSync(week);
  const active = import.meta.env.DEV ? mockActiveMembers(o.activeMemberCount) : null;
  const statusTotal = Object.values(o.sessionCountByStatus).reduce((s, n) => s + (n ?? 0), 0);

  return (
    <>
      <PageHead title="대시보드" sub={`${day(o.baseDate)} 기준 · 숫자는 요청할 때마다 새로 셉니다`} />

      <TodoStrip />

      <div>
        <div className="grid-kpi">
          <KpiCard
            label="오늘 운동 세션"
            value={o.todaySessionCount}
            unit="회"
            compare={full ? `7일 ${weekSessions}회 · ${delta(weekSessions, sum(before, (p) => p.total), '회')}` : undefined}
            spark={week.map((p) => p.total)}
            sparkLabel="운동 세션"
          />
          <KpiCard
            label="오늘 평균 싱크로율"
            value={o.todayAverageSyncRate == null ? '—' : o.todayAverageSyncRate.toFixed(1)}
            unit={o.todayAverageSyncRate == null ? '' : '%'}
            sub={o.todayAverageSyncRate == null ? '완료된 세션 기준' : `${syncLabel(o.todayAverageSyncRate)} · 완료된 세션 기준`}
            compare={full && weekSync != null ? `7일 평균 ${weekSync.toFixed(1)}% · ${delta(weekSync, meanSync(before), '%p', 1)}` : undefined}
            spark={week.map((p) => p.sync)}
            sparkLabel="싱크로율"
          />
          <KpiCard
            label="오늘 신규 가입"
            value={o.todayNewMemberCount}
            unit="명"
            compare={full ? `7일 ${weekJoined}명 · ${delta(weekJoined, sum(before, (p) => p.joined), '명')}` : undefined}
            spark={week.map((p) => p.joined)}
            sparkLabel="신규 가입"
          />
          <KpiCard
            label="활성 회원"
            value={o.activeMemberCount}
            unit="명"
            sub={`최근 ${o.activeMemberWindowDays}일 안에 운동${active ? ' · 아래 증감·흐름은 예시 값' : ' · 지난 값 기록이 없어 비교 없음'}`}
            compare={active ? `예시: 7일 전 ${active.weekAgo}명 · ${delta(o.activeMemberCount, active.weekAgo, '명')}` : undefined}
            spark={active?.week}
            sparkLabel="활성 회원(예시 값)"
          />
        </div>
        {period && <p className="period">{period}</p>}
      </div>

      <div className="grid-2">
        <TrendCard daily={daily} />
        <div className="card">
          <div className="card-head"><h2>세션 상태 분포</h2><span className="hint">전체 기간 {statusTotal.toLocaleString()}회</span></div>
          <StatusBars counts={o.sessionCountByStatus} total={statusTotal} />
          <div className="card-head" style={{ paddingTop: 4 }}><h2>커뮤니티</h2></div>
          <div className="status-rows" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <Stat label="모임" value={c.groupCount} />
            <Stat label="모임 참여" value={c.activeMembershipCount} />
            <Stat label="공유 글" value={c.sharedPostCount} />
            <Stat label="응원 한마디" value={c.cheerCount} />
            <Stat label="오늘 재촉" value={c.todayNudgeCount} />
            <Stat label="모임당 평균 인원" value={c.groupCount ? +(c.activeMembershipCount / c.groupCount).toFixed(1) : 0} />
          </div>
        </div>
      </div>

      <ActivationCard />
      <ExerciseFunnelCard />
      <DailyJobsCard />

      <div className="card">
        <div className="card-head">
          <h2>최근 운동 세션</h2>
          <Link to="/sessions" className="btn-link">전체 보기 →</Link>
        </div>
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="data">
            <thead><tr><th>회원</th><th>종목</th><th>상태</th><th>시작</th><th className="num">횟수</th><th>싱크로율</th></tr></thead>
            <tbody>
              {recent.content.map((s) => (
                <tr key={s.id}>
                  <td className="cell-main">{s.username}</td>
                  <td>{s.exerciseName}</td>
                  <td><Badge tone={SESSION_STATUS[s.status].tone}>{SESSION_STATUS[s.status].label}</Badge></td>
                  <td className="date">{dt(s.startTime)}</td>
                  <td className="num">{s.totalReps ?? '—'}</td>
                  <td><Sync value={s.avgSyncRate} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="cell-sub">{label}</div>
      <div style={{ fontSize: 22, fontWeight: 800 }} className="num">{value.toLocaleString()}</div>
    </div>
  );
}

const STATUS_COLOR: Record<SessionStatus, string> = {
  COMPLETED: 'var(--ink)',
  IN_PROGRESS: 'var(--lime-deep)',
  CANCELLED: 'var(--chart-rest)',
  FAILED: 'var(--danger)',
};

function StatusBars({ counts, total }: { counts: Partial<Record<SessionStatus, number>>; total: number }) {
  const order: SessionStatus[] = ['COMPLETED', 'IN_PROGRESS', 'FAILED', 'CANCELLED'];
  return (
    <div className="status-rows">
      {order.map((s) => {
        const n = counts[s] ?? 0;
        const pct = total ? (n / total) * 100 : 0;
        return (
          <div key={s} className="status-row">
            <span>{SESSION_STATUS[s].label}</span>
            <span className="status-track"><i style={{ width: `${pct}%`, background: STATUS_COLOR[s] }} /></span>
            <span className="num" style={{ textAlign: 'right' }}>{n}</span>
          </div>
        );
      })}
    </div>
  );
}
