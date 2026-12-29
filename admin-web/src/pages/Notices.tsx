import { useState } from 'react';
import { api } from '../api';
import { dt } from '../format';
import type { Notice, Page } from '../types';
import { Badge, Confirm, ErrorBox, Modal, PageHead, Pager, Spinner, useLoad, useToast } from '../ui';
import { errorMessage } from '../errors';

/** 공지사항 — 문서 43. 게시한 글만 앱 «마이페이지 › 공지사항» 에 보인다. 푸시는 가지 않는다. */

const TITLE_MAX = 100; // 서버 NoticeSaveRequestDto @Size
const CONTENT_MAX = 2000;

export default function Notices() {
  const toast = useToast();
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Notice | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Notice | null>(null);
  const { data, error, loading, reload } = useLoad(
    () => api<Page<Notice>>('/admin/notices', { query: { page, size: 20 } }),
    [page],
  );

  return (
    <>
      <PageHead title="공지사항" sub="게시한 글만 앱의 마이페이지 › 공지사항에 보여요. 고정한 글이 맨 위에 와요."
        actions={<button className="btn btn-primary" onClick={() => setEditing('new')}>새 공지</button>} />
      <div className="card">
        {error ? <ErrorBox message={error} /> : loading && !data ? <Spinner /> : data && (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>제목</th><th>상태</th><th>게시</th><th>마지막 수정</th><th aria-label="작업" /></tr></thead>
                <tbody>
                  {data.content.length === 0 && <tr><td colSpan={5} className="empty">공지가 없어요.</td></tr>}
                  {data.content.map((n) => (
                    <tr key={n.id}>
                      <td style={{ minWidth: 220, maxWidth: 480, wordBreak: 'break-word' }}><div className="cell-main">{n.title}</div></td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {n.publishedAt ? <Badge tone="b-ok">게시 중</Badge> : <Badge tone="b-neutral">안 보임</Badge>}
                        {n.pinned && <> <Badge tone="b-warn" plain>고정</Badge></>}
                      </td>
                      <td className="date">{n.publishedAt ? dt(n.publishedAt) : '—'}</td>
                      <td className="date"><div>{dt(n.updatedAt)}</div><div className="cell-sub">{n.updatedBy}</div></td>
                      <td>
                        <div className="page-actions">
                          <button className="btn btn-outline btn-sm" onClick={() => setEditing(n)}>고치기</button>
                          <button className="btn btn-danger btn-sm" onClick={() => setDeleting(n)}>지우기</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={data.page} totalPages={data.totalPages} total={data.totalElements} onPage={setPage} />
          </>
        )}
      </div>
      {editing && (
        <NoticeModal notice={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onDone={(msg) => { toast(msg); setEditing(null); reload(); }} />
      )}
      {deleting && (
        <Confirm title="공지 지우기" danger confirmLabel="지우기" onClose={() => setDeleting(null)}
          message={`«${deleting.title}» 을 완전히 지워요. 되돌릴 수 없어요. 잠시 안 보이게 하려면 «고치기» 에서 게시를 끄세요.`}
          onConfirm={async () => {
            try {
              await api(`/admin/notices/${deleting.id}`, { method: 'DELETE' });
              toast('공지를 지웠어요.');
            } catch (e) {
              toast(errorMessage(e), true);
            }
            reload();
          }} />
      )}
    </>
  );
}

function NoticeModal({ notice, onClose, onDone }: { notice: Notice | null; onClose: () => void; onDone: (msg: string) => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(notice?.title ?? '');
  const [content, setContent] = useState(notice?.content ?? '');
  const [pinned, setPinned] = useState(notice?.pinned ?? false);
  const [published, setPublished] = useState(notice ? notice.publishedAt != null : true);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      await api(notice ? `/admin/notices/${notice.id}` : '/admin/notices', {
        method: notice ? 'PUT' : 'POST', body: { title: title.trim(), content: content.trim(), pinned, published },
      });
      onDone(published ? '게시했어요.' : '저장했어요. 회원에게는 안 보여요.');
    } catch (e) {
      toast(errorMessage(e), true); // 쓴 글은 창에 그대로 둔다
      setBusy(false);
    }
  }

  return (
    <Modal title={notice ? '공지 고치기' : '새 공지'} onClose={onClose} footer={
      <>
        <button className="btn btn-outline" onClick={onClose}>취소</button>
        <button className="btn btn-primary" disabled={busy || !title.trim() || !content.trim()} onClick={submit}>
          {published ? '게시' : '저장'}
        </button>
      </>
    }>
      <label className="field"><span>제목</span>
        <input id="notice-title" className="input" maxLength={TITLE_MAX} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="field" style={{ marginTop: 12 }}><span>내용 (줄바꿈은 그대로 보이고, 링크는 눌리지 않아요)</span>
        <textarea id="notice-content" className="textarea" rows={10} maxLength={CONTENT_MAX} value={content} onChange={(e) => setContent(e.target.value)} />
      </label>
      <div className="cell-sub" style={{ textAlign: 'right' }}>{content.length}/{CONTENT_MAX}</div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
        <input id="notice-published" type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} />
        게시 (끄면 회원에게 안 보여요{notice?.publishedAt ? '. 다시 켜면 «새 공지» 로 떠요' : ''})
      </label>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
        <input id="notice-pinned" type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />맨 위에 고정
      </label>
    </Modal>
  );
}
