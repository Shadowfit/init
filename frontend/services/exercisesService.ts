import api from './api';
import { frameCounts } from '@/lib/devicePose/frameCounts';
import type { FeedbackTemplate, SessionFeedbackEvent, SessionFeedbackSummary } from '@/types/feedback';
import type { SquatDepthMode } from '@/types/report';
import type { components } from '@/types/api.gen';

interface StartSessionRequest {
  exerciseId: number;
  // 스쿼트 깊이 모드(FULL/HALF, 2026-09-21). 스쿼트가 아니거나 생략하면 백엔드가 FULL로 취급.
  depthMode?: SquatDepthMode;
  // 입력 방식(2026-12-17). 앱은 늘 DEVICE 를 보낸다. SERVER(사진 방식)는 2026-12-20 에 없어졌고, AI 는 이 값을 로그에만 남긴다.
  inputSource?: 'DEVICE' | 'SERVER';
  // 목표 세트 수. 생략하면 정하지 않음. 세트당 횟수는 보내지 않는다 — 서버가 추천 공식으로 채워 응답에 싣는다.
  targetSets?: number;
}

// 백엔드 ExercisesResponseDto (POST /exercises/sessions, 202)
interface StartSessionResponse {
  sessionId: number;
  exerciseId: number;
  startTime: string;
  status: string;
  // 세션 소유권 비밀값 (이슈 #187). 이 응답으로만 내려오고, 이후 POST /pose 마다 동봉해야
  // AI 가 «이 세션을 만든 클라» 로 인정한다. session_id 는 순차 정수라 추측되지만 이 값은
  // 안 된다 — 안 보내면 프레임이 조용히 버려진다.
  //
  // 🔴 화면·로그·저장소 어디에도 남기지 말 것. 세션이 끝나면 같이 버린다.
  sessionNonce: string;
  // AI 워커 인덱스(0~N-1, 2026-08-26). POST /pose 마다 X-AI-Worker 헤더로 동봉할 것 —
  // 안 보내면 프레임이 세션 시작 때와 다른 AI 프로세스로 갈 수 있어 NO_LEASE로 거절된다.
  aiWorkerIndex: number | null;
  // 이 종목의 싱크로율 판정 기준(정석·위험, 2026-10-21 «하나로 통일»). 구버전 서버는 안 보낸다 → 80/60.
  syncGoodThreshold?: number | null;
  syncWarnThreshold?: number | null;
  // 세트당 목표 횟수(서버가 확정)와 목표 세트 수(null = 정하지 않음). 구버전 서버는 없음.
  targetRepsPerSet?: number | null;
  targetSets?: number | null;
}

// 백엔드 ActiveSessionResponseDto (GET /sessions/active, 200 또는 204)
export interface ActiveSessionResponse {
  sessionId: number;
  exerciseId: number;
  exerciseName: string;
  startTime: string;
  status: string;
  // null이면 운동 중(이어하기 가능), 값이 있으면 사용자가 이미 종료를 눌러 결과 처리 대기 중
  // — 이 경우 이어하기를 권하면 안 된다.
  endTime: string | null;
  sessionNonce: string | null;
  aiWorkerIndex: number | null;
  // 이어하기 화면이 세트 진행을 되살릴 값. 세트 도입 전 세션은 null.
  targetRepsPerSet?: number | null;
  targetSets?: number | null;
}

// 백엔드 ReattachSessionResponseDto (POST /sessions/{id}/reattach, 200)
export interface ReattachSessionResponse {
  sessionId: number;
  // 이어서 셀 기준 rep 수 — UI 카운터를 이 값으로 맞춰야 한다(0부터 그리면 서버 집계와 어긋남).
  restoredRepCount: number;
  // true = AI 상태가 이미 살아있어 복원이 불필요했다(손실 없음).
  alreadyActive: boolean;
  // true = 분석기 내부 상태(rep 진행 단계·각도 스무딩 이력)가 리셋됐다. 진행 중이던 rep은
  // 어느 쪽이든 버려진다 — 그대로 노출해도 되는 문구가 message 에 온다.
  analyzerStateReset: boolean;
  message: string;
  sessionNonce: string | null;
  aiWorkerIndex: number | null;
  // 세션 시작 응답과 같은 판정 기준 — 이어하기에서도 같은 색·진동 기준을 쓴다
  syncGoodThreshold?: number | null;
  syncWarnThreshold?: number | null;
  // 이미 저장된 미인정 시도 수(2026-10-21) — «미인정 M회» 화면 카운트를 여기서부터 잇는다. 구버전 서버는 없음 → 0
  restoredRejectedCount?: number | null;
}

export const exercisesService = {
  // 회원용 종목 목록 (GET /exercises). analysisSupported=false 인 종목도 온다
  getCatalog: () => api.get<components['schemas']['ExerciseCatalogItemDto'][]>('/exercises'),

  // 운동 세션 시작 (POST /exercises/sessions → 202)
  startSession: (data: StartSessionRequest) =>
    api.post<StartSessionResponse>('/exercises/sessions', data),

  // 운동 세션 종료 (PATCH /sessions/{id}/end → 200, 멱등). 만들고 버린 프레임 수를 같이 보낸다(#1454) — 모르면 본문이 없다.
  endSession: (sessionId: number) =>
    api.patch<void>(`/sessions/${sessionId}/end`, frameCounts.snapshot(sessionId) ?? undefined),

  // 진행 중인 내 세션 조회 (GET /sessions/active → 200 + 세션 또는 204 없음).
  // 204는 axios 예외가 아니다 — 호출부가 res.status로 갈라야 한다.
  getActiveSession: () => api.get<ActiveSessionResponse>('/sessions/active'),

  // 세션 재부착 — 이어하기 (POST /sessions/{id}/reattach → 200 / 404 / 410 / 503).
  // 프레임 전송 전에 반드시 먼저 불러야 한다 — 안 부르면 AI가 프레임을 전부 거부한다(#59).
  reattachSession: (sessionId: number) =>
    api.post<ReattachSessionResponse>(`/sessions/${sessionId}/reattach`),

  // 페르소나별 피드백 멘트 템플릿 (GET /exercises/{id}/feedback-templates)
  getFeedbackTemplates: (exerciseId: number) =>
    api.get<FeedbackTemplate[]>(`/exercises/${exerciseId}/feedback-templates`),

  // 세션 자세 결함 집계 (GET /sessions/{id}/feedback-summary)
  getSessionFeedbackSummary: (sessionId: number) =>
    api.get<SessionFeedbackSummary>(`/sessions/${sessionId}/feedback-summary`),

  // 세션 자세 결함 «이벤트» 목록 — 발생 시각 오름차순, 본인 세션만, 페이징 없음 (GET /sessions/{id}/feedbacks)
  getSessionFeedbacks: (sessionId: number) =>
    api.get<SessionFeedbackEvent[]>(`/sessions/${sessionId}/feedbacks`),

  // 세션 삭제 (DELETE /sessions/{id} → 204). pose_data·세트·리포트·피드백 로그가 같이 지워지고 되돌릴 수 없다.
  // 본인 세션이 아니거나 없으면 404, 진행 중(IN_PROGRESS)이면 409 — 먼저 종료해야 한다.
  deleteSession: (sessionId: number) => api.delete<void>(`/sessions/${sessionId}`),
};
