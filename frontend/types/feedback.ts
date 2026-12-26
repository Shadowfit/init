// 백엔드 응답·요청 모양은 api.gen.ts(← api/openapi.json, 백엔드 OpenApiContractTest 가 지킨다)를 그대로 쓴다.
// 손으로 따라 쓰면 DTO 가 바뀌어도 아무 검사도 실패하지 않는다. 여기 남은 interface 는 서버 계약이 아닌 것(화면 상태·JSON 문자열 안쪽 등)이다.
import type { components } from './api.gen';

type S = components['schemas'];

// 백엔드 model/exercise/FeedbackType + dto/exercises/feedback/* 매칭

export type FeedbackType = FeedbackTemplate['feedbackType'];

// 자세 결함 한글 라벨 (운동 화면 토스트 / 보고서 집계 공용)
export const FEEDBACK_TYPE_LABEL: Record<FeedbackType, string> = {
  KNEE_OUT: '무릎이 발끝보다 나감',
  KNEE_IN: '무릎이 안쪽으로 모임',
  HIP_LOW: '엉덩이 처짐',
  HIP_HIGH: '엉덩이 과도하게 들림',
  BACK_BENT: '등 굽음',
  SHOULDER_TILT: '어깨 비대칭',
  ELBOW_BENT: '팔꿈치 굽음',
  HEAD_DOWN: '고개 숙임',
  TRUNK_FOLD: '상체만 숙여짐',
  HEEL_LIFT: '뒤꿈치 들림',
};

// GET /exercises/{id}/feedback-templates (FeedbackTemplateDto)
export type FeedbackTemplate = S['FeedbackTemplateDto'];

// GET /sessions/{id}/feedback-summary (SessionFeedbackSummaryDto)
export type FeedbackTypeBucket = S['TypeBucket'];

// GET /sessions/{id}/feedbacks (SessionFeedbackEventDto) — 결함이 «언제» 났는지. 집계(위)와 달리 이벤트 하나하나다.
export type SessionFeedbackEvent = S['SessionFeedbackEventDto'];

export type SessionFeedbackSummary = S['SessionFeedbackSummaryDto'];
