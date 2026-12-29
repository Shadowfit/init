import { useState } from 'react';
import { api, photoSrc } from '../api';
import { ActionTable, SuspendModal, TARGET, TargetActions } from '../components/MemberModeration';
import { dt, suspension, toDate } from '../format';
import type { ModerationAction, Page, ReportTarget } from '../types';
import { Badge, ErrorBox, Modal, PageHead, Pager, Spinner, useLoad, useToast } from '../ui';
import { errorMessage } from '../errors';

/**
 * 신고 검수 — 문서 40 R2·R4, 문서 38 «신고 검수 화면이 없다».
 *
 * 신고가 쌓이면 서버가 글·응원을 자동으로 숨긴다. 그 뒤 관리자가 여기서 보고 «삭제» 하거나 «복구(기각)» 한다.
 * 신고는 대상 단위로 묶여 오고, 처리하면 그 대상의 검토 전 신고가 한꺼번에 닫힌다. 모든 조치는 기록에 남는다.
 * 앱스토어 심사(Apple 1.2)는 신고에 «제때» 대응하는 수단을 본다 — 첫 신고 뒤 24시간이 넘은 건을 눈에 띄게 한다.
 */

type Status = 'OPEN' | 'ACTIONED' | 'DISMISSED';
type TargetType = ReportTarget['targetType'];

const STATUS: Record<Status, string> = { OPEN: '검토 대기', ACTIONED: '조치함(삭제·정지)', DISMISSED: '기각' };
const REASON: Record<string, string> = {
  SPAM: '스팸·홍보', ABUSE: '욕설·괴롭힘', SEXUAL: '성적인 내용', HATE: '혐오', PRIVACY: '개인정보 노출', OTHER: '기타',
};
const DAY_MS = 24 * 60 * 60 * 1000;

/** 지금 공개 상태 — 자동 숨김(HIDDEN)·삭제(REMOVED)·공개(null). */
function visibility(t: ReportTarget) {
  if (!t.targetExists) return <Badge tone="b-neutral">이미 지워짐</Badge>;
  if (t.targetType === 'MEMBER') return null;
  if (t.moderationStatus === 'REMOVED') return <Badge tone="b-danger">삭제됨</Badge>;
  if (t.moderationStatus === 'HIDDEN') return <Badge tone="b-warn">자동 숨김</Badge>;
  return <Badge tone="b-ok">공개 중</Badge>;
}

function waiting(t: ReportTarget, status: Status) {
  const first = toDate(t.firstReportedAt);
  if (status !== 'OPEN' || !first) return null;
  const hours = Math.floor((Date.now() - first.getTime()) / (60 * 60 * 1000));
  const label = hours < 1 ? '1시간 안' : hours < 48 ? `${hours}시간째` : `${Math.floor(hours / 24)}일째`;
  return Date.now() - first.getTime() >= DAY_MS
    ? <Badge tone="b-danger">{label} 대기 · 24시간 넘음</Badge>
    : <span className="cell-sub">{label} 대기</span>;
}

type Pending = { target: ReportTarget; kind: 'remove' | 'restore' };

export default function Reports() {
  const toast = useToast();
  const [q, setQ] = useState<{ status: Status; type: '' | TargetType; page: number }>({ status: 'OPEN', type: '', page: 0 });
  const [pending, setPending] = useState<Pending | null>(null);
  const [suspending, setSuspending] = useState<ReportTarget | null>(null);
  const [history, setHistory] = useState<ReportTarget | null>(null);
  // 조치하면 아래 «최근 조치 기록» 도 다시 읽는다
  const [actionsVersion, setActionsVersion] = useState(0);
  const { data, error, loading, reload } = useLoad(
    () => api<Page<ReportTarget>>('/admin/reports', { query: { status: q.status, targetType: q.type || undefined, page: q.page, size: 20 } }),
    [q.status, q.type, q.page],
  );

  return (
    <>
      <PageHead title="신고 검수"
        sub="신고가 쌓이면 글·응원은 자동으로 숨겨져요. 보고 삭제하거나, 문제가 없으면 복구(기각)하세요. 반복하는 회원은 정지할 수 있어요. 오래 기다린 것부터 보여요. 모든 조치는 기록에 남아요." />
      <div className="card">
        <div className="filters">
          <label className="field"><span>상태</span>
            <select id="report-status" className="select" value={q.status} onChange={(e) => setQ({ status: e.target.value as Status, type: q.type, page: 0 })}>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="field"><span>대상</span>
            <select id="report-type" className="select" value={q.type} onChange={(e) => setQ({ status: q.status, type: e.target.value as '' | TargetType, page: 0 })}>
              <option value="">전체</option>
              {Object.entries(TARGET).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
        {error ? <ErrorBox message={error} /> : loading && !data ? <Spinner /> : data && (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead><tr>
                  <th>대상</th><th>내용 · 작성자</th><th>신고</th><th>신고 시각</th><th>지금</th><th aria-label="작업" />
                </tr></thead>
                <tbody>
                  {data.content.length === 0 && (
                    <tr><td colSpan={6} className="empty">{q.status === 'OPEN' ? '검토할 신고가 없어요.' : '해당하는 신고가 없어요.'}</td></tr>
                  )}
                  {data.content.map((t) => (
                    <tr key={`${t.targetType}-${t.targetId}`}>
                      <td style={{ whiteSpace: 'nowrap' }}><div className="cell-main">{TARGET[t.targetType]}</div><div className="cell-sub mono">#{t.targetId}</div></td>
                      <td>
                        <Preview t={t} />
                        <div className="cell-sub" style={{ marginTop: 6 }}>
                          {t.ownerUsername ?? '탈퇴한 회원'}{t.groupName ? ` · ${t.groupName}` : ''}
                          {suspension(t.ownerSuspendedUntil) && <> <Badge tone="b-danger">{suspension(t.ownerSuspendedUntil)}</Badge></>}
                        </div>
                      </td>
                      <td>
                        <div className="cell-main">{t.reportCount}건</div>
                        {reasonList(t.reasons)}
                      </td>
                      <td className="date">
                        <div>{dt(t.firstReportedAt)}</div>
                        {t.lastReportedAt !== t.firstReportedAt && <div className="cell-sub">마지막 {dt(t.lastReportedAt)}</div>}
                        {waiting(t, q.status)}
                      </td>
                      <td>{visibility(t)}</td>
                      <td>
                        <div className="page-actions">
                          {/* 신고된 뒤 작성자가 지운 응원(행이 남아 모임이 있다)도 삭제로 확정할 수 있다 — 기각하면 작성자가 다시 써서 보이게 할 수 있다 */}
                          {q.status === 'OPEN' && (t.targetExists || t.groupId != null) && t.targetType !== 'MEMBER' && (
                            <button className="btn btn-danger btn-sm" onClick={() => setPending({ target: t, kind: 'remove' })}>삭제</button>
                          )}
                          {/* 대상이 이미 지워졌어도 신고는 닫을 수 있어야 한다 — 없으면 «24시간 넘음» 이 영영 남는다 */}
                          {q.status === 'OPEN' && (
                            <button className="btn btn-outline btn-sm" onClick={() => setPending({ target: t, kind: 'restore' })}>
                              {t.targetType === 'MEMBER' || !t.targetExists ? '기각' : '복구·기각'}
                            </button>
                          )}
                          {q.status !== 'OPEN' && t.targetExists && t.moderationStatus === 'REMOVED' && (
                            <button className="btn btn-outline btn-sm" onClick={() => setPending({ target: t, kind: 'restore' })}>복구</button>
                          )}
                          {t.ownerId != null && !suspension(t.ownerSuspendedUntil) && (
                            <button className="btn btn-outline btn-sm" onClick={() => setSuspending(t)}>
                              {t.targetType === 'MEMBER' ? '정지' : '작성자 정지'}
                            </button>
                          )}
                          <button className="btn btn-link btn-sm" onClick={() => setHistory(t)}>기록</button>
                        </div>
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

      <RecentActions version={actionsVersion} />

      {pending && (
        <ActionModal pending={pending} onClose={() => setPending(null)}
          onDone={(msg) => { toast(msg); reload(); setActionsVersion((v) => v + 1); }}
          onError={(msg) => { toast(msg, true); reload(); }} />
      )}
      {suspending?.ownerId != null && (
        <SuspendModal kind="suspend" member={{ id: suspending.ownerId, username: suspending.ownerUsername ?? '회원' }}
          onClose={() => setSuspending(null)} onDone={() => { reload(); setActionsVersion((v) => v + 1); }} />
      )}
      {history && <HistoryModal target={history} onClose={() => setHistory(null)} />}
    </>
  );
}

function Preview({ t }: { t: ReportTarget }) {
  // 신고 뒤에 작성자가 지우거나 고친 응원 — 신고 당시 문구가 판단 근거다. 지금 문구와 같으면 두 번 보이지 않게 한다.
  const before = (t.reportedTexts ?? []).filter((x) => x !== t.text).map((x) => (
    <div key={x} style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxWidth: 420 }}><span className="cell-sub">신고 당시 </span>{x}</div>
  ));
  if (!t.targetExists) return <><span className="cell-sub">대상이 이미 지워졌어요.</span>{before}</>;
  const src = t.imageUrl?.startsWith('/') ? photoSrc(t.imageUrl) : t.imageUrl;
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', minWidth: 240, maxWidth: 420 }}>
      {src && (
        <a href={src} target="_blank" rel="noreferrer" title="원본 크게 보기">
          <img src={src} alt={`${TARGET[t.targetType]} 사진`} loading="lazy"
            style={{ width: 72, height: 54, objectFit: 'cover', borderRadius: 6, display: 'block' }} />
        </a>
      )}
      <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', flex: 1, minWidth: 140 }}>
        {t.text ? truncate(t.text, 160) : <span className="cell-sub">{t.targetType === 'FEED_POST' ? '(한마디 없음)' : '(내용 없음)'}</span>}
        {before}
      </div>
    </div>
  );
}

function reasonList(reasons: Record<string, number> | undefined) {
  const entries = Object.entries(reasons ?? {}).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return <span className="cell-sub">—</span>;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4, minWidth: 110 }}>
      {entries.map(([k, n]) => <Badge key={k} tone="b-neutral" plain>{REASON[k] ?? k} {n}</Badge>)}
    </div>
  );
}

function ActionModal({ pending, onClose, onDone, onError }: {
  pending: Pending; onClose: () => void; onDone: (msg: string) => void; onError: (msg: string) => void;
}) {
  const { target: t, kind } = pending;
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const remove = kind === 'remove';
  const member = t.targetType === 'MEMBER';
  // 이미 지운 글을 «조치함» 목록에서 되살리는 경우 — 닫힌 신고는 그대로 두고 다시 보이게만 한다
  const undo = !remove && t.moderationStatus === 'REMOVED';
  const gone = !t.targetExists;
  const title = remove ? '삭제' : member || gone ? '신고 기각' : undo ? '복구' : '복구·기각';

  async function submit() {
    setBusy(true);
    try {
      await api(`/admin/reports/targets/${t.targetType}/${t.targetId}/${kind}`, {
        method: 'POST', body: reason.trim() ? { reason: reason.trim() } : undefined,
      });
      onDone(remove ? '삭제했어요. 신고는 «조치함» 으로 닫혔어요.' : undo ? '복구했어요. 다시 보여요.' : '기각했어요. 신고는 «기각» 으로 닫혔어요.');
      onClose();
    } catch (err) {
      onError(errorMessage(err));
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={title} onClose={onClose} footer={
      <>
        <button className="btn btn-outline" onClick={onClose}>취소</button>
        <button className={`btn ${remove ? 'btn-danger' : 'btn-primary'}`} disabled={busy} onClick={submit}>{title}</button>
      </>
    }>
      <p><b>{TARGET[t.targetType]} #{t.targetId}</b> · {t.ownerUsername ?? '탈퇴한 회원'} · 신고 {t.reportCount}건</p>
      {remove && gone
        ? <p>작성자가 이미 지웠어요. 삭제로 확정하면 다시 써도 보이지 않아요. 검토 대기 신고는 «조치함» 으로 닫혀요.</p>
        : remove
        ? <p>모든 회원에게서 이 {TARGET[t.targetType]}을 지워요. 나중에 «조치함» 목록에서 복구할 수 있어요. 검토 대기 신고는 «조치함» 으로 닫혀요.</p>
        : undo
          ? <p>지웠던 {TARGET[t.targetType]}을 다시 모두에게 보이게 해요. 이 조치도 기록에 남아요.</p>
          : gone
          ? <p>대상이 이미 지워졌어요. 검토 대기 신고만 «기각» 으로 닫아요.</p>
          : member
          ? <p>이 회원에 대한 검토 대기 신고를 «기각» 으로 닫아요. 조치가 필요하면 취소하고 «정지» 를 쓰세요.</p>
          : <p>숨김을 풀어 다시 보이게 하고, 검토 대기 신고를 «기각» 으로 닫아요. 기각된 신고는 다음 자동 숨김 판단에 세지 않아요.</p>}
      <label className="field" style={{ marginTop: 12 }}>
        <span>사유 (선택, 기록에 남아요)</span>
        <textarea id="moderation-reason" className="textarea" maxLength={300} value={reason}
          onChange={(e) => setReason(e.target.value)} placeholder="예: 욕설 포함 / 신고 사유와 무관한 내용" />
      </label>
      <div className="cell-sub" style={{ textAlign: 'right' }}>{reason.length}/300</div>
    </Modal>
  );
}

function HistoryModal({ target, onClose }: { target: ReportTarget; onClose: () => void }) {
  return (
    <Modal title={`조치 기록 — ${TARGET[target.targetType]} #${target.targetId}`} onClose={onClose}>
      <TargetActions type={target.targetType} id={target.targetId} />
    </Modal>
  );
}

function RecentActions({ version }: { version: number }) {
  const [page, setPage] = useState(0);
  const { data, error, loading } = useLoad(
    () => api<Page<ModerationAction>>('/admin/moderation-actions', { query: { page, size: 10 } }),
    [page, version],
  );
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="card-head"><b>최근 조치 기록</b><span className="cell-sub">누가 · 언제 · 무엇을</span></div>
      {error ? <ErrorBox message={error} /> : loading && !data ? <Spinner /> : data && (
        <>
          <ActionTable rows={data.content} showTarget />
          <Pager page={data.page} totalPages={data.totalPages} total={data.totalElements} onPage={setPage} />
        </>
      )}
    </div>
  );
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}
