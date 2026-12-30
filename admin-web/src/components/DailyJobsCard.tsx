import { api } from '../api';
import { dt, toDate } from '../format';
import type { DailyJob, DailyJobStatus } from '../types';
import { Badge, ErrorBox, Spinner, useLoad } from '../ui';

const DAYS = 7;

const STATUS: Record<DailyJobStatus, { label: string; tone: string }> = {
  SUCCESS: { label: '완료', tone: 'ok' },
  FAILED: { label: '실패', tone: 'danger' },
  RUNNING: { label: '도는 중', tone: 'info' },
  ABANDONED: { label: '도중에 멈춤', tone: 'danger' },
  MISSED: { label: '안 돌았음', tone: 'danger' },
  WAITING: { label: '차례 전', tone: 'mute' },
  UNKNOWN: { label: '기록 전', tone: 'mute' },
};

const md = (date: string) => {
  const d = toDate(date);
  return d ? `${d.getMonth() + 1}.${d.getDate()}` : date;
};

/** 새벽에 도는 작업의 날짜별 결과 (#1453). 따로 받아 온다 — 이 요청이 실패해도 대시보드의 나머지는 보인다. */
export default function DailyJobsCard() {
  const { data, error } = useLoad(() => api<DailyJob[]>('/admin/daily-jobs', { query: { days: DAYS } }), []);
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <h2>새벽 정기 작업</h2>
        <span className="hint">최근 {DAYS}일 · 빠진 작업은 서버가 10분마다 찾아 다시 돌립니다</span>
      </div>
      {error ? <ErrorBox message={error} /> : !data ? <Spinner /> : (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="data">
            <thead><tr><th>작업</th>{data[0]?.days.map((d) => <th key={d.date}>{md(d.date)}</th>)}</tr></thead>
            <tbody>
              {data.map((job) => (
                <tr key={job.jobName}>
                  <td className="cell-main">{job.label}</td>
                  {job.days.map((d) => (
                    <td key={d.date} title={d.startedAt ? `${dt(d.startedAt)} 시작${d.error ? ` · ${d.error}` : ''}` : undefined}>
                      <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge>
                      {d.attempts > 1 && <div className="cell-sub">{d.attempts}번 실행</div>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
