import api from './api';
import type { BlockedMember, ReportRequest } from '@/types/moderation';

// 백엔드 ContentReportController(/reports) · MemberBlockController(/blocks) — 설계는 docs/tasks/40-report-and-block-design.md
export const moderationService = {
  // 신고 — 멱등 204. 신고한 글·응원은 나에게 바로 안 보인다. 내 글 400 RP001, 볼 수 없는 대상 404 RP004
  report: (data: ReportRequest) => api.post<void>('/reports', data),

  // 차단 — 멱등 204. 양방향으로 글·응원·알림이 안 보이고, 모임 멤버십은 유지된다
  block: (memberId: number) => api.post<void>(`/blocks/${memberId}`),
  // 해제 — 멱등 204. 내가 막은 것만 풀린다
  unblock: (memberId: number) => api.delete<void>(`/blocks/${memberId}`),
  // 내가 차단한 사람만(나를 차단한 사람은 오지 않는다), 최근 것부터
  listBlocked: () => api.get<BlockedMember[]>('/blocks'),
};
