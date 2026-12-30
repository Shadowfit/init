import { useState } from 'react';
import { api } from '../api';
import type { ExerciseFunnel } from '../types';
import { ErrorBox, Spinner, useLoad } from '../ui';

const PERIODS = [7, 30, 90];

type Stage = ExerciseFunnel['stages'][number]['stage'];

/** 서버의 AppFunnelStage 와 짝. 빠진 단계가 있으면 타입 검사가 잡는다. */
const LABEL: Record<Stage, string> = {
  OPENED: '화면만 열었음',
  PERMISSION_STOPPED: '카메라 권한에서 멈춤',
  PERMISSION_GRANTED: '권한만 허용하고 시작 안 함',
  DEVICE_UNSUPPORTED: '지원하지 않는 기기',
  START_PRESSED: '시작을 눌렀지만 진행 안 됨',
  HEALTH_NOTICE_CANCELLED: '건강 안내에서 취소',
  CAMERA_CHECK_CANCELLED: '카메라 위치 확인에서 그만둠',
  CAMERA_CHECK_DONE: '위치 확인 뒤 운동이 시작 안 됨',
  SESSION_START_FAILED: '운동 시작 실패',
  SESSION_STARTED: '운동은 시작했지만 0회',
  FIRST_REP: '첫 회차까지 셈',
};

/** 운동 화면을 연 뒤 어디서 멈췄나(#1452). 따로 받아 와서 실패해도 대시보드의 나머지는 보인다. */
export default function ExerciseFunnelCard() {
  const [days, setDays] = useState(30);
  const { data, error } = useLoad(() => api<ExerciseFunnel>('/admin/stats/exercise-funnel', { query: { days } }), [days]);
  const total = data?.stages.reduce((s, x) => s + x.attempts, 0) ?? 0;
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <h2>운동 화면에서 어디서 멈췄나</h2>
        <select className="select" style={{ width: 'auto' }} aria-label="기간" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {PERIODS.map((d) => <option key={d} value={d}>최근 {d}일</option>)}
        </select>
      </div>
      {error ? <ErrorBox message={error} /> : !data ? <Spinner /> : (
        <>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data">
              <thead><tr><th>가장 멀리 간 단계</th><th className="num">횟수</th><th className="num">비율</th></tr></thead>
              <tbody>
                {data.stages.map((s) => (
                  <tr key={s.stage}>
                    <td className="cell-main">{LABEL[s.stage]}</td>
                    <td className="num">{s.attempts.toLocaleString()}</td>
                    <td className="num">{total === 0 ? '—' : `${Math.round((s.attempts / total) * 100)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="cell-sub" style={{ padding: '10px 20px 16px', margin: 0 }}>
            운동 화면을 연 {total.toLocaleString()}번을 셌습니다. 사람 수가 아니라 화면을 연 횟수이고, 이용 기록 수집에 동의한 회원(지금{' '}
            {data.agreedMembers.toLocaleString()}명)만 셉니다. 휴대폰이 모아 두었다 보내므로 최근 7일의 숫자는 늘어날 수 있습니다.
          </p>
        </>
      )}
    </div>
  );
}
