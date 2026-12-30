import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { dt } from '../format';
import type { Inquiry, InquiryCause, Page } from '../types';
import { Badge, ErrorBox, Modal, PageHead, Pager, Spinner, useLoad, useToast } from '../ui';
import { errorMessage } from '../errors';
import InquiryCauses from '../components/InquiryCauses';
import { CAUSE, hasBlank, REPLIES } from '../inquiryReplies';

/** 1:1 문의 — 문서 42. 오래 기다린 것부터 보고 답한다. 답은 회원의 앱에 «답변 도착» 으로 보인다(메일·푸시는 가지 않는다). */

type Status = 'OPEN' | 'ANSWERED';
const STATUS: Record<Status, string> = { OPEN: '답변 대기', ANSWERED: '답변함' };
const CATEGORY: Record<Inquiry['category'], string> = {
  ACCOUNT: '계정', WORKOUT: '운동·자세 분석', BUG: '오류 신고', SUGGESTION: '제안', OTHER: '기타',
};
const ANSWER_MAX = 1000; // 서버 InquiryAnswerRequestDto.answer @Size(max = 1000)

export default function Inquiries() {
  const toast = useToast();
  const [q, setQ] = useState<{ status: Status; page: number }>({ status: 'OPEN', page: 0 });
  const [target, setTarget] = useState<Inquiry | null>(null);
  const [version, setVersion] = useState(0);
  const { data, error, loading, reload } = useLoad(
    () => api<Page<Inquiry>>('/admin/inquiries', { query: { status: q.status, page: q.page, size: 20 } }),
    [q.status, q.page],
  );

  return (
    <>
      <PageHead title="문의" sub="회원이 앱에서 보낸 1:1 문의예요. 오래 기다린 것부터 보여요. 답하면 회원의 마이페이지에 «답변 도착» 이 떠요." />
      <InquiryCauses version={version} />
      <div className="card">
        <div className="filters">
          <label className="field"><span>상태</span>
            <select id="inquiry-status" className="select" value={q.status} onChange={(e) => setQ({ status: e.target.value as Status, page: 0 })}>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
        {error ? <ErrorBox message={error} /> : loading && !data ? <Spinner /> : data && (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>회원</th><th>종류</th><th>내용</th><th>보낸 시각</th><th aria-label="작업" /></tr></thead>
                <tbody>
                  {data.content.length === 0 && (
                    <tr><td colSpan={5} className="empty">{q.status === 'OPEN' ? '답변을 기다리는 문의가 없어요.' : '답변한 문의가 없어요.'}</td></tr>
                  )}
                  {data.content.map((i) => (
                    <tr key={i.id}>
                      <td><div className="cell-main">{i.username}</div><div className="cell-sub">{i.email}</div></td>
                      <td style={{ whiteSpace: 'nowrap' }}><Badge tone="b-neutral" plain>{CATEGORY[i.category] ?? i.category}</Badge></td>
                      <td style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', minWidth: 260, maxWidth: 520 }}>
                        {i.content}
                        <Diagnostics inquiry={i} />
                        {i.answer && (
                          <div style={{ marginTop: 10 }}>
                            <div className="cell-sub">답변 · {dt(i.answeredAt)} · {i.answeredBy} · {i.answerRead ? '회원이 읽음' : '아직 안 읽음'}</div>
                            {i.answer}
                            <div className="cell-sub" style={{ marginTop: 6 }}>
                              원인 {i.cause ? CAUSE[i.cause] : '아직 안 고름'}{i.issueNumber && ` · 이슈 #${i.issueNumber}`} · {i.resolved ? '해결됨' : '해결 안 됨'}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="date">{dt(i.createdAt)}</td>
                      <td>
                        <button className={`btn btn-sm ${i.answer ? 'btn-outline' : 'btn-primary'}`} onClick={() => setTarget(i)}>
                          {i.answer ? '답변 고치기' : '답변'}
                        </button>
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
        <AnswerModal inquiry={target} onClose={() => setTarget(null)}
          onDone={(message) => { toast(message); setTarget(null); setVersion((v) => v + 1); reload(); }} />
      )}
    </>
  );
}

const POSE_MODEL: Record<string, string> = { full: '기본 모델', lite: '가벼운 모델', unsupported: '지원하지 않는 기기' };
const NETWORK: Record<string, string> = { wifi: '와이파이', cellular: '모바일 데이터', none: '연결 안 됨', other: '그 밖의 연결' };

/** 회원이 함께 보낸 기기 정보(#1507)와 그 회원의 운동으로 가는 길. 문의 번호로 로그를 찾는 방법은 docs/alarm-runbook.md. */
function Diagnostics({ inquiry: { email, diagnostics: d } }: { inquiry: Inquiry }) {
  const parts = d ? [
    d.appVersion && `앱 ${d.appVersion}`, d.os, d.device, d.poseModel && POSE_MODEL[d.poseModel],
    d.fps != null && `1초에 ${d.fps}장`, d.network && NETWORK[d.network], d.errorId && `문의 번호 ${d.errorId}`,
  ].filter(Boolean) : [];
  return (
    <div className="cell-sub" style={{ marginTop: 6 }}>
      {parts.length ? parts.join(' · ') : '기기 정보 없음'} · <Link to={`/sessions?keyword=${encodeURIComponent(email)}`}>운동 보기</Link>
    </div>
  );
}

function AnswerModal({ inquiry, onClose, onDone }: { inquiry: Inquiry; onClose: () => void; onDone: (message: string) => void }) {
  const toast = useToast();
  const [answer, setAnswer] = useState(inquiry.answer ?? '');
  const [cause, setCause] = useState<InquiryCause | ''>(inquiry.cause ?? '');
  const [issue, setIssue] = useState(inquiry.issueNumber ? String(inquiry.issueNumber) : '');
  const [resolved, setResolved] = useState(inquiry.resolved);
  const [busy, setBusy] = useState(false);
  const blank = hasBlank(answer);
  // 답을 그대로 두고 원인만 바꾸면 회원에게 «답변 도착» 이 다시 뜨지 않게 따로 보낸다.
  const answerChanged = answer.trim() !== (inquiry.answer ?? '');

  /** 버그는 답해도 고쳐진 것이 아니라 «해결됨» 을 직접 고르게 둔다. */
  function pickCause(next: InquiryCause) {
    setCause(next);
    setResolved(next !== 'BUG' && next !== 'UNKNOWN');
  }

  function insertReply(title: string) {
    const reply = REPLIES.find((r) => r.title === title);
    if (!reply) return;
    setAnswer((prev) => (prev.trim() ? `${prev.trimEnd()}\n\n${reply.text}` : reply.text).slice(0, ANSWER_MAX));
    if (!cause) pickCause(reply.cause);
  }

  async function submit() {
    setBusy(true);
    try {
      const triage = { cause, issueNumber: issue ? Number(issue) : null, resolved };
      if (answerChanged) await api(`/admin/inquiries/${inquiry.id}/answer`, { method: 'PUT', body: { answer: answer.trim(), triage } });
      else await api(`/admin/inquiries/${inquiry.id}/triage`, { method: 'PUT', body: triage });
      onDone(answerChanged ? '답변을 보냈어요.' : '원인을 저장했어요.');
    } catch (e) {
      toast(errorMessage(e), true); // 쓴 답은 창에 그대로 둔다
      setBusy(false);
    }
  }

  return (
    <Modal title={inquiry.answer ? '답변 고치기' : '답변'} onClose={onClose} footer={
      <>
        <button className="btn btn-outline" onClick={onClose}>취소</button>
        <button className="btn btn-primary" disabled={busy || !answer.trim() || blank || !cause} onClick={submit}>{answerChanged ? '답변 보내기' : '원인만 저장'}</button>
      </>
    }>
      <p><b>{inquiry.username}</b> · {CATEGORY[inquiry.category] ?? inquiry.category} · {dt(inquiry.createdAt)}</p>
      <p style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{inquiry.content}</p>
      <Diagnostics inquiry={inquiry} />
      <label className="field" style={{ marginTop: 12 }}>
        <span>자주 쓰는 답변 (넣은 뒤 읽고 고쳐 주세요)</span>
        <select id="inquiry-reply" className="select" value="" onChange={(e) => insertReply(e.target.value)}>
          <option value="">고르기</option>
          {REPLIES.map((r) => <option key={r.title} value={r.title}>{r.title}</option>)}
        </select>
      </label>
      <label className="field" style={{ marginTop: 12 }}>
        <span>답변 (회원에게 그대로 보여요{inquiry.answer ? '. 고치면 «답변 도착» 이 다시 떠요' : ''})</span>
        <textarea id="inquiry-answer" className="textarea" rows={8} maxLength={ANSWER_MAX} value={answer} onChange={(e) => setAnswer(e.target.value)} />
      </label>
      <div className="cell-sub" style={{ textAlign: 'right' }}>{blank && '〔 〕 를 고쳐 써야 보낼 수 있어요 · '}{answer.length}/{ANSWER_MAX}</div>
      <div className="filters" style={{ marginTop: 12 }}>
        <label className="field"><span>원인 (회원에게 안 보여요)</span>
          <select id="inquiry-cause" className="select" value={cause} onChange={(e) => pickCause(e.target.value as InquiryCause)}>
            <option value="" disabled>고르기</option>
            {Object.entries(CAUSE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="field"><span>GitHub 이슈 번호</span>
          <input id="inquiry-issue" className="input" inputMode="numeric" maxLength={7} value={issue} onChange={(e) => setIssue(e.target.value.replace(/\D/g, '').replace(/^0+/, ''))} />
        </label>
        <label className="field"><span>해결됨</span>
          <input id="inquiry-resolved" type="checkbox" checked={resolved} onChange={(e) => setResolved(e.target.checked)} />
        </label>
      </div>
      <p className="cell-sub">이슈에는 회원 이름, 이메일, 문의 내용을 옮기지 마세요.</p>
    </Modal>
  );
}
