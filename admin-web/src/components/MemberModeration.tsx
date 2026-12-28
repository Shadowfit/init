import { useState } from 'react';
import { api } from '../api';
import { dt } from '../format';
import type { ModerationAction, Page, ReportTarget, SuspendPeriod } from '../types';
import { Badge, ErrorBox, Modal, Spinner, useLoad, useToast } from '../ui';
import { errorMessage } from '../errors';

/** 신고 검수·회원 상세가 같이 쓰는 조치 화면 — 정지·해제 확인창과 조치 기록 표(문서 40 R4). */

export const TARGET: Record<ReportTarget['targetType'], string> = { FEED_POST: '피드 글', CHEER: '응원', MEMBER: '회원' };
const ACTION: Record<ModerationAction['action'], string> = {
  REMOVE_CONTENT: '삭제', RESTORE_CONTENT: '복구', DISMISS_REPORT: '기각', SUSPEND: '정지', UNSUSPEND: '정지 해제',
};
const PERIOD: Record<SuspendPeriod, string> = { DAYS_7: '7일', DAYS_30: '30일', PERMANENT: '영구' };

export function SuspendModal({ member, kind, onClose, onDone }: {
  member: { id: number; username: string }; kind: 'suspend' | 'unsuspend'; onClose: () => void; onDone: () => void;
}) {
  const toast = useToast();
  const [period, setPeriod] = useState<SuspendPeriod>('DAYS_7');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const suspend = kind === 'suspend';
  const max = suspend ? 280 : 300;

  async function submit() {
    setBusy(true);
    try {
      const text = reason.trim() || undefined;
      await api(`/admin/members/${member.id}/${kind}`, { method: 'POST', body: suspend ? { period, reason: text } : { reason: text } });
      toast(suspend ? `${member.username}님을 정지했어요.` : `${member.username}님의 정지를 풀었어요.`);
      onDone();
      onClose();
    } catch (e) {
      toast(errorMessage(e), true);
      setBusy(false);
    }
  }

  return (
    <Modal title={suspend ? '회원 정지' : '정지 해제'} onClose={onClose} footer={
      <>
        <button className="btn btn-outline" onClick={onClose}>취소</button>
        <button className={`btn ${suspend ? 'btn-danger' : 'btn-primary'}`} disabled={busy} onClick={submit}>
          {suspend ? `${PERIOD[period]} 정지` : '정지 해제'}
        </button>
      </>
    }>
      <p><b>{member.username}</b> · 회원 #{member.id}</p>
      {suspend ? (
        <>
          <p>바로 로그아웃되고 기간이 끝날 때까지 로그인할 수 없어요. 그동안 이 회원의 글과 응원은 다른 회원에게 안 보이고, 정지가 끝나면 다시 보여요. 이 회원에 대한 검토 대기 신고는 «조치함» 으로 닫혀요.</p>
          <p className="cell-sub">이미 정지 중이면 지금부터 새 기간으로 바뀌어요. 문제가 된 글은 따로 삭제해야 정지가 끝난 뒤에도 안 보여요.</p>
          <fieldset style={{ border: 0, padding: 0, margin: '12px 0 0', display: 'flex', gap: 16 }}>
            <legend className="cell-sub" style={{ marginBottom: 6 }}>기간</legend>
            {(Object.keys(PERIOD) as SuspendPeriod[]).map((p) => (
              <label key={p} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input type="radio" name="suspend-period" value={p} checked={period === p} onChange={() => setPeriod(p)} />{PERIOD[p]}
              </label>
            ))}
          </fieldset>
        </>
      ) : <p>바로 다시 로그인할 수 있고, 가려졌던 글과 응원이 다시 보여요. 따로 삭제한 글은 그대로 삭제 상태예요.</p>}
      <label className="field" style={{ marginTop: 12 }}>
        <span>사유 (선택, 기록에만 남고 회원에게는 안 보여요)</span>
        <textarea id="suspend-reason" className="textarea" maxLength={max} value={reason}
          onChange={(e) => setReason(e.target.value)} placeholder={suspend ? '예: 욕설 반복' : '예: 이의 제기 확인'} />
      </label>
      <div className="cell-sub" style={{ textAlign: 'right' }}>{reason.length}/{max}</div>
    </Modal>
  );
}

/** 대상 하나의 조치 기록. {@code version} 이 바뀌면 다시 읽는다. */
export function TargetActions({ type, id, version = 0 }: { type: ReportTarget['targetType']; id: number; version?: number }) {
  const { data, error, loading } = useLoad(
    () => api<Page<ModerationAction>>('/admin/moderation-actions', { query: { targetType: type, targetId: id, size: 50 } }),
    [type, id, version],
  );
  return error ? <ErrorBox message={error} /> : loading && !data ? <Spinner /> : data && <ActionTable rows={data.content} showTarget={false} />;
}

export function ActionTable({ rows, showTarget }: { rows: ModerationAction[]; showTarget: boolean }) {
  return (
    <div className="table-wrap">
      <table className="data">
        <thead><tr>
          <th>시각</th><th>조치</th>{showTarget && <th>대상</th>}<th>관리자</th><th>사유</th>
        </tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={showTarget ? 5 : 4} className="empty">기록이 없어요.</td></tr>}
          {rows.map((a) => (
            <tr key={a.id}>
              <td className="date">{dt(a.createdAt)}</td>
              <td><Badge tone={a.action === 'REMOVE_CONTENT' || a.action === 'SUSPEND' ? 'b-danger' : 'b-neutral'}>{ACTION[a.action] ?? a.action}</Badge></td>
              {showTarget && <td className="mono">{TARGET[a.targetType]} #{a.targetId}</td>}
              <td>{a.adminEmail}</td>
              <td>{a.reason ?? <span className="cell-sub">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
