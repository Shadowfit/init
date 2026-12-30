import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api';
import DeliveryCard from '../components/DeliveryCard';
import { dt, dtSec, minutesBetween, SESSION_STATUS } from '../format';
import type { ExerciseListItem, Page, SessionListItem, SessionStatus, SessionTimeline } from '../types';
import { Badge, ErrorBox, Modal, PageHead, Pager, SortTh, Spinner, Sync, useLoad } from '../ui';

type Sort = 'START_TIME' | 'AVG_SYNC_RATE' | 'TOTAL_REPS';

export default function Sessions() {
  const [params] = useSearchParams();
  const [timelineOf, setTimelineOf] = useState<number | null>(null);
  const [q, setQ] = useState({
    keyword: params.get('keyword') ?? '', // 문의 화면의 «운동 보기» 가 회원 이메일을 넣어 연다
    status: '' as SessionStatus | '', exerciseId: '', startedFrom: '', startedTo: '',
    sort: 'START_TIME' as Sort, asc: false, page: 0,
  });
  const set = (patch: Partial<typeof q>) => setQ((p) => ({ ...p, page: 0, ...patch }));

  const exercises = useLoad(() => api<Page<ExerciseListItem>>('/admin/exercises', { query: { size: 100, sort: 'NAME', asc: true } }), []);
  const { data, error, loading } = useLoad(
    () => api<Page<SessionListItem>>('/admin/sessions', { query: { ...q, size: 20 } }),
    [JSON.stringify(q)],
  );

  const sortBy = (s: Sort) => set({ sort: s, asc: q.sort === s ? !q.asc : false });
  const sortTh = (s: Sort) => ({ active: q.sort === s, asc: q.asc, onSort: () => sortBy(s) });

  return (
    <>
      <PageHead title="운동 세션" sub="실패·타임아웃 세션을 추적하고 싱크로율·횟수로 정렬할 수 있어요." />
      <DeliveryCard />
      <div className="card">
        <div className="filters">
          <label className="field"><span>상태</span>
            <select id="session-status" className="select" value={q.status} onChange={(e) => set({ status: e.target.value as SessionStatus | '' })}>
              <option value="">전체</option>
              {Object.entries(SESSION_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
          <label className="field"><span>종목</span>
            <select id="session-exercise" className="select" value={q.exerciseId} onChange={(e) => set({ exerciseId: e.target.value })}>
              <option value="">전체</option>
              {exercises.data?.content.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
          <label className="field"><span>시작일 (부터)</span>
            <input id="session-from" className="input" type="date" value={q.startedFrom} onChange={(e) => set({ startedFrom: e.target.value })} />
          </label>
          <label className="field"><span>시작일 (까지)</span>
            <input id="session-to" className="input" type="date" value={q.startedTo} onChange={(e) => set({ startedTo: e.target.value })} />
          </label>
          <label className="field"><span>회원</span>
            <input id="session-keyword" className="input" placeholder="아이디 또는 이메일" value={q.keyword} onChange={(e) => set({ keyword: e.target.value })} />
          </label>
          {(q.keyword || q.status || q.exerciseId || q.startedFrom || q.startedTo) && (
            <button className="btn btn-outline" onClick={() => set({ keyword: '', status: '', exerciseId: '', startedFrom: '', startedTo: '' })}>필터 초기화</button>
          )}
        </div>
        {error ? <ErrorBox message={error} /> : loading && !data ? <Spinner /> : data && (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead><tr>
                  <th className="num">#</th><th>회원</th><th>종목</th><th>상태</th>
                  <SortTh label="시작" {...sortTh('START_TIME')} />
                  <th className="num">운동 시간</th>
                  <SortTh label="횟수" num {...sortTh('TOTAL_REPS')} />
                  <SortTh label="평균 싱크로율" {...sortTh('AVG_SYNC_RATE')} />
                  <th aria-label="작업" />
                </tr></thead>
                <tbody>
                  {data.content.length === 0 && <tr><td colSpan={9} className="empty">조건에 맞는 세션이 없어요.</td></tr>}
                  {data.content.map((s) => {
                    const mins = minutesBetween(s.startTime, s.endTime);
                    return (
                      <tr key={s.id}>
                        <td className="num mono">{s.id}</td>
                        <td className="cell-main">{s.username}</td>
                        <td>{s.exerciseName}</td>
                        <td><Badge tone={SESSION_STATUS[s.status].tone}>{SESSION_STATUS[s.status].label}</Badge></td>
                        <td className="date">{dt(s.startTime)}</td>
                        <td className="num">{mins == null ? '—' : `${mins}분`}</td>
                        <td className="num">{s.totalReps ?? '—'}</td>
                        <td><Sync value={s.avgSyncRate} /></td>
                        <td><button className="btn btn-sm btn-outline" onClick={() => setTimelineOf(s.id)}>시간표</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pager page={data.page} totalPages={data.totalPages} total={data.totalElements} onPage={(p) => setQ((s) => ({ ...s, page: p }))} />
          </>
        )}
      </div>
      {timelineOf != null && <TimelineModal sessionId={timelineOf} onClose={() => setTimelineOf(null)} />}
    </>
  );
}

const END_REASON: Record<SessionTimeline['endReason'], string> = {
  NOT_ENDED: '아직 안 끝남', USER: '사용자가 끝냄', TIMEOUT: '시간 초과', SERVER_ERROR: '서버 오류', UNKNOWN: '모름 (기록 없음)',
};
const UNMEASURED: Record<string, string> = {
  NO_POSE: '사람을 찾지 못했어요', NOT_FULLY_VISIBLE: '몸이 화면에 다 들어오지 않았어요', NO_REP: '끝까지 한 동작이 없었어요',
};

/** 운동 한 건에 무슨 일이 있었나 — #1508. 문의에 답할 때 본다. 연 사람은 서버 로그에 남는다. */
function TimelineModal({ sessionId, onClose }: { sessionId: number; onClose: () => void }) {
  const { data, error } = useLoad(() => api<SessionTimeline>(`/admin/sessions/${sessionId}/timeline`), [sessionId]);
  return (
    <Modal title={`운동 ${sessionId} 시간표`} onClose={onClose} footer={<button className="btn btn-outline" onClick={onClose}>닫기</button>}>
      {error ? <ErrorBox message={error} /> : !data ? <Spinner /> : (
        <>
          <p><b>{data.username}</b> · {data.exerciseName} · {SESSION_STATUS[data.status].label} · {data.totalReps}회</p>
          <p>끝난 이유: <b>{END_REASON[data.endReason]}</b>
            {data.measurementStatus && ` · 측정 안 됨: ${UNMEASURED[data.measurementStatus] ?? data.measurementStatus}`}</p>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>시각</th><th>일어난 일</th></tr></thead>
              <tbody>
                {data.events.map((e, i) => (
                  <tr key={i}>
                    <td className="date">{dtSec(e.at)}</td>
                    <td><div className="cell-main">{e.title}</div>{e.detail && <div className="cell-sub">{e.detail}</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="cell-sub" style={{ marginTop: 12 }}>기록 없음: {data.notRecorded.join(', ')}</p>
        </>
      )}
    </Modal>
  );
}
