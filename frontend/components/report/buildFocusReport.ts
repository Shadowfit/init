import { syncThresholdsFrom } from '@/constants/sync';
import type { FeedbackType, SessionFeedbackSummary } from '@/types/feedback';
import { isCounted, type SessionReportResponse } from '@/types/report';
import { unmeasuredMessage } from '@/utils/unmeasuredMessage';

/**
 * 리포트 첫 화면 «요약 하나, 고칠 점 하나, 근거 장면 하나» 안(#1498)의 내용을 고른다. 아직 앱에는 쓰지 않는다 —
 * /dev/report 에서 지금 화면과 비교한다. 고르는 순서와 이유는 docs/36-report-first-view.md.
 *
 * 점수가 자세의 좋고 나쁨과 맞는지 아직 모른다(#1427). 그래서 «자세가 좋다/나쁘다» 가 아니라 «시범과 비슷하다/다르다» 로 말한다.
 */
export interface FocusReportContent {
  kind: 'good' | 'fix' | 'few' | 'none';
  /** 오늘 한 것 한 줄 */
  summary: string;
  /** 다음 운동에서 할 행동 하나. 그대로 하면 되는 날은 good 문구 */
  next: { title: string; how: string };
  /** 그렇게 말하는 근거 — 장면이 없으면 joints 는 null */
  evidence: { text: string; joints: string | null } | null;
  /** 결과를 그대로 믿기 어려운 이유 */
  caution: string | null;
}

/** 이보다 적게 셌으면 경향을 말하지 않는다. Claude 선택(사용자 미확정). */
export const FEW_REPS = 3;
/** 축 점수가 이보다 낮으면 고칠 후보 — 백엔드 gradeOf 의 «좋아요» 경계와 같다. */
const AXIS_OK = 75;

const DEFECT_ACTION: Record<FeedbackType, { title: string; how: string }> = {
  BACK_BENT: { title: '허리를 펴고 앉아 보세요', how: '가슴을 살짝 들고 내려가면 허리를 펴기 쉬워요.' },
  TRUNK_FOLD: { title: '무릎을 함께 굽혀 앉아 보세요', how: '상체만 숙이지 말고 가슴을 든 채 엉덩이를 아래로 내려 보세요.' },
  HEEL_LIFT: { title: '뒤꿈치를 바닥에 붙여 보세요', how: '발바닥 전체로 바닥을 누르며 내려가 보세요.' },
  KNEE_IN: { title: '무릎을 발끝 쪽으로 벌려 보세요', how: '앉을 때 무릎이 안으로 모이지 않게 밀어 주세요.' },
  KNEE_OUT: { title: '엉덩이를 뒤로 빼며 앉아 보세요', how: '의자에 앉듯이 내려가면 무릎이 덜 나가요.' },
  HIP_LOW: { title: '엉덩이를 조금 올려 보세요', how: '머리부터 발끝까지 한 줄로 맞춰 보세요.' },
  HIP_HIGH: { title: '엉덩이를 조금 내려 보세요', how: '머리부터 발끝까지 한 줄로 맞춰 보세요.' },
  SHOULDER_TILT: { title: '양쪽 어깨 높이를 맞춰 보세요', how: '시작하기 전에 어깨에 힘을 빼고 서 주세요.' },
  ELBOW_BENT: { title: '팔꿈치를 펴 보세요', how: '팔을 끝까지 편 자세에서 시작해 주세요.' },
  HEAD_DOWN: { title: '시선을 앞에 두세요', how: '고개를 숙이지 말고 정면을 봐 주세요.' },
};

export type Next = { kind: 'rejected' | 'defect' | 'depth' | 'step'; next: FocusReportContent['next']; why: string };

function rejectedNext(report: SessionReportResponse): FocusReportContent['next'] {
  const by = report.rejectedRepsByReason ?? {};
  if ((by.SPLIT_STANCE ?? 0) > (by.DEPTH_NOT_CONFIRMED ?? 0)) {
    return { title: '두 발을 나란히 두고 앉아 보세요', how: '발이 앞뒤로 벌어지면 스쿼트로 세지 않아요.' };
  }
  return { title: '더 앉아서 잠깐 멈췄다 일어나 보세요', how: '바닥 자세가 보여야 1회로 세요.' };
}

/** «오늘의 코칭»(CoachingSummary)도 같이 쓴다. 할 행동이 정해지는 것만 후보로 둔다. 싱크로율이 낮다는 것만으로는 무엇을 바꿀지 알 수 없다. */
export function pickNext(report: SessionReportResponse, feedback: SessionFeedbackSummary | null): Next | null {
  const rejected = report.rejectedReps ?? 0;
  if (rejected >= report.totalReps) return { kind: 'rejected', next: rejectedNext(report), why: `${rejected}회는 횟수에 넣지 못했어요` };

  const top = [...(feedback?.byType ?? [])].sort((a, b) => b.count - a.count)[0];
  const action = top && DEFECT_ACTION[top.feedbackType];
  // 한 번뿐이면 우연일 수 있다.
  if (action && top.count >= 2) return { kind: 'defect', next: action, why: `${report.totalReps}회 가운데 ${top.count}번 나왔어요` };

  const depth = report.squatDepthAnalysis ?? report.lungeDepthAnalysis;
  if (depth && depth.depthScore < AXIS_OK) {
    return {
      kind: 'depth',
      next: { title: '조금 더 깊이 앉아 보세요', how: report.squatDepthAnalysis ? '엉덩이를 뒤로 빼며 내려가면 깊이가 쉬워져요.' : '앞무릎이 직각에 가까워질 때까지 몸을 곧게 내려 보세요.' },
      why: '시범보다 얕게 앉은 회차가 많았어요',
    };
  }
  if (report.lungeStepLengthAnalysis && report.lungeStepLengthAnalysis.stepScore < AXIS_OK) {
    return { kind: 'step', next: { title: '앞발을 조금 더 멀리 내디뎌 보세요', how: '한 걸음 넓게 벌린 뒤 내려가 보세요.' }, why: '두 발 사이가 좁은 회차가 많았어요' };
  }
  if (rejected > 0) return { kind: 'rejected', next: rejectedNext(report), why: `${rejected}회는 횟수에 넣지 못했어요` };
  return null;
}

export function buildFocusReport(report: SessionReportResponse, feedback: SessionFeedbackSummary | null): FocusReportContent {
  const name = report.syncRateDetails[0]?.name ?? '운동';
  const reps = report.totalReps;
  const rejected = report.rejectedReps ?? 0;
  const caution = report.completedWithoutAi ? '연결이 끊겨 저장된 자세 기록으로만 계산했어요. 참고로만 봐 주세요.' : null;

  if (reps === 0) {
    return {
      kind: 'none',
      summary: rejected > 0 ? `${name} ${rejected}번을 횟수로 세지 못했어요` : '이번에는 횟수를 재지 못했어요',
      next: rejected > 0
        ? rejectedNext(report)
        : { title: '카메라 위치를 확인하고 다시 해 보세요', how: unmeasuredMessage(report.measurementStatus) },
      evidence: null,
      caution,
    };
  }

  const picked = pickNext(report, feedback);
  const { good, warn } = syncThresholdsFrom(report);
  const scored = report.scoreAvailable !== false && report.repTrend.some(isCounted);
  const worst = report.worstSection ?? null;
  const worstText = worst ? `시범과 가장 달랐던 ${worst.repNumber}회차예요` : null;

  if (reps < FEW_REPS) {
    return {
      kind: 'few',
      summary: `${name} ${reps}회를 했어요`,
      next: picked?.next ?? { title: `다음에는 ${FEW_REPS}회 이상 이어서 해 보세요`, how: '횟수가 쌓이면 고칠 점을 찾을 수 있어요.' },
      evidence: picked ? { text: picked.why, joints: null } : null,
      caution: caution ?? '횟수가 적어 자세가 어땠는지 말하기는 일러요.',
    };
  }

  if (picked) {
    return {
      kind: 'fix',
      summary: `${name} ${reps}회를 했어요`,
      next: picked.next,
      evidence: { text: [picked.why, worstText].filter(Boolean).join('. '), joints: worst?.jointCoordinates ?? null },
      caution,
    };
  }

  // 무엇을 바꿀지 못 찾았다. 점수가 낮으면 «잘했다» 고 하지 않는다.
  if (scored && report.avgSyncRate < good) {
    return {
      kind: 'fix',
      summary: `${name} ${reps}회를 했어요`,
      next: { title: '시범 속도에 맞춰 천천히 해 보세요', how: '운동 화면의 «3D 시범» 을 한 번 보고 시작해 보세요.' },
      evidence: worst ? { text: worstText!, joints: worst.jointCoordinates } : null,
      caution: caution ?? (report.avgSyncRate < warn ? '시범과 많이 달랐지만 어디가 달랐는지는 찾지 못했어요.' : null),
    };
  }
  return {
    kind: 'good',
    summary: scored ? `${name} ${reps}회를 시범과 비슷하게 했어요` : `${name} ${reps}회를 했어요`,
    next: { title: '다음에도 이대로 해 보세요', how: '따로 고칠 점은 찾지 못했어요.' },
    evidence: null,
    caution,
  };
}
