import { View, Text, StyleSheet } from 'react-native';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import { syncThresholdsFrom } from '@/constants/sync';
import type { SessionReportResponse } from '@/types/report';
import { isCounted } from '@/types/report';
import type { SessionFeedbackSummary } from '@/types/feedback';
import { pickNext } from './buildFocusReport';
import { rejectedSummary } from './screen/reportHtml';

type AxisKey = 'sync' | 'depth' | 'step';

interface Axis {
  key: AxisKey;
  label: string;
  score: number;
  /** 화면에 붙일 단위 — 축 점수는 «점», 싱크로율은 «%» */
  unit: '점' | '%';
  /** 이 이상이면 «잘한 점», 이 미만이면 고칠 후보 */
  strong: number;
  /** 이 이상이면 «전반적으로 좋아요» 쪽 문구 */
  ok: number;
  /** rep 순서대로의 점수. 후반부 하락(피로) 판정에 쓴다. */
  repScores: number[];
  /** 임계값이 실촬영 검증 전인 축 — 단정적으로 말하지 않는다. */
  provisional: boolean;
  /** 이 축이 낮을 때 «무엇을 바꾸면 되는지» */
  cue: string;
}

export interface Coaching {
  tone: 'good' | 'focus';
  /** 다음에 할 것 하나 */
  headline: string;
  /** 어떻게 하면 되는지 */
  detail: string | null;
  /** 그렇게 말하는 이유 */
  why: string | null;
  /** 기준이 실촬영 검증 전인 항목 */
  provisional: boolean;
  strengths: string[];
  /** 후반부로 갈수록 떨어졌을 때의 한 줄 */
  fatigue: string | null;
  /** 미인정 시도가 있으면 «N회는 횟수에서 뺐어요» 한 줄 */
  rejected: string | null;
}

// 점수대 기준은 백엔드 gradeOf 와 같은 컷오프(90/75)를 쓴다 — 카드의 등급 배지와 말이 어긋나지 않게.
const STRONG = 90;
const OK = 75;
// 전반부/후반부 평균이 이만큼 벌어지면 «뒤로 갈수록 무너짐» 으로 본다. 잰 값이 아니라 정한 값이다
// (rep 수가 6개 미만이면 반으로 가를 수 없어 판정하지 않는다).
const FATIGUE_DROP = 12;
const MIN_REPS_FOR_TREND = 6;

function avg(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function collectAxes(report: SessionReportResponse): Axis[] {
  const axes: Axis[] = [];
  const axis = (a: Omit<Axis, 'unit' | 'strong' | 'ok'>): Axis => ({ ...a, unit: '점', strong: STRONG, ok: OK });

  // 싱크로율도 축으로 넣는다(2026-10-21) — 빠져 있어서 깊이·체간이 100점이면 싱크로율이 «교정 필요» 여도
  // «오늘 자세 아주 좋았어요» 가 떴다. 경계는 이 종목의 판정 기준(정석·위험, 관리자 설정)이다.
  // 싱크로율 평균은 미인정 시도까지 포함한 값이다(2026-10-21). «가장 달랐던 회차» 와 피로 추세는 인정 회차로만 본다 —
  // 미인정 시도는 아래 rejectedLine 이 따로 말한다.
  const countedTrend = report.repTrend.filter(isCounted);
  const hasSync = report.scoreAvailable !== false && report.repTrend.length > 0;
  if (hasSync) {
    const t = syncThresholdsFrom(report);
    const worst = countedTrend.length ? countedTrend.reduce((lo, r) => (r.syncRate < lo.syncRate ? r : lo)) : null;
    axes.push({
      key: 'sync', label: '싱크로율', unit: '%', strong: t.good, ok: t.warn, provisional: false,
      score: Math.round(report.avgSyncRate),
      repScores: countedTrend.map((r) => r.syncRate),
      // 3D 비교 버튼은 좌표가 기기에 남아 있을 때만 있어서 가리키지 않는다. 늘 있는 «가장 낮았던 구간» 을 가리킨다.
      cue: worst
        ? `${worst.repNumber}회차는 ${Math.round(worst.syncRate)}%였어요.${report.worstSection ? ' 아래 «가장 낮았던 구간»에서 그때 자세를 볼 수 있어요.' : ''}`
        : '횟수로 센 회차가 없어요.',
    });
  }

  if (report.squatDepthAnalysis) {
    const target = report.squatDepthAnalysis.targetKneeDeg;
    axes.push(axis({
      key: 'depth', label: '스쿼트 깊이', provisional: false,
      score: report.squatDepthAnalysis.depthScore,
      repScores: report.squatDepthAnalysis.repDepths.map((r) => r.depthScore),
      cue: target != null
        ? `무릎이 ${Math.round(target)}° 이하가 될 때까지(허벅지가 바닥과 평행보다 조금 더) 앉아보세요. 엉덩이를 뒤로 빼며 내려가면 깊이가 쉬워져요.`
        : '허벅지가 바닥과 비슷해질 때까지 조금 더 앉아보세요. 엉덩이를 뒤로 빼며 내려가면 깊이가 쉬워져요.',
    }));
  }
  if (report.lungeDepthAnalysis) {
    axes.push(axis({
      key: 'depth', label: '런지 깊이', provisional: false,
      score: report.lungeDepthAnalysis.depthScore,
      repScores: report.lungeDepthAnalysis.repDepths.map((r) => r.depthScore),
      cue: '앞무릎이 90도 가까이 될 때까지 몸을 수직으로 내려보세요. 뒤무릎도 바닥 쪽으로 같이 내려가요.',
    }));
  }
  // 체간(상체) 자세는 리포트에서 뺐다(2026-10-21 사용자 요청) — 백엔드는 계속 계산하지만 화면·코칭엔 쓰지 않는다
  if (report.lungeStepLengthAnalysis) {
    axes.push(axis({
      key: 'step', label: '보폭', provisional: true,
      score: report.lungeStepLengthAnalysis.stepScore,
      repScores: report.lungeStepLengthAnalysis.repStepLengths.map((r) => r.stepScore),
      cue: '앞발을 조금 더 멀리 내딛어 보세요. 보폭이 짧으면 앞무릎에 부담이 몰려요.',
    }));
  }
  return axes;
}

/** 축의 수준 — 2 잘함(≥ strong) · 1 괜찮음(≥ ok) · 0 고칠 것. 축마다 눈금이 달라 점수 대신 이것으로 비교한다. */
function levelOf(a: Axis): number {
  return a.score >= a.strong ? 2 : a.score >= a.ok ? 1 : 0;
}

/** 후반부 하락이 뚜렷하면 한 줄, 아니면 null. */
function fatigueNote(axis: Axis): string | null {
  const n = axis.repScores.length;
  if (n < MIN_REPS_FOR_TREND) return null;
  const half = Math.floor(n / 2);
  const early = avg(axis.repScores.slice(0, half));
  const late = avg(axis.repScores.slice(n - half));
  if (early - late < FATIGUE_DROP) return null;
  return `${axis.label}${axis.unit === '%' ? '이' : ' 점수가'} 앞쪽 ${half}회 평균 ${Math.round(early)}${axis.unit}에서 뒤쪽 ${half}회 ${Math.round(late)}${axis.unit}로 떨어졌어요. 힘이 빠지는 구간이니 횟수를 줄이거나 세트 사이에 쉬어 가세요.`;
}

/**
 * 다음에 할 것 하나를 고른다.
 * 1) 할 동작이 정해지는 것(횟수 제외, 반복된 자세 교정 알림, 깊이·보폭 부족) — 고르는 순서는 buildFocusReport 의 pickNext.
 * 2) 없으면 축 점수가 가장 낮은 것. 축마다 눈금이 달라서 수준(잘함/괜찮음/고칠 것)으로 먼저 고르고,
 *    같은 수준이면 «잘함» 경계에서 가장 많이 모자란 축을 고른다. 새 임계값은 없다
 *    (축 점수 컷오프 90/75 는 백엔드 gradeOf, 싱크로율은 종목의 정석·위험 기준).
 */
export function buildCoaching(report: SessionReportResponse, feedback: SessionFeedbackSummary | null = null): Coaching | null {
  const axes = collectAxes(report);
  const rejectedN = report.rejectedReps ?? 0;
  // 센 것도 뺀 것도 없으면 고를 것이 없다 — pickNext 는 그 경우를 받지 않는다.
  const picked = report.totalReps > 0 || rejectedN > 0 ? pickNext(report, feedback) : null;
  if (axes.length === 0 && !picked) return null;

  const target = report.squatDepthAnalysis?.targetKneeDeg;
  const reason = `${report.rejectedRepsByReason?.SPLIT_STANCE ? '런지 자세가 섞였거나 ' : ''}바닥 자세가 확인되지 않음`;
  // 세는 방법은 한 번만 말한다. 위 제목이 이미 말했으면 몇 번을 왜 뺐는지만 남긴다.
  const rejected = rejectedN > 0
    ? `${rejectedN}회는 횟수에서 뺐어요(${reason}).`
      + (picked?.kind === 'rejected' ? '' : ` ${target != null ? `무릎 ${Math.round(target)}° 이하까지 ` : '충분히 '}앉아 바닥에서 잠깐 멈췄다 일어나야 1회로 세요.`)
    : null;

  const strengths = axes.filter((a) => levelOf(a) === 2).map((a) => (a.unit === '%'
    ? `${a.label} ${a.score}% · 정석 기준(${a.strong}%) 이상이에요`
    : `${a.label} ${a.score}점 · 안정적이에요`));
  const weakest = axes.length === 0 ? null : axes.reduce((lo, a) => {
    const la = levelOf(a), ll = levelOf(lo);
    if (la !== ll) return la < ll ? a : lo;
    return a.score - a.strong < lo.score - lo.strong ? a : lo;
  });
  const fatigue = weakest && levelOf(weakest) < 2 ? fatigueNote(weakest) : null;

  if (picked) {
    return {
      tone: 'focus',
      headline: picked.next.title,
      detail: picked.next.how,
      why: picked.kind === 'rejected' ? null : `${picked.why}.`,
      provisional: picked.kind === 'step',
      strengths, fatigue, rejected,
    };
  }
  if (!weakest || levelOf(weakest) === 2) {
    return { tone: 'good', headline: '오늘 자세 아주 좋았어요. 지금 감각을 그대로 유지하세요.', detail: null, why: null, provisional: false, strengths, fatigue: null, rejected };
  }

  const worstRep = weakest.key === 'sync' ? report.worstSection?.repNumber : undefined;
  return {
    tone: 'focus',
    headline: worstRep != null
      ? `시범과 가장 달랐던 ${worstRep}회차를 살펴보세요.`
      : levelOf(weakest) === 1
        ? `전반적으로 좋아요. 다음엔 ${weakest.label}만 더 신경 써보세요.`
        : `다음 운동에서는 ${weakest.label} 하나만 먼저 고쳐보세요.`,
    detail: weakest.cue,
    why: null,
    provisional: weakest.provisional,
    strengths, fatigue, rejected,
  };
}

/** 화면 맨 위의 코칭. 카드로 두지 않고 제목을 크게 써서 화면에서 가장 먼저 읽히게 한다. */
export default function CoachingSummary({ report, feedback }: { report: SessionReportResponse; feedback: SessionFeedbackSummary | null }) {
  const coaching = buildCoaching(report, feedback);
  // 코칭이 없어도 횟수에서 뺀 것은 알려야 한다.
  if (!coaching) {
    const text = rejectedSummary(report);
    return text ? <View style={styles.wrap}><Text style={[styles.body, styles.warn]}>{text}</Text></View> : null;
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.kicker}>오늘의 코칭</Text>
      <Text style={styles.headline} accessibilityRole="header" lineBreakStrategyIOS="hangul-word">{coaching.headline}</Text>
      {coaching.detail && <Text style={styles.detail}>{coaching.detail}</Text>}
      {coaching.why && <Text style={styles.muted}>{coaching.why}</Text>}
      {coaching.provisional && <Text style={styles.muted}>이 항목의 기준은 아직 검증 중인 값이라 참고로만 봐주세요.</Text>}
      {coaching.rejected && <Text style={[styles.body, styles.warn]}>{coaching.rejected}</Text>}
      {coaching.fatigue && <Text style={[styles.body, styles.warn]}>{coaching.fatigue}</Text>}
      {coaching.strengths.map((line) => (
        <Text key={line} style={styles.muted}>✓ {line}</Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: SPACING.xxl, marginTop: SPACING.lg, gap: SPACING.sm },
  kicker: { color: COLORS.textSecondary, fontSize: FONT_SIZE.sm },
  headline: { color: COLORS.text, fontSize: FONT_SIZE.xxl, fontWeight: '700', lineHeight: 34 },
  detail: { color: COLORS.text, fontSize: FONT_SIZE.md, lineHeight: 23 },
  body: { fontSize: FONT_SIZE.sm, lineHeight: 21 },
  warn: { color: COLORS.warning },
  muted: { color: COLORS.textSecondary, fontSize: FONT_SIZE.sm, lineHeight: 20 },
});
