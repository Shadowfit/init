import { useState } from 'react';
import { api } from '../api';
import { dt } from '../format';
import type { OutboxFailedItem, Page } from '../types';
import { Confirm, ErrorBox, PageHead, Pager, Spinner, useLoad, useToast } from '../ui';
import { errorMessage } from '../errors';

/** 이벤트 종류 → 운영자가 읽을 이름과 «다시 보내면 무엇이 일어나나». */
const TYPES: Record<string, { label: string; effect: string }> = {
  STOP_ANALYSIS: { label: '분석 종료 알림', effect: 'AI 에 이 세션의 분석을 끝내라고 다시 알립니다. AI 가 세션을 아직 들고 있으면 결과가 돌아옵니다.' },
  REATTACH_ANALYSIS: { label: '분석 재부착', effect: 'AI 에 이 세션을 다시 붙이라고 알립니다.' },
  PUSH_NOTIFICATION: { label: '푸시 알림', effect: '이 알림을 다시 보냅니다. 늦게 도착할 수 있습니다.' },
  SESSION_COMPLETED: { label: '운동 완료 피드', effect: '완료 피드 글을 다시 만듭니다(이미 있으면 건너뜁니다).' },
  UNLINK_KAKAO: { label: '카카오 연결 해제', effect: '탈퇴 회원의 카카오 연결 해제를 다시 시도합니다.' },
  PURGE_MEMBER_DATA: { label: '탈퇴 데이터 정리', effect: '탈퇴 회원의 자세 데이터·사진 삭제를 다시 시도합니다.' },
  GENERATE_WEEKLY_REPORT: { label: '주간 리포트 생성', effect: '이미 템플릿 리포트로 대체돼 다시 보내지 않습니다.' },
};

/**
 * 끝내 못 보낸(FAILED) 아웃박스 이벤트 — 문서 38 D2.
 * 알람(outbox FAILED)이 울렸을 때 «무엇이 왜 실패했고, 다시 보낼지» 를 여기서 정한다.
 */
export default function OutboxFailed() {
  const toast = useToast();
  const [q, setQ] = useState({ type: '', page: 0 });
  const [target, setTarget] = useState<OutboxFailedItem | null>(null);
  const { data, error, loading, reload } = useLoad(
    () => api<Page<OutboxFailedItem>>('/admin/outbox/failed', { query: { type: q.type || undefined, page: q.page, size: 20 } }),
    [q.type, q.page],
  );

  return (
    <>
      <PageHead title="전송 실패" sub="재시도를 다 쓰고도 못 보낸 이벤트예요. 원인을 보고 다시 보낼 수 있어요. 누가 언제 다시 보냈는지 남습니다." />
      <div className="card">
        <div className="filters">
          <label className="field"><span>종류</span>
            <select id="outbox-type" className="select" value={q.type} onChange={(e) => setQ({ type: e.target.value, page: 0 })}>
              <option value="">전체</option>
              {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
        </div>
        {error ? <ErrorBox message={error} /> : loading && !data ? <Spinner /> : data && (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead><tr>
                  <th className="num">#</th><th>종류</th><th>대상</th><th className="num">재시도</th>
                  <th>실패 원인</th><th>생성</th><th>다시 보낸 기록</th><th aria-label="작업" />
                </tr></thead>
                <tbody>
                  {data.content.length === 0 && <tr><td colSpan={8} className="empty">실패한 이벤트가 없어요.</td></tr>}
                  {data.content.map((e) => (
                    <tr key={e.id}>
                      <td className="num mono">{e.id}</td>
                      <td className="cell-main">{TYPES[e.eventType]?.label ?? e.eventType}</td>
                      <td className="mono">{e.aggregateType} {e.aggregateId}</td>
                      <td className="num">{e.retryCount}</td>
                      <td className="mono" title={e.lastError ?? ''}>{e.lastError ? truncate(e.lastError, 80) : '—'}</td>
                      <td className="date">{dt(e.createdAt)}</td>
                      <td className="date">{(e.requeueCount ?? 0) > 0 ? `${e.requeueCount}회 · ${dt(e.lastRequeuedAt)} · ${e.lastRequeuedBy ?? ''}` : '—'}</td>
                      <td>
                        {e.requeueable
                          ? <button className="btn btn-outline" onClick={() => setTarget(e)}>다시 보내기</button>
                          : <span className="muted" title={TYPES[e.eventType]?.effect}>대상 아님</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={data.page} totalPages={data.totalPages} total={data.totalElements} onPage={(p) => setQ((s) => ({ ...s, page: p }))} />
          </>
        )}
      </div>
      {target && (
        <Confirm title="다시 보내기" confirmLabel="다시 보내기"
          message={<>
            <p>#{target.id} {TYPES[target.eventType]?.label ?? target.eventType} ({target.aggregateType} {target.aggregateId})</p>
            <p>{TYPES[target.eventType]?.effect}</p>
            <p className="muted">재시도 횟수를 0 으로 되돌리고 발행기가 곧 다시 보냅니다.</p>
          </>}
          onClose={() => setTarget(null)}
          onConfirm={async () => {
            try { await api(`/admin/outbox/${target.id}/requeue`, { method: 'POST' }); toast('다시 보냈어요.'); reload(); }
            catch (err) { toast(errorMessage(err), true); reload(); }
          }} />
      )}
    </>
  );
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}
