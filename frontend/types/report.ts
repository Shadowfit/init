// 백엔드 응답·요청 모양은 api.gen.ts(← api/openapi.json, 백엔드 OpenApiContractTest 가 지킨다)를 그대로 쓴다.
// 손으로 따라 쓰면 DTO 가 바뀌어도 아무 검사도 실패하지 않는다. 여기 남은 interface 는 서버 계약이 아닌 것(화면 상태·JSON 문자열 안쪽 등)이다.
import type { components } from './api.gen';

type S = components['schemas'];

// 백엔드 dto/report/* 와 1:1 매칭되는 프론트 타입.
// 필드명/형태는 Spring DTO 기준 (camelCase JSON 직렬화 그대로).

/* ── 달력 (record/CalendarMainResponseDto, CalendarDayDto) ── */
export type CalendarDay = S['CalendarDayDto'];

export type CalendarMainResponse = S['CalendarMainResponseDto'];

/* ── 주간 활동 (record/WeeklyActivityResponseDto 등) ── */
export type DailyLogSummary = S['DailyLogSummaryDto'];

export type ExerciseSession = S['ExerciseSessionDto'];

export type WeeklyActivityResponse = S['WeeklyActivityResponseDto'];

/* ── 끝난 주 리포트·최근 4주 추세 ── */
// 생성 타입은 null 을 표시하지 못한다. 서버는 아래 값들을 null 로 보낼 수 있다: 점수가 없는 주의 싱크로율,
// 아직 없거나 규칙 문장으로 대체된 AI 총평.
type Totals = Omit<S['WeeklyTotalsDto'], 'repWeightedSyncRate' | 'sessionWeightedSyncRate'> & {
  repWeightedSyncRate: number | null;
  sessionWeightedSyncRate: number | null;
};
export type WeeklyReportResponse = Omit<S['WeeklyReportResponseDto'], 'aiSummary' | 'aiGeneratedAt' | 'summary'> & {
  aiSummary: string | null;
  aiGeneratedAt: string | null;
  summary: Omit<S['WeeklySummaryResponseDto'], 'thisWeek' | 'lastWeek'> & { thisWeek: Totals; lastWeek: Totals };
};
export type IntensityTrendResponse = Omit<S['IntensityTrendResponseDto'], 'weeklyTrend'> & {
  weeklyTrend: (Omit<S['WeeklyIntensity'], 'avgSyncRate'> & { avgSyncRate: number | null })[];
};

/* ── 특정 날짜 운동 목록 (record/DailyActivityResponseDto) ── */
export type DailyActivityResponse = S['DailyActivityResponseDto'];

/* ── 세션 상세 보고서 (detailreport/*) ── */
export type WorstSection = S['WorstSectionDto'];

/**
 * 회차(rep) 하나의 싱크로율 — 추이 그래프의 한 점.
 * 2026-10-21 부터 «미인정 시도» 도 같은 목록에 시간순으로 섞여 온다(counted=false, repNumber=null, attemptNumber=k).
 * 구버전 서버·옛 리포트는 counted 가 없다 → 인정 회차로 본다.
 */
export type RepSyncRate = S['RepSyncRateDto'];

/** 인정 회차인가 — counted 가 없으면(구버전) 인정으로 본다 */
export const isCounted = (r: { counted?: boolean }) => r.counted !== false;

export type ExerciseSyncRate = S['ExerciseSyncRateDto'];

export type ComparisonWithPrevious = S['ComparisonWithPreviousDto'];

/* ── 스쿼트 깊이 모드 (2026-09-21) ── */
export type SquatDepthMode = 'FULL' | 'HALF';
export type SquatDepthGrade = 'EXCELLENT' | 'GOOD' | 'FAIR' | 'NEEDS_WORK' | 'POOR';

export const DEPTH_GRADE_LABEL: Record<SquatDepthGrade, string> = {
  EXCELLENT: '매우 정확해요',
  GOOD: '좋아요',
  FAIR: '양호해요',
  NEEDS_WORK: '조금 더 신경 써보세요',
  POOR: '깊이를 다시 확인해보세요',
};

/** 회차(rep) 하나의 깊이 정확도 — RepSyncRate의 깊이 버전. 미인정 시도도 counted=false 로 섞여 온다 */
export type RepDepth = S['RepDepthDto'];

/**
 * 스쿼트 깊이 정확도 리포트. 런지 세션·구버전 세션·깊이 데이터가 없는 세션은 null —
 * scoreAvailable 처럼 화면에서 이 필드로 카드 표시 여부를 결정한다.
 *
 * ⚠️ HALF 모드의 목표 밴드(115~140도)는 실촬영 하프 스쿼트 영상으로 검증되기 전까지 잠정값이다
 * (docs/decisions/squat-repetition-counting.md 2026-09-21 절 참고).
 */
export type SquatDepthAnalysis = S['SquatDepthAnalysisDto'];

/* ── 런지 깊이 정확도 (2026-09-27) ── */
// 스쿼트와 등급 라벨을 공유한다 — 채점 공식(100도 목표선, FULL과 같은 모양)이 같아서다
// (backend LungeDepthAnalysisCalculator 참고).
export type LungeDepthGrade = SquatDepthGrade;

/** 회차(rep) 하나의 깊이 정확도 — RepDepth의 런지 버전. side가 추가된 것만 다르다. */
export type LungeRepDepth = S['LungeRepDepthDto'];

/**
 * 런지 깊이 정확도 리포트. 스쿼트 세션·구버전 세션(좌우 구분 데이터가 없는 V24 이전 런지)은
 * null — scoreAvailable과 같은 널 가드 규약이다.
 *
 * leftAvgKneeAngle/rightAvgKneeAngle은 그 다리로 시작한 회차가 하나도 없으면 null이다
 * (예: 한쪽 다리로만 촬영된 짧은 세션).
 */
export type LungeDepthAnalysis = S['LungeDepthAnalysisDto'];

/* ── 체간(몸통) 기울기 정확도 (2026-09-28) ── */
// 스쿼트·런지 공용 셰이프 — 백엔드 TrunkLeanAnalysisDto와 1:1 대응. 좌우/모드 구분이 있는
// 깊이 타입과 달리 이 축은 두 운동이 같은 계산(rep 평균 체간 기울기)을 쓴다.
export type TrunkLeanGrade = SquatDepthGrade; // 등급 5단계 이름을 그대로 공유

/** 회차(rep) 하나의 체간 자세 정확도. 미인정 시도도 counted=false 로 섞여 온다 */
export type RepTrunkLean = S['RepTrunkLeanDto'];

/**
 * 체간 기울기 정확도 리포트. 해당 종목이 아니거나 구버전 세션(V25 이전)이면 null —
 * scoreAvailable과 같은 널 가드 규약이다. 런지 임계값은 스쿼트보다 관대하고 실촬영 검증 전
 * 잠정값이다(backend LungeTrunkLeanAnalysisCalculator 참고) — 화면 문구에서 단정적으로
 * 표현하지 않는다.
 */
export type TrunkLeanAnalysis = S['TrunkLeanAnalysisDto'];

/* ── 런지 보폭 정확도 (2026-09-28) ── */
// 런지 전용 — 스쿼트는 보폭 개념이 없어 대응 타입이 없다.
export type StepLengthGrade = SquatDepthGrade;

/** 회차(rep) 하나의 보폭 정확도. */
export type RepStepLength = S['RepStepLengthDto'];

/**
 * 런지 보폭 정확도 리포트. 스쿼트 세션·구버전 세션(V26 이전)·보폭 데이터가 없는 세션은
 * null. ⚠️ 임계값(1.0/0.6)은 실촬영 3개 관찰 + 문헌 근거의 잠정값이다(backend
 * LungeStepLengthAnalysisCalculator 참고) — 화면 문구에서 단정적으로 표현하지 않는다.
 */
export type LungeStepLengthAnalysis = S['LungeStepLengthAnalysisDto'];

/** 세트별 요약 (V26 세션 세트). 세트 도입 전 세션은 빈 배열 */
export type SessionSet = S['SessionSetDto'];

export type SessionReportResponse = S['SessionReportResponseDto'];

/* ── 판정 오류 신고 (docs/decisions/verdict-report.md) ── */
export type VerdictReport = S['VerdictReportDto'];
export type VerdictReportRequest = S['VerdictReportRequestDto'];
export type VerdictReason = VerdictReport['reason'];
