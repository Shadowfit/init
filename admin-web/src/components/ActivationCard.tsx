import { api } from '../api';
import { toDate } from '../format';
import type { ActivationWeek } from '../types';
import { ErrorBox, Spinner, useLoad } from '../ui';

const WEEKS = 8;

const md = (d: Date) => `${d.getMonth() + 1}.${d.getDate()}`;
function range(weekStart: string) {
  const from = toDate(weekStart);
  if (!from) return weekStart;
  const to = new Date(from);
  to.setDate(to.getDate() + 6);
  return `${md(from)} ~ ${md(to)}`;
}

/** 가입한 주별로 첫 운동과 7일 재방문까지 온 사람 수. 따로 받아 온다 — 이 요청이 실패해도 대시보드의 나머지는 보인다. */
export default function ActivationCard() {
  const { data, error } = useLoad(() => api<ActivationWeek[]>('/admin/stats/activation', { query: { weeks: WEEKS } }), []);
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <h2>가입한 뒤 어디까지 왔나</h2>
        <span className="hint">가입한 주별 · 최근 {WEEKS}주</span>
      </div>
      {error ? <ErrorBox message={error} /> : !data ? <Spinner /> : (
        <>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data">
              <thead><tr><th>가입한 주</th><th className="num">가입</th><th className="num">첫 운동 시작</th><th className="num">첫 운동 완료</th><th className="num">7일 안 재방문</th></tr></thead>
              <tbody>
                {data.map((w, i) => (
                  <tr key={w.weekStart}>
                    <td className="cell-main">{range(w.weekStart)}{i === 0 && ' (이번 주)'}</td>
                    <td className="num">{w.joinedCount.toLocaleString()}</td>
                    <Step n={w.startedCount} of={w.joinedCount} />
                    <Step n={w.completedCount} of={w.joinedCount} />
                    <Step n={w.returnedCount} of={w.returnDueCount} waiting={w.completedCount - w.returnDueCount} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="cell-sub" style={{ padding: '10px 20px 16px', margin: 0 }}>
            완료는 횟수나 점수가 측정된 운동만 셉니다. 재방문은 첫 완료 다음 날부터 7일 안에 운동을 다시 시작한 사람이고,
            7일이 아직 안 지난 사람은 «대기»로 빼고 계산합니다. 탈퇴한 회원은 기록이 지워져 어느 칸에도 없습니다.
          </p>
        </>
      )}
    </div>
  );
}

/** 사람 수와 비율. 나눌 사람이 없으면 0% 가 아니라 «—» 로 둔다. */
function Step({ n, of, waiting = 0 }: { n: number; of: number; waiting?: number }) {
  return (
    <td className="num">
      {of === 0 ? '—' : <>{n.toLocaleString()} <span className="cell-sub">/ {of.toLocaleString()}명 · {Math.round((n / of) * 100)}%</span></>}
      {waiting > 0 && <div className="cell-sub">대기 {waiting.toLocaleString()}명</div>}
    </td>
  );
}
