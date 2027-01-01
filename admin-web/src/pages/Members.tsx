import { useState } from 'react';
import { api } from '../api';
import { SuspendModal, TargetActions } from '../components/MemberModeration';
import { day, dt, LEVEL, PERSONA, SESSION_STATUS, suspension, syncLabel } from '../format';
import type { MemberDetail, MemberListItem, Page, Persona, WorkoutLevel } from '../types';
import { Badge, Drawer, ErrorBox, Modal, PageHead, Pager, RowButton, SortTh, Spinner, Sync, useLoad, useToast } from '../ui';
import { errorMessage } from '../errors';

type Sort = 'CREATED_AT' | 'USERNAME';

export default function Members() {
  const [keyword, setKeyword] = useState('');
  const [q, setQ] = useState({
    keyword: '', persona: '' as Persona | '', workoutLevel: '' as WorkoutLevel | '', onboardingCompleted: '',
    joinedFrom: '', joinedTo: '', sort: 'CREATED_AT' as Sort, asc: false, page: 0,
  });
  const [openId, setOpenId] = useState<number | null>(null);
  const set = (patch: Partial<typeof q>) => setQ((p) => ({ ...p, page: 0, ...patch }));

  const { data, error, loading, reload } = useLoad(
    () => api<Page<MemberListItem>>('/admin/members', { query: { ...q, size: 20 } }),
    [JSON.stringify(q)],
  );

  const sortBy = (s: Sort) => set({ sort: s, asc: q.sort === s ? !q.asc : s === 'USERNAME' });
  const sortTh = (s: Sort) => ({ active: q.sort === s, asc: q.asc, onSort: () => sortBy(s) });

  return (
    <>
      <PageHead title="회원" sub="닉네임·이메일 검색과 페르소나·운동 수준·온보딩·가입일 필터를 조합할 수 있어요." />
      <div className="card">
        <form className="filters" onSubmit={(e) => { e.preventDefault(); set({ keyword: keyword.trim() }); }}>
          <label className="field"><span>검색</span>
            <input id="member-keyword" className="input search" value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="닉네임 또는 이메일" />
          </label>
          <label className="field"><span>페르소나</span>
            <select id="member-persona" className="select" value={q.persona} onChange={(e) => set({ persona: e.target.value as Persona | '' })}>
              <option value="">전체</option>
              {Object.entries(PERSONA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="field"><span>운동 수준</span>
            <select id="member-level" className="select" value={q.workoutLevel} onChange={(e) => set({ workoutLevel: e.target.value as WorkoutLevel | '' })}>
              <option value="">전체</option>
              {Object.entries(LEVEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="field"><span>온보딩</span>
            <select id="member-onboarding" className="select" value={q.onboardingCompleted} onChange={(e) => set({ onboardingCompleted: e.target.value })}>
              <option value="">전체</option><option value="true">완료</option><option value="false">미완료</option>
            </select>
          </label>
          <label className="field"><span>가입일 (부터)</span>
            <input id="member-from" className="input" type="date" value={q.joinedFrom} onChange={(e) => set({ joinedFrom: e.target.value })} />
          </label>
          <label className="field"><span>가입일 (까지)</span>
            <input id="member-to" className="input" type="date" value={q.joinedTo} onChange={(e) => set({ joinedTo: e.target.value })} />
          </label>
          <button className="btn btn-primary">검색</button>
        </form>
        {error ? <ErrorBox message={error} /> : loading && !data ? <Spinner /> : data && (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead><tr>
                  <SortTh label="회원" {...sortTh('USERNAME')} />
                  <th>페르소나</th><th>운동 수준</th><th>온보딩</th>
                  <SortTh label="가입일" {...sortTh('CREATED_AT')} />
                </tr></thead>
                <tbody>
                  {data.content.length === 0 && <tr><td colSpan={5} className="empty">조건에 맞는 회원이 없어요.</td></tr>}
                  {data.content.map((m) => (
                    <tr key={m.id} className="clickable" onClick={() => setOpenId(m.id)}>
                      <td><div className="cell-main"><RowButton>{m.username}</RowButton>{suspension(m.suspendedUntil) && <> <Badge tone="b-danger">정지 중</Badge></>}</div><div className="cell-sub">{m.email}</div></td>
                      <td>{PERSONA[m.selectedPersona]}</td>
                      <td>{m.workoutLevel ? LEVEL[m.workoutLevel] : <span className="cell-sub">—</span>}</td>
                      <td>{m.onboardingCompleted ? <Badge tone="b-ok">완료</Badge> : <Badge tone="b-neutral">미완료</Badge>}</td>
                      <td className="date">{day(m.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={data.page} totalPages={data.totalPages} total={data.totalElements} onPage={(p) => setQ((s) => ({ ...s, page: p }))} />
          </>
        )}
      </div>
      {openId != null && <MemberDrawer id={openId} onClose={() => setOpenId(null)} onChanged={reload} onDeleted={() => { setOpenId(null); reload(); }} />}
    </>
  );
}

function MemberDrawer({ id, onClose, onChanged, onDeleted }: { id: number; onClose: () => void; onChanged: () => void; onDeleted: () => void }) {
  const { data: m, error, reload } = useLoad(() => api<MemberDetail>(`/admin/members/${id}`), [id]);
  const [deleting, setDeleting] = useState(false);
  const [moderating, setModerating] = useState<'suspend' | 'unsuspend' | null>(null);
  const [actionsVersion, setActionsVersion] = useState(0);
  const suspended = suspension(m?.suspendedUntil);
  return (
    <Drawer title={m?.username ?? '회원'} sub={m?.email} onClose={onClose}>
      {error ? <div className="alert alert-danger">{error}</div> : !m ? <Spinner /> : (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {m.role === 'ADMIN' ? <Badge tone="b-ink" plain>관리자</Badge> : <Badge tone="b-neutral" plain>일반 회원</Badge>}
            {suspended && <Badge tone="b-danger">{suspended}</Badge>}
            <Badge tone="b-info" plain>{PERSONA[m.selectedPersona]}</Badge>
            {m.workoutLevel && <Badge tone="b-neutral" plain>{LEVEL[m.workoutLevel]}</Badge>}
          </div>
          <div className="mini-stats">
            <div className="card"><b>{m.sessionCount}</b><span>전체 세션</span></div>
            <div className="card"><b>{m.completedSessionCount}</b><span>완료</span></div>
            <div className="card"><b>{m.averageSyncRate == null ? '—' : `${m.averageSyncRate}%`}</b><span>평균 싱크로율{m.averageSyncRate == null ? '' : ` · ${syncLabel(m.averageSyncRate)}`}</span></div>
          </div>
          <div>
            <h4 className="section-title">프로필</h4>
            <dl className="dl">
              <dt>회원 번호</dt><dd className="mono">#{m.id}</dd>
              <dt>성별</dt><dd>{m.sex === 'MALE' ? '남성' : m.sex === 'FEMALE' ? '여성' : '선택 안 함'}</dd>
              <dt>키 · 몸무게</dt><dd>{m.height ? `${m.height}cm` : '—'} · {m.weight ? `${m.weight}kg` : '—'}</dd>
              <dt>온보딩</dt><dd>{m.onboardingCompleted ? '완료' : '미완료'}</dd>
              <dt>가입</dt><dd>{dt(m.createdAt)}</dd>
              <dt>마지막 운동</dt><dd>{dt(m.lastSessionAt)}</dd>
            </dl>
          </div>
          <div>
            <h4 className="section-title">참여 모임 {m.groups.length}</h4>
            {m.groups.length === 0 ? <div className="cell-sub">참여 중인 모임이 없어요.</div> : (
              <ul className="list-plain">
                {m.groups.map((g) => (
                  <li key={g.groupId}><span>{g.name}</span>{g.role === 'OWNER' ? <Badge tone="b-ink" plain>그룹장</Badge> : <Badge tone="b-neutral" plain>멤버</Badge>}</li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h4 className="section-title">최근 세션</h4>
            {m.recentSessions.length === 0 ? <div className="cell-sub">운동 기록이 없어요.</div> : (
              <table className="data">
                <tbody>
                  {m.recentSessions.map((s) => (
                    <tr key={s.id}>
                      <td><div className="cell-main">{s.exerciseName}</div><div className="cell-sub num">{dt(s.startTime)}</div></td>
                      <td><Badge tone={SESSION_STATUS[s.status].tone}>{SESSION_STATUS[s.status].label}</Badge></td>
                      <td className="num">{s.totalReps ?? '—'}회</td>
                      <td><Sync value={s.avgSyncRate} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {/* 정지·해제 — 관리자 계정은 서버가 거절한다(U011) */}
          {m.role !== 'ADMIN' && (
            <div>
              <h4 className="section-title">신고와 정지</h4>
              <div className="cell-sub">받은 신고 {m.receivedReportCount}건 · 검토 대기 {m.openReportCount}건 (회원·글·응원 신고를 합친 수)</div>
              <div style={{ display: 'flex', gap: 8, margin: '8px 0' }}>
                <button className="btn btn-outline" onClick={() => setModerating('suspend')}>{suspended ? '기간 바꾸기' : '정지'}</button>
                {suspended && <button className="btn btn-primary" onClick={() => setModerating('unsuspend')}>정지 해제</button>}
              </div>
              <TargetActions type="MEMBER" id={m.id} version={actionsVersion} />
            </div>
          )}
          {moderating && (
            <SuspendModal kind={moderating} member={m} onClose={() => setModerating(null)}
              onDone={() => { reload(); onChanged(); setActionsVersion((v) => v + 1); }} />
          )}
          {/* 계정 삭제 요청 처리 — 앱을 못 쓰는 사용자가 메일로 요청했을 때(계정 삭제 페이지 «방법 3»). 관리자 계정은 서버가 거절한다. */}
          {m.role !== 'ADMIN' && (
            <div>
              <h4 className="section-title">계정 삭제</h4>
              <div className="cell-sub">메일로 받은 삭제 요청을 처리할 때만 써요. 앱의 회원 탈퇴와 같이 모든 데이터를 지우고 되돌릴 수 없어요.</div>
              <button className="btn btn-danger" style={{ marginTop: 8 }} onClick={() => setDeleting(true)}>회원 삭제</button>
            </div>
          )}
          {deleting && <DeleteMemberModal id={m.id} email={m.email} onClose={() => setDeleting(false)} onDeleted={onDeleted} />}
        </>
      )}
    </Drawer>
  );
}

/** 회원 삭제 확인 — 이메일을 다시 적어야 버튼이 켜진다. 서버도 같은 값을 대조한다(U008). */
function DeleteMemberModal({ id, email, onClose, onDeleted }: { id: number; email: string; onClose: () => void; onDeleted: () => void }) {
  const toast = useToast();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const matches = typed.trim().toLowerCase() === email.toLowerCase();
  return (
    <Modal title="회원 삭제" onClose={onClose} footer={
      <>
        <button className="btn btn-outline" onClick={onClose}>취소</button>
        <button className="btn btn-danger" disabled={!matches || busy} onClick={async () => {
          setBusy(true);
          try {
            await api(`/admin/members/${id}`, { method: 'DELETE', body: { confirmEmail: typed.trim() } });
            toast('회원을 삭제했어요.');
            onClose();
            onDeleted();
          } catch (e) {
            toast(errorMessage(e), true);
          } finally {
            setBusy(false);
          }
        }}>삭제</button>
      </>
    }>
      <p>계정 · 신체 정보 · 운동 기록 · 리포트 · 모임 글과 사진이 모두 지워지고 되돌릴 수 없어요.</p>
      <p className="cell-sub">요청 메일이 <b>이 회원의 가입 이메일에서</b> 왔는지 먼저 확인하세요.</p>
      <label htmlFor="delete-confirm-email" className="cell-sub">확인을 위해 회원 이메일을 입력하세요: <span className="mono">{email}</span></label>
      <input id="delete-confirm-email" className="input" style={{ width: '100%', marginTop: 6 }} value={typed}
        onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
    </Modal>
  );
}
