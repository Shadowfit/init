import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Icon } from './ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Members from './pages/Members';
import Sessions from './pages/Sessions';
import OutboxFailed from './pages/OutboxFailed';
import Inquiries from './pages/Inquiries';
import Notices from './pages/Notices';
import Changes from './pages/Changes';
import DerivedValues from './pages/DerivedValues';
import Exercises from './pages/Exercises';
import Categories from './pages/Categories';
import Groups from './pages/Groups';
import FeedPosts from './pages/FeedPosts';
import Reports from './pages/Reports';
import VerdictReports from './pages/VerdictReports';

export default function App() {
  const { user, ready } = useAuth();
  if (!ready) return null;
  // 관리자 계정만 들어온다 — 일반 계정은 로그인 단계(auth.tsx)에서 거르고, 관리자 API 는 서버가 403 으로도 막는다
  if (!user || user.role !== 'ADMIN') {
    return (
      <Routes>
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }
  return <Shell />;
}

const NAV = [
  { section: '운영', items: [
    { to: '/', label: '대시보드', icon: Icon.dashboard, end: true },
    { to: '/members', label: '회원', icon: Icon.users },
    { to: '/sessions', label: '운동 세션', icon: Icon.activity },
    { to: '/verdict-reports', label: '판정 신고', icon: Icon.flag },
    { to: '/inquiries', label: '문의', icon: Icon.message },
    { to: '/notices', label: '공지사항', icon: Icon.megaphone },
    { to: '/changes', label: '변경 이력', icon: Icon.activity },
    { to: '/derived-values', label: '합계값 대조', icon: Icon.activity },
    { to: '/outbox', label: '전송 실패', icon: Icon.activity },
  ] },
  { section: '콘텐츠', items: [
    { to: '/exercises', label: '운동 종목', icon: Icon.dumbbell },
    { to: '/categories', label: '카테고리', icon: Icon.tag },
  ] },
  { section: '커뮤니티', items: [
    { to: '/reports', label: '신고 검수', icon: Icon.flag },
    { to: '/groups', label: '모임', icon: Icon.group },
    { to: '/feed-posts', label: '피드 사진 검수', icon: Icon.image },
  ] },
];

function Shell() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="관리자 메뉴">
        <div className="brand">
          <div className="brand-mark">{Icon.mark()}</div>
          <div>
            <div className="brand-name">Shadowpose</div>
            <div className="brand-sub">Admin Console</div>
          </div>
        </div>
        {NAV.map((g) => (
          <div key={g.section}>
            <div className="nav-label">{g.section}</div>
            {g.items.map((it) => (
              <NavLink key={it.to} to={it.to} end={'end' in it ? it.end : false}
                className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
                {it.icon()}
                {it.label}
              </NavLink>
            ))}
          </div>
        ))}
        <div className="sidebar-foot">
          <div className="who">
            <b>{user?.username ?? '관리자'}</b>
            <span>{user?.email}</span>
          </div>
          <button className="ghost-dark" onClick={logout}>로그아웃</button>
        </div>
      </nav>
      <main className="main">
        {/* 한 화면이 깨져도 메뉴는 남긴다. key 가 주소라 다른 메뉴로 옮기면 오류도 풀린다 */}
        <ErrorBoundary key={pathname}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/members" element={<Members />} />
            <Route path="/sessions" element={<Sessions />} />
            <Route path="/outbox" element={<OutboxFailed />} />
            <Route path="/verdict-reports" element={<VerdictReports />} />
            <Route path="/inquiries" element={<Inquiries />} />
            <Route path="/notices" element={<Notices />} />
            <Route path="/derived-values" element={<DerivedValues />} />
            <Route path="/changes" element={<Changes />} />
            <Route path="/exercises" element={<Exercises />} />
            <Route path="/categories" element={<Categories />} />
            <Route path="/groups" element={<Groups />} />
            <Route path="/feed-posts" element={<FeedPosts />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ErrorBoundary>
      </main>
    </div>
  );
}
