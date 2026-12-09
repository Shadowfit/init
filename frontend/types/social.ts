// 백엔드 응답·요청 모양은 api.gen.ts(← api/openapi.json, 백엔드 OpenApiContractTest 가 지킨다)를 그대로 쓴다.
// 손으로 따라 쓰면 DTO 가 바뀌어도 아무 검사도 실패하지 않는다. 여기 남은 interface 는 서버 계약이 아닌 것(화면 상태·JSON 문자열 안쪽 등)이다.
import type { components } from './api.gen';

type S = components['schemas'];

// 백엔드 dto/group/*, dto/notification/* 와 1:1 매칭되는 프론트 타입.
// 계약 원본: docs/07-api-design.md «모임·소셜 API», docs/tasks/35-frontend-api-handoff.md

/* ── 친구/구성원 현황 (MemberAttendanceStatusDto) ── */
export type MemberAttendanceStatus = S['MemberAttendanceStatusDto'];

/* ── 알림 (NotificationDto) ── */
export type NotificationType = Notification['type'];

export type Notification = S['NotificationDto'];

// dto/common/PageResponse
export interface PageResponse<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

/* ── 모임 (GroupResponseDto, GroupDetailResponseDto, GroupMemberResponseDto) ── */
export type GroupRole = GroupMember['role'];
export type GroupMemberStatus = GroupMember['status'];

export type Group = S['GroupResponseDto'];

export type GroupMember = S['GroupMemberResponseDto'];

export type GroupDetail = S['GroupDetailResponseDto'];

export type CreateGroupRequest = S['CreateGroupRequestDto'];

export type InviteCodeResponse = S['InviteCodeResponseDto'];

/* ── 초대 (InvitationResponseDto) ── */
export type InvitationStatus = Invitation['status'];

export type Invitation = S['InvitationResponseDto'];

/* ── 출석 캘린더 (GroupAttendanceCalendarDto) ── */
export type AttendanceDay = S['Day'];

export type GroupAttendanceCalendar = S['GroupAttendanceCalendarDto'];

/* ── 피드 (GroupFeedResponseDto, ReactionSummaryDto) ── */
export type ReactionKind = ReactionSummary['myReactions'][number];

export type ReactionSummary = S['ReactionSummaryDto'];

/** 피드 글 아래 응원 한 줄 — 한 글에 회원당 하나 */
export type EventCheer = S['EventCheerDto'];

export type GroupFeedItem = GroupFeedResponse['items'][number];

export type GroupFeedResponse = S['GroupFeedResponseDto'];

// 서버가 만드는 두 타입의 payload 모양
export interface SessionCompletedPayload {
  sessionId: number;
  memberId: number;
  username: string;
  exerciseName: string;
}

export interface MemberJoinedPayload {
  memberId: number;
  username: string;
}

// 회원이 직접 올린 공유 글. 공개 항목은 종목 · 유효 횟수 · 운동 시간 (싱크로율은 비공개)
export interface SessionSharedPayload {
  sessionId: number;
  memberId: number;
  username: string;
  exerciseName: string;
  totalReps: number;
  workoutMinutes: number;
  caption: string | null;
  photoUrl: string | null;         // "/feed-photos/{uuid}.jpg" — API 주소를 앞에 붙여 쓴다
}

export type FeedPayload =
  | { type: 'SESSION_SHARED'; data: SessionSharedPayload }
  | { type: 'SESSION_COMPLETED'; data: SessionCompletedPayload }
  | { type: 'MEMBER_JOINED'; data: MemberJoinedPayload }
  | { type: 'UNKNOWN' };

// 모르는 type·깨진 JSON 은 UNKNOWN 으로 접는다 — 소켓으로 보낸 임의 type 도 같은 표에 쌓이기 때문(핸드오프 문서).
export function parseFeedPayload(item: GroupFeedItem): FeedPayload {
  try {
    const data = JSON.parse(item.payload);
    if (item.type === 'SESSION_SHARED') return { type: 'SESSION_SHARED', data };
    if (item.type === 'SESSION_COMPLETED') return { type: 'SESSION_COMPLETED', data };
    if (item.type === 'MEMBER_JOINED') return { type: 'MEMBER_JOINED', data };
  } catch {
    // payload 가 JSON 이 아니면 아래 UNKNOWN
  }
  return { type: 'UNKNOWN' };
}
