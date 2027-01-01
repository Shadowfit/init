import { useState } from 'react';
import { api } from '../api';
import { errorMessage } from '../errors';
import type { DailyLogAudit, DerivedValueDiff, DerivedValueFixResult, SessionValueAudit } from '../types';
import { Confirm, PageHead, useToast } from '../ui';

const FIELDS: Record<string, string> = {
  avg_sync_rate: '평균 점수', max_sync_rate: '최고 점수', min_sync_rate: '최저 점수',
  total_exercise_time: '운동 시간(분)', total_calories: '칼로리',
};
const fieldLabel = (name: string) => FIELDS[name] ?? name.replace(/^set_(\d+)$/, '$1세트');
const keyOf = (d: DerivedValueDiff) => (d.sessionId ? `세션 ${d.sessionId}` : `회원 ${d.memberId} · ${d.logDate}`);
const MAX = 100; // 서버가 한 번에 받는 수

interface Found { kind: 'sessions' | 'daily-logs'; diffs: DerivedValueDiff[]; note: string }

/** 저장해 둔 합계값이 원본과 맞는지 보고, 확인한 것만 다시 계산한다 (#1410, docs/52-derived-values.md). */
export default function DerivedValues() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Found | null>(null);
  const [asking, setAsking] = useState(false);

  async function run(check: () => Promise<Found>) {
    setBusy(true);
    setFound(null);
    try {
      setFound(await check());
    } catch (e) {
      toast(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }

  async function fix(target: Found) {
    const batch = target.diffs.slice(0, MAX);
    const body = target.kind === 'sessions'
      ? { sessionIds: batch.map((d) => d.sessionId) }
      : { days: batch.map((d) => ({ memberId: d.memberId, logDate: d.logDate })) };
    try {
      const r = await api<DerivedValueFixResult>(`/admin/derived-values/${target.kind}/recalculate`, { method: 'POST', body });
      toast(`${r.changed}건을 바꿨어요. 그대로 ${r.unchanged}건, 실패 ${r.failed}건.`, r.failed > 0);
      await run(target.kind === 'sessions' ? checkSessions : checkDailyLogs);
    } catch (e) {
      toast(errorMessage(e), true);
    }
  }

  return (
    <>
      <PageHead title="합계값 대조" sub="저장해 둔 점수·세트·일지 합계를 원본에서 다시 구해 비교해요. 확인만 해서는 아무것도 바뀌지 않아요." />
      <div className="card">
        <div className="filters">
          <button className="btn btn-outline" disabled={busy} onClick={() => run(checkSessions)}>세션 확인</button>
          <button className="btn btn-outline" disabled={busy} onClick={() => run(checkDailyLogs)}>최근 30일 일지 확인</button>
          {busy && <span role="status">확인하는 중이에요…</span>}
        </div>
        {found && (
          <>
            <p style={{ margin: '0 16px 12px' }}>{found.note}</p>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>대상</th><th>값</th><th>지금 저장된 값</th><th>다시 계산한 값</th></tr></thead>
                <tbody>
                  {found.diffs.length === 0 && <tr><td colSpan={4} className="empty">어긋난 값이 없어요.</td></tr>}
                  {found.diffs.flatMap((d) => (d.fields ?? []).map((f) => (
                    <tr key={`${keyOf(d)} ${f.name}`}>
                      <td className="cell-main">{keyOf(d)}</td><td>{fieldLabel(f.name ?? '')}</td><td>{f.stored ?? '없음'}</td><td>{f.recomputed ?? '없음'}</td>
                    </tr>
                  )))}
                </tbody>
              </table>
            </div>
            {found.diffs.length > 0 && (
              <div className="filters">
                <button className="btn btn-primary" disabled={busy} onClick={() => setAsking(true)}>{Math.min(found.diffs.length, MAX)}건 다시 계산</button>
              </div>
            )}
          </>
        )}
      </div>
      {asking && found && (
        <Confirm title="다시 계산할까요?" danger confirmLabel="다시 계산" onClose={() => setAsking(false)} onConfirm={() => fix(found)}
          message={`위에 보이는 ${Math.min(found.diffs.length, MAX)}건을 «다시 계산한 값»으로 바꿉니다. 회원의 화면에 보이는 숫자가 바뀌고, 그 주의 총평은 지워졌다가 다시 만들어집니다. 되돌리는 버튼은 없고 바꾼 기록이 남습니다.`} />
      )}
    </>
  );
}

/** 서버가 100개씩 주므로 끝까지 이어서 읽는다. */
async function checkSessions(): Promise<Found> {
  const diffs: DerivedValueDiff[] = [];
  let scanned = 0;
  let uncheckable = 0;
  let since = '';
  let afterId: number | null | undefined = 0;
  while (afterId != null) {
    const page: SessionValueAudit = await api('/admin/derived-values/sessions', { query: { afterId } });
    diffs.push(...(page.diffs ?? []));
    scanned += page.scanned ?? 0;
    uncheckable += page.uncheckable ?? 0;
    since = page.rawSince ?? '';
    afterId = page.nextAfterId;
  }
  return { kind: 'sessions', diffs, note: `${since} 뒤의 완료 세션 ${scanned}개를 봤어요. 어긋난 세션 ${diffs.length}개, 원본이 없어 대조하지 못한 세션 ${uncheckable}개.` };
}

async function checkDailyLogs(): Promise<Found> {
  const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
  const r = await api<DailyLogAudit>('/admin/derived-values/daily-logs', { query: { from: day(29), to: day(0) } });
  const diffs = r.diffs ?? [];
  return { kind: 'daily-logs', diffs, note: `어긋난 일지 ${diffs.length}건${r.more ? '. 더 있어요. 먼저 이만큼 고친 뒤 다시 확인하세요' : ''}.` };
}
