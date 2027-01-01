// 서버 응답 캐시 (react-query).
//
// 화면들이 `useFocusEffect` 로 «포커스될 때마다» 같은 GET 을 다시 보냈다(탭을 오가거나 뒤로 가기만 해도).
// 그중 «거의 안 바뀌는 것» 만 여기서 신선도(staleTime) 를 두고 재사용한다.
//
// 새로 짜거나 손보는 화면은 `useQuery(옵션, queryClient)` 를 쓴다(첫 사례: components/activity, 2026-12-23). 포커스마다
// 새로 받는 화면이면 로딩·실패·재시도까지 묶은 `useFocusQuery`(lib/useFocusQuery.ts)를 쓴다.
// 🔑 아직 안 옮긴 화면은 훅이 아니라 **`queryClient.fetchQuery`** 로 부른다. 그 화면은 `useFocusEffect` +
//    `useState` 로 짜여 있어(로딩·실패·재시도 상태가 화면마다 다르다), 훅으로 갈아엎으면 화면 동작이
//    같이 바뀐다. `fetchQuery` 는 «신선하면 캐시, 아니면 요청» 만 해 주므로 호출부 한 줄만 바뀐다.
//
// ⚠️ 이 클라이언트는 **세션이 바뀔 때 반드시 비워야 한다** — `services/sessionVersion.ts` 의
//    `bumpSessionVersion()` 이 `queryClient.clear()` 를 부른다(로그인·로그아웃·강제 로그아웃).
//    안 비우면 로그아웃 뒤 다른 계정으로 들어와 «앞 사람의 모임·프로필» 이 캐시에서 보인다.

import { QueryCache, QueryClient } from '@tanstack/react-query';
import { devWarn } from '../utils/devLog';

export const queryClient = new QueryClient({
  // 조회 실패는 여기서 한 번에 남긴다(개발 빌드에서만) — 화면마다 적지 않는다.
  queryCache: new QueryCache({
    onError: (error, query) =>
      devWarn('[query]', query.queryKey[0], 'status=', (error as { response?: { status?: number } })?.response?.status),
  }),
  defaultOptions: {
    queries: {
      // 기존 화면은 재시도를 안 했다(실패하면 «실패» 를 바로 보여 준다). 같은 동작을 지킨다.
      retry: false,
      // `fetchQuery` 는 관찰자가 없어서 기본 gcTime(5분)이면 아래 30분 신선도가 무의미해진다.
      gcTime: 60 * 60 * 1000,
    },
  },
});

// 신선도. «이 시간 안에 다시 부르면 서버에 안 간다».
export const STALE = {
  /** 과거 월 캘린더·지난 날짜 기록 — 한번 생기면 사실상 안 바뀐다(자정을 넘겨 도착하는 리포트 정도). */
  immutable: 30 * 60 * 1000,
  /** 오늘·이번 주·이번 달 기록 — 이 앱에서 바꾸면 invalidateRecords() 가 바로 낡게 한다. 탭을 오갈 때만 아낀다. */
  records: 30 * 1000,
  /** 프로필·TTS 설정·차단 목록 — 이 앱 안에서 고칠 때만 바뀐다(고치는 곳에서 무효화한다). */
  profile: 5 * 60 * 1000,
  /** 모임 상세 — 다른 멤버가 들어오고 나가면 바뀐다. 짧게. */
  group: 60 * 1000,
} as const;

// 키 한 곳에 모아 둔다 — 호출부와 무효화 지점이 같은 키를 써야 한다.
export const queryKeys = {
  exerciseCatalog: ['exercises', 'catalog'] as const,
  feedbackTemplates: (exerciseId: number) => ['exercises', 'feedback-templates', exerciseId] as const,
  calendar: (year: number, month: number) => ['report', 'calendar', year, month] as const,
  daily: (date: string) => ['report', 'daily', date] as const,
  /** 이번 주 활동(활동 탭) */
  weeklyActivity: ['report', 'weekly-activity'] as const,
  /** 끝난 주 리포트. weekStart 는 그 주 월요일(YYYY-MM-DD) */
  weeklyReport: (weekStart: string) => ['report', 'weekly', weekStart] as const,
  /** 최근 4주 싱크로율 추세 */
  intensityTrend: ['report', 'intensity-trend'] as const,
  /** 운동 기록에서 파생된 조회 전체(캘린더·일별) 무효화용 접두 — 기록이 바뀌면 이 아래를 전부 낡은 것으로 본다 */
  reportAll: ['report'] as const,
  groupDetail: (groupId: number) => ['group', groupId, 'detail'] as const,
  /** 모임 안 멤버 운동 현황 */
  groupStatuses: (groupId: number) => ['group', groupId, 'statuses'] as const,
  /** 모임 피드에서 지금까지 불러온 글(첫 페이지 + «더 보기») */
  groupFeed: (groupId: number) => ['group', groupId, 'feed'] as const,
  /** 모임 출석 달력 한 달치 */
  groupAttendance: (groupId: number, year: number, month: number) => ['group', groupId, 'attendance', year, month] as const,
  /** 모임 전체(상세·현황·피드·출석 포함) 무효화용 접두 */
  groupAll: ['group'] as const,
  /** 내가 속한 모임 목록 — `group` 접두를 쓰지 않는다: 모임 상세를 무효화할 때 떠 있는 목록까지 받지 않게 */
  myGroups: ['groups', 'mine'] as const,
  myInvitations: ['groups', 'invitations'] as const,
  friendStatuses: ['friends', 'statuses'] as const,
  /** 오늘 내가 재촉한 사람 — 홈과 모임 상세가 같이 쓴다 */
  nudgedToday: ['friends', 'nudged-today'] as const,
  onboarding: (email: string) => ['member', 'onboarding', email] as const,
  /** 온보딩 전체 무효화용 접두 */
  onboardingAll: ['member', 'onboarding'] as const,
  notices: ['notices'] as const,
  /** 내 알림함(페이지 목록). 차단·해제하면 보이는 알림이 달라지므로 그때 지운다 */
  notifications: ['notifications'] as const,
  /** 내가 차단한 사용자 */
  blocked: ['blocked'] as const,
  /** 내 문의와 답변 */
  inquiries: ['inquiries'] as const,
  /** 안 읽은 문의 답변 수(마이페이지 표시) */
  unreadAnswers: ['inquiries', 'unread-count'] as const,
  /** «내 기록에 묻기» 가 켜져 있나 */
  recordQuestion: ['record-question', 'enabled'] as const,
  /** 운동 약속(최근 7일 목표) */
  goals: ['goals'] as const,
  nextSession: ['recommendation', 'next-session'] as const,
  // `report` 접두를 쓰지 않는다 — 기록 삭제가 reportAll 을 무효화하는데, 그때 열려 있는 «방금 지운 리포트» 를 다시 받게 된다.
  sessionReport: (sessionId: number) => ['session-report', sessionId] as const,
  sessionFeedback: (sessionId: number) => ['session-feedback', sessionId] as const,
  verdictReports: (sessionId: number) => ['verdict-reports', sessionId] as const,
  tts: (email: string) => ['preferences', 'tts', email] as const,
};
