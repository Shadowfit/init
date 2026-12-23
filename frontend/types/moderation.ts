import type { components } from './api.gen';

type S = components['schemas'];

/* ── 신고 (ReportRequestDto) ── */
export type ReportRequest = S['ReportRequestDto'];
export type ReportReason = ReportRequest['reason'];
export type ReportTargetType = ReportRequest['targetType'];

/* ── 차단 (BlockedMemberDto) ── */
export type BlockedMember = S['BlockedMemberDto'];
