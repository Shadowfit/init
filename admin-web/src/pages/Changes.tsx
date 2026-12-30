import { useState } from 'react';
import { api } from '../api';
import { errorMessage } from '../errors';
import { dt } from '../format';
import type { AdminChange, Page } from '../types';
import { ErrorBox, Modal, PageHead, Pager, Spinner, useLoad, useToast } from '../ui';

const REASON_MAX = 300; // 서버 AdminChangeReasonDto.reason @Size(max = 300)

/** 관리자 웹에서 바꾼 판정 설정의 이력 (#1474). 배포·Terraform·비밀값은 알람 메시지와 recent_changes.py 가 함께 보여 준다. */
export default function Changes() {
  const toast = useToast();
  const [page, setPage] = useState(0);
  const [target, setTarget] = useState<AdminChange | null>(null);
  const { data, error, loading, reload } = useLoad(() => api<Page<AdminChange>>('/admin/changes', { query: { page, size: 20 } }), [page]);
  return (
    <>
      <PageHead title="변경 이력" sub="판정 기준, AI 분석 켜기·끄기, 기준 동작을 바꾼 기록이에요. 점수나 신고가 갑자기 달라졌을 때 먼저 확인하세요." />
      <div className="card">
        {error ? <ErrorBox message={error} /> : loading && !data ? <Spinner /> : data && (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>시각</th><th>바꾼 것</th><th>바꾼 사람</th><th>이유</th><th aria-label="작업" /></tr></thead>
                <tbody>
                  {data.content.length === 0 && <tr><td colSpan={5} className="empty">아직 바꾼 기록이 없어요.</td></tr>}
                  {data.content.map((c) => (
                    <tr key={c.id}>
                      <td className="date">{dt(c.changedAt)}</td>
                      <td className="cell-main">{c.summary}</td>
                      <td>{c.changedBy ?? '알 수 없음'}</td>
                      <td style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{c.reason ?? '아직 안 적음'}</td>
                      <td><button className={`btn btn-sm ${c.reason ? 'btn-outline' : 'btn-primary'}`} onClick={() => setTarget(c)}>{c.reason ? '이유 고치기' : '이유 적기'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={data.page} totalPages={data.totalPages} total={data.totalElements} onPage={setPage} />
          </>
        )}
      </div>
      {target && <ReasonModal change={target} onClose={() => setTarget(null)} onDone={() => { toast('이유를 저장했어요.'); setTarget(null); reload(); }} />}
    </>
  );
}

function ReasonModal({ change, onClose, onDone }: { change: AdminChange; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState(change.reason ?? '');
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      await api(`/admin/changes/${change.id}/reason`, { method: 'PUT', body: { reason: reason.trim() } });
      onDone();
    } catch (e) {
      toast(errorMessage(e), true);
      setBusy(false);
    }
  }
  return (
    <Modal title="바꾼 이유" onClose={onClose} footer={
      <>
        <button className="btn btn-outline" onClick={onClose}>취소</button>
        <button className="btn btn-primary" disabled={busy || !reason.trim()} onClick={submit}>저장</button>
      </>
    }>
      <p>{change.summary}</p>
      <label className="field"><span>이유</span>
        <textarea id="change-reason" className="textarea" rows={4} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
    </Modal>
  );
}
