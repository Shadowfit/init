import { api } from '../api';
import { dt } from '../format';
import type { SessionDelivery } from '../types';
import { ErrorBox, Spinner, useLoad } from '../ui';

const DAYS = 7;
const STAGE = {
  PHONE_TO_AI: '휴대폰→AI',
  AI_TO_BACKEND: 'AI→백엔드',
  BACKEND_TO_DB: '백엔드→DB',
  UNKNOWN: '구간 모름',
} as const;

function summary(d: SessionDelivery) {
  const compared = d.ok + d.lost;
  if (compared === 0) return '비교할 수 있는 세션이 아직 없어요.';
  return `비교한 ${compared}건 중 ${d.lost}건(${((d.lost / compared) * 100).toFixed(1)}%)에서 빠진 것이 있어요.`;
}

/** 최근 세션이 DB 까지 오는 동안 어느 구간에서 빠졌는지 (#1454). 따로 받아 온다 — 실패해도 세션 목록은 보인다. */
export default function DeliveryCard() {
  const { data, error } = useLoad(() => api<SessionDelivery>('/admin/sessions/delivery', { query: { days: DAYS } }), []);
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <h2>전달 중 빠진 세션</h2>
        <span className="hint">최근 {DAYS}일</span>
      </div>
      {error ? <ErrorBox message={error} /> : !data ? <Spinner /> : (
        <>
          <p>
            {summary(data)}
            {data.unknown > 0 && ` 옛 앱이나 이어한 운동이라 알 수 없는 세션은 ${data.unknown}건이에요.`}
          </p>
          {data.lost > 0 && (
            <>
              <p>{STAGE.PHONE_TO_AI} {data.phoneToAi}건 · {STAGE.AI_TO_BACKEND} {data.aiToBackend}건 · {STAGE.BACKEND_TO_DB} {data.backendToDb}건</p>
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data">
                  <thead><tr><th>세션</th><th>끝난 시각</th><th className="num">센 횟수 / 저장</th><th>빠진 회차</th><th className="num">잃은 프레임</th></tr></thead>
                  <tbody>
                    {data.recent.map((s) => (
                      <tr key={s.sessionId}>
                        <td className="cell-main">#{s.sessionId}</td>
                        <td>{dt(s.comparedAt)}</td>
                        <td className="num">{s.repsCounted} / {s.repsSaved}</td>
                        <td>{s.lostReps.map((r) => `${r.repNumber}회 ${STAGE[r.stage]}`).join(', ') || '—'}</td>
                        <td className="num">{s.framesLost == null ? '모름' : `${s.framesLost} / ${s.framesMade}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
