import { useState } from 'react';
import { api } from '../api';
import { dt } from '../format';
import type { Page, VerdictLabelExport, VerdictReport } from '../types';
import { Badge, ErrorBox, PageHead, Pager, Spinner, Sync, useLoad, useToast } from '../ui';
import { errorMessage } from '../errors';

/**
 * 판정 신고 — docs/decisions/verdict-report.md. 회원이 «이 판정이 틀렸어요» 로 보낸 회차를 보고 정답을 정한다.
 * 신고는 정답이 아니다. 여기서 정답을 정한 것만 라벨 파일(accuracy_report.py 형식)로 받는다.
 */

type Status = 'OPEN' | 'REVIEWED';
type Truth = NonNullable<VerdictReport['truth']>;

const STATUS: Record<Status, string> = { OPEN: '확인 전', REVIEWED: '확인함' };
const REASON: Record<VerdictReport['reason'], string> = {
  SCORE_TOO_LOW: '자세가 괜찮았는데 점수가 낮다',
  SCORE_TOO_HIGH: '자세가 틀렸는데 점수가 높다',
  WRONG_FEEDBACK: '하지 않은 실수를 알려 줬다',
  NOT_A_REP: '한 회가 아닌데 셌다',
  SHOULD_COUNT: '한 회를 했는데 세지 않았다',
};
const TRUTH: Record<Truth, string> = {
  GOOD: '좋은 자세', BAD: '틀린 자세', NOT_A_REP: '한 회 아님', UNKNOWN: '알 수 없음',
};
// 앱(types/feedback.ts·types/pose.ts)이 회원에게 보이는 말과 같게 둔다.
const FEEDBACK: Record<string, string> = {
  KNEE_OUT: '무릎이 발끝보다 나감', KNEE_IN: '무릎이 안쪽으로 모임', HIP_LOW: '엉덩이 처짐', HIP_HIGH: '엉덩이 과도하게 들림',
  BACK_BENT: '등 굽음', SHOULDER_TILT: '어깨 비대칭', ELBOW_BENT: '팔꿈치 굽음', HEAD_DOWN: '고개 숙임',
  TRUNK_FOLD: '상체만 숙여짐', HEEL_LIFT: '뒤꿈치 들림',
};
const REJECT: Record<string, string> = { DEPTH_NOT_CONFIRMED: '바닥 자세 미확인', SPLIT_STANCE: '런지 자세' };

export default function VerdictReports() {
  const toast = useToast();
  const [q, setQ] = useState<{ status: Status; page: number }>({ status: 'OPEN', page: 0 });
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useLoad(
    () => api<Page<VerdictReport>>('/admin/verdict-reports', { query: { status: q.status, page: q.page, size: 20 } }),
    [q.status, q.page],
  );

  async function run(work: () => Promise<void>) {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      toast(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }

  const review = (id: number, truth: Truth) => run(async () => {
    await api(`/admin/verdict-reports/${id}/truth`, { method: 'PUT', body: { truth } });
    toast(`정답을 «${TRUTH[truth]}» 로 정했어요.`);
    reload();
  });

  const download = () => run(async () => {
    const file = await api<VerdictLabelExport>('/admin/verdict-reports/labels');
    if (file.count === 0) {
      toast('정답을 정한 신고가 아직 없어요.', true);
      return;
    }
    save('labels.csv', file.labels);
    save('results.csv', file.results);
    toast(`회차 ${file.count}개를 내려받았어요.`);
  });

  return (
    <>
      <PageHead title="판정 신고"
        sub="회원이 «이 판정이 틀렸어요» 로 보낸 회차예요. 신고는 정답이 아니니 기록을 보고 정답을 정해 주세요. 남은 기록만으로 알 수 없으면 «알 수 없음» 으로 두면 라벨에서 빠져요."
        actions={<button className="btn btn-outline" disabled={busy} onClick={download}>라벨 내려받기</button>} />
      <div className="card">
        <div className="filters">
          <label className="field"><span>상태</span>
            <select id="verdict-status" className="select" value={q.status} onChange={(e) => setQ({ status: e.target.value as Status, page: 0 })}>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
        {error ? <ErrorBox message={error} /> : loading && !data ? <Spinner /> : data && (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>회차</th><th>AI 판정</th><th>회원이 고른 이유</th><th>보낸 시각</th><th>정답</th></tr></thead>
                <tbody>
                  {data.content.length === 0 && (
                    <tr><td colSpan={5} className="empty">{q.status === 'OPEN' ? '확인할 신고가 없어요.' : '확인한 신고가 없어요.'}</td></tr>
                  )}
                  {data.content.map((v) => (
                    <tr key={v.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div className="cell-main">{v.exerciseName} · {v.counted ? `${v.repNo}회차` : `미인정 ${v.repNo}`}</div>
                        <div className="cell-sub mono">세션 #{v.sessionId}</div>
                        <div className="cell-sub mono" title="판정 규칙: 코드 버전-정석 기준-주의 기준">{v.judgementRule ?? '규칙 모름'}</div>
                      </td>
                      <td>
                        <Sync value={v.aiSyncRate} />{' '}
                        {v.counted
                          ? <Badge tone={v.aiGood ? 'b-ok' : 'b-warn'}>{v.aiGood ? '좋은 자세' : '틀린 자세'}</Badge>
                          : <Badge tone="b-neutral">세지 않음</Badge>}
                        <div className="cell-sub" style={{ marginTop: 4 }}>
                          {[
                            v.aiKneeAngle != null && `무릎각 ${v.aiKneeAngle.toFixed(0)}°`,
                            v.aiFeedback.length > 0 && `알림: ${v.aiFeedback.map((f) => FEEDBACK[f] ?? f).join(', ')}`,
                            v.aiRejectReason && `이유: ${REJECT[v.aiRejectReason] ?? v.aiRejectReason}`,
                          ].filter(Boolean).join(' · ')}
                        </div>
                      </td>
                      <td>{REASON[v.reason] ?? v.reason}</td>
                      <td className="date">{dt(v.createdAt)}</td>
                      <td>
                        <div className="page-actions">
                          {(Object.keys(TRUTH) as Truth[]).map((t) => (
                            <button key={t} aria-pressed={v.truth === t} disabled={busy}
                              className={`btn btn-sm ${v.truth === t ? 'btn-primary' : 'btn-outline'}`}
                              onClick={() => review(v.id, t)}>
                              {TRUTH[t]}
                            </button>
                          ))}
                        </div>
                        {v.truth && <div className="cell-sub" style={{ marginTop: 4 }}>{dt(v.reviewedAt)} · {v.reviewedBy}</div>}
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
    </>
  );
}

function save(name: string, text: string) {
  const href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
  // 곧바로 지우면 브라우저가 받기 전에 주소가 사라질 수 있다.
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
