// 백엔드 응답·요청 모양은 api.gen.ts(← api/openapi.json, 백엔드 OpenApiContractTest 가 지킨다)를 그대로 쓴다.
// 손으로 따라 쓰면 DTO 가 바뀌어도 아무 검사도 실패하지 않는다. 여기 남은 interface 는 서버 계약이 아닌 것(화면 상태·JSON 문자열 안쪽 등)이다.
import type { components } from './api.gen';

type S = components['schemas'];

// 백엔드 dto/admin/* 와 1:1. 날짜는 문자열로 온다(spring.jackson write-dates-as-timestamps: false) — 화면은 format.ts 의 dt·day 로 바꾼다.

/** 실패한 아웃박스 이벤트 — GET /admin/outbox/failed (문서 38 D2). */
export type OutboxFailedItem = S['AdminOutboxFailedDto'];

/** 신고된 대상(신고를 대상 단위로 묶음) — GET /admin/reports (문서 40 R2). */
export type ReportTarget = S['AdminReportTargetDto'];
/** 공지사항 — GET /admin/notices (문서 43). */
export type Notice = S['AdminNoticeDto'];
/** 1:1 문의 — GET /admin/inquiries (문서 42). */
export type Inquiry = S['AdminInquiryDto'];
export type InquiryCause = NonNullable<Inquiry['cause']>;
/** 한 달 문의의 원인별 수 — GET /admin/inquiries/causes (#1472). */
export type InquiryCauseStats = S['InquiryCauseStatsDto'];
/** 판정 설정을 바꾼 기록 — GET /admin/changes (#1474). */
export type AdminChange = S['AdminChangeDto'];
/** 저장된 합계값 대조와 재계산 — /admin/derived-values (#1410). */
export type DerivedValueDiff = S['DerivedValueDiffDto'];
export type SessionValueAudit = S['SessionValueAuditDto'];
export type DailyLogAudit = S['DailyLogAuditDto'];
export type DerivedValueFixResult = S['DerivedValueFixResultDto'];
/** 판정 오류 신고 — GET /admin/verdict-reports (docs/decisions/verdict-report.md). */
export type VerdictReport = S['AdminVerdictReportDto'];
export type VerdictLabelExport = S['VerdictLabelExportDto'];
/** 검수 조치 기록 — GET /admin/moderation-actions (문서 40 R4). */
export type ModerationAction = S['ModerationActionDto'];

export interface Page<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export type Role = 'USER' | 'ADMIN' | 'TRAINER';
export type Persona = 'BEGINNER' | 'ADVANCED' | 'DIET' | 'REHAB';
export type WorkoutLevel = 'STARTER' | 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'EXPERT';
export type SessionStatus = 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'FAILED';

export type StatsOverview = S['AdminStatsOverviewDto'];

export type DailyStat = S['AdminDailyStatDto'];

export type ActivationWeek = S['AdminActivationWeekDto'];
export type ExerciseFunnel = S['AdminExerciseFunnelDto'];
export type SessionDelivery = S['AdminSessionDeliveryDto'];
/** 새벽 정기 작업 기록 — GET /admin/daily-jobs (#1453). */
export type DailyJob = S['AdminDailyJobDto'];
export type DailyJobStatus = DailyJob['days'][number]['status'];
export type CommunityStats = S['AdminCommunityStatsDto'];

/** 정지 기간 — POST /admin/members/{id}/suspend (문서 40 R4). */
export type SuspendPeriod = S['AdminMemberSuspendRequestDto']['period'];

export type MemberListItem = S['AdminMemberListItemDto'];

export type MemberDetail = S['AdminMemberDetailDto'];

export type SessionListItem = S['AdminSessionListItemDto'];
/** 운동 한 건의 시간표 — GET /admin/sessions/{id}/timeline (#1508). */
export type SessionTimeline = S['AdminSessionTimelineDto'];

export type Category = S['CategoryResponseDto'];

export type ExerciseListItem = S['AdminExerciseListItemDto'];

export type ExerciseDetail = S['AdminExerciseDetailDto'];

/**
 * 기준 동작의 깊이 판정 — 최저 무릎각(minKneeDeg) 기준. 기준이 너무 깊으면(STRICT, < 60°) 대부분 감점되고,
 * 너무 얕으면(LENIENT, > 95°) 얕은 스쿼트도 만점이 된다. 백엔드 AdminReferenceSummaryDto 와 같은 경계.
 */
export type DepthVerdict = 'STRICT' | 'OK' | 'LENIENT';
/** 마지막 기준 등록 시도의 상태. EXTRACTING 은 업로드 영상을 AI 가 읽는 중(10분 넘으면 서버가 FAILED 로 보고) */
export type ExtractionStatus = 'NONE' | 'EXTRACTING' | 'READY' | 'FAILED';

/** 종목의 기준 좌표 요약 (GET /admin/exercises/{id}/reference) */
export type ReferenceSummary = S['AdminReferenceSummaryDto'];

export type GroupListItem = S['AdminGroupListItemDto'];

export type GroupDetail = S['AdminGroupDetailDto'];

export type FeedPost = S['AdminFeedPostDto'];
