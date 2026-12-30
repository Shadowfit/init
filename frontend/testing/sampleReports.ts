// 리포트 두 안을 비교할 때 쓰는 지어낸 기록(#1498). 실제 회원의 기록이 아니다. /dev/report 와 시험이 같이 쓴다.
import type { SessionFeedbackSummary } from '@/types/feedback';
import type { SessionReportResponse } from '@/types/report';

/** 얕게 앉은 자세(옆모습) — 관절 번호별 [x, y]. 적지 않은 관절은 안 보이는 것으로 둔다. */
const SHALLOW: Record<number, [number, number]> = {
  0: [0.56, 0.2], 11: [0.5, 0.31], 12: [0.48, 0.31], 13: [0.62, 0.36], 14: [0.6, 0.36], 15: [0.74, 0.34], 16: [0.72, 0.34],
  23: [0.36, 0.55], 24: [0.34, 0.55], 25: [0.56, 0.66], 26: [0.54, 0.66], 27: [0.46, 0.86], 28: [0.44, 0.86],
  29: [0.42, 0.89], 30: [0.4, 0.89], 31: [0.58, 0.9], 32: [0.56, 0.9],
};
const JOINTS = JSON.stringify(Array.from({ length: 33 }, (_, i) => [...(SHALLOW[i] ?? [0, 0]), 0, SHALLOW[i] ? 1 : 0]));

function report(sessionId: number, rates: number[], over: Partial<SessionReportResponse> = {}): SessionReportResponse {
  const avg = rates.length ? Math.round(rates.reduce((a, b) => a + b, 0) / rates.length) : 0;
  const worst = rates.indexOf(Math.min(...rates));
  const at = (i: number) => `00:${String(5 + i * 4).padStart(2, '0')}`;
  return {
    sessionId,
    startTime: '2026-12-30T10:00:00',
    avgSyncRate: avg,
    totalReps: rates.length,
    rejectedReps: 0,
    rejectedRepsByReason: null,
    workoutMinutes: 4,
    caloriesBurned: 28,
    scoreAvailable: true,
    measurementStatus: rates.length ? 'MEASURED' : 'NO_REP',
    completedWithoutAi: false,
    // 서버는 비교할 기록이나 해당 축이 없으면 null 을 보낸다. 생성 타입은 그것을 표시하지 못한다.
    comparisonWithPrevious: null!,
    lungeDepthAnalysis: null!,
    lungeStepLengthAnalysis: null!,
    lungeTrunkLeanAnalysis: null!,
    squatTrunkLeanAnalysis: null!,
    squatDepthAnalysis: rates.length ? {
      depthGrade: 'GOOD', depthMode: 'FULL', depthScore: 88, narrative: ['대부분 목표 깊이까지 앉았어요.'], repDepths: [], targetKneeDeg: 95,
    } : null!,
    syncGoodThreshold: 80,
    syncWarnThreshold: 60,
    syncRateDetails: [{ exerciseId: 1, name: '스쿼트', setInfo: `1세트 · ${rates.length}회`, syncRate: avg }],
    sets: [],
    repTrend: rates.map((syncRate, i) => ({
      repNumber: i + 1, attemptNumber: null, counted: true, rejectReason: null, syncRate, timeStamp: at(i), timestampSec: 5 + i * 4,
    })),
    worstSection: rates.length ? {
      exerciseName: '스쿼트', jointCoordinates: JOINTS, poseDataId: 1, reason: '시범보다 얕게 앉았어요.', repNumber: worst + 1, timeStamp: at(worst),
    } : null!,
    aiSafetyReport: null,
    ...over,
  };
}

const noFeedback = (sessionId: number): SessionFeedbackSummary => ({ sessionId, totalCount: 0, byType: [] });

export interface SampleReport {
  title: string;
  /** 관찰할 때 «맞게 말했다» 로 볼 답 */
  answer: string;
  report: SessionReportResponse;
  feedback: SessionFeedbackSummary;
}

// 번호가 음수라 실제 기록과 겹치지 않는다.
export const SAMPLE_REPORTS: SampleReport[] = [
  {
    title: '얕게 앉은 날', answer: '더 깊이 앉는다',
    report: report(-1, [78, 74, 70, 72, 66, 63, 69, 71, 68, 65], {
      squatDepthAnalysis: { depthGrade: 'NEEDS_WORK', depthMode: 'FULL', depthScore: 58, narrative: ['목표보다 얕은 회차가 많았어요.'], repDepths: [], targetKneeDeg: 95 },
    }),
    feedback: noFeedback(-1),
  },
  {
    title: '허리를 숙인 날', answer: '허리를 편다',
    report: report(-2, [82, 79, 71, 68, 74, 70, 66, 72]),
    feedback: { sessionId: -2, totalCount: 4, byType: [{ feedbackType: 'BACK_BENT', count: 4, avgSyncRate: 69, maxSyncRate: 72, minSyncRate: 66 }] },
  },
  { title: '잘한 날', answer: '이대로 한다', report: report(-3, [90, 88, 91, 87, 89, 92, 88, 86, 90, 89]), feedback: noFeedback(-3) },
  { title: '기록이 적은 날', answer: '더 여러 번 한다(자세는 아직 모른다)', report: report(-4, [84, 81]), feedback: noFeedback(-4) },
  {
    title: '센 회차가 없는 날', answer: '더 앉아서 멈췄다 일어난다',
    report: report(-5, [], {
      rejectedReps: 6, rejectedRepsByReason: { DEPTH_NOT_CONFIRMED: 6 }, avgSyncRate: 41,
      repTrend: [45, 42, 39, 41, 40, 38].map((syncRate, i) => ({
        repNumber: null, attemptNumber: i + 1, counted: false, rejectReason: 'DEPTH_NOT_CONFIRMED' as const, syncRate, timeStamp: `00:${10 + i * 4}`, timestampSec: 10 + i * 4,
      })),
    }),
    feedback: noFeedback(-5),
  },
  {
    title: '연결이 끊겼던 날', answer: '결과를 참고로만 본다',
    report: report(-6, [83, 85, 81, 84, 82, 86], { completedWithoutAi: true }),
    feedback: noFeedback(-6),
  },
];
