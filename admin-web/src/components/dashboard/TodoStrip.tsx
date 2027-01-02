// 아직 처리하지 않은 일 — 대시보드 맨 위에 남겨 두고, 누르면 바로 그 화면으로 간다.
import { Link } from 'react-router-dom';
import { api } from '../../api';
import type { Page } from '../../types';
import { useLoad } from '../../ui';

const QUEUES: { to: string; path: string; label: string; query?: Record<string, string>; error?: boolean }[] = [
  { to: '/reports', path: '/admin/reports', label: '검토할 신고', query: { status: 'OPEN' } },
  { to: '/verdict-reports', path: '/admin/verdict-reports', label: '확인할 판정 신고', query: { status: 'OPEN' } },
  { to: '/inquiries', path: '/admin/inquiries', label: '답할 문의', query: { status: 'OPEN' } },
  { to: '/outbox', path: '/admin/outbox/failed', label: '전송 실패', error: true },
];

/** 따로 받아 온다 — 이 요청이 실패해도 대시보드의 나머지는 보인다. */
export default function TodoStrip() {
  const { data, error } = useLoad(
    () => Promise.all(QUEUES.map(async (q) => ({
      ...q,
      count: (await api<Page<unknown>>(q.path, { query: { ...q.query, size: 1 } })).totalElements,
    }))),
    [],
  );
  if (error) return <p className="todo">처리할 일을 불러오지 못했습니다. {error}</p>;
  if (!data) return null;
  const left = data.filter((q) => q.count > 0);
  return (
    <nav className="todo" aria-label="처리할 일">
      <b>{left.length ? '남은 일' : '남은 일이 없습니다'}</b>
      {left.map((q) => (
        <Link key={q.to} to={q.to} className={q.error ? 'todo-item is-error' : 'todo-item'}>
          {q.label} <strong>{q.count.toLocaleString()}건</strong> →
        </Link>
      ))}
    </nav>
  );
}
