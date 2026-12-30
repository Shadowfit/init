// 리포트 상세 화면(app/report/[id].tsx)의 섹션들 — 요약 카드, 지난번 대비, 자세 채점 축, 종목별 싱크로율,
// 회차별 추이, 자세 교정 집계, Worst 구간, AI 안전 리포트. 화면 파일이 800줄을 넘어 나눴다(2026-12-09).
import { useState } from 'react';
import { View, Text } from 'react-native';
import { AlertTriangle, Sparkles, type LucideIcon } from '@/components/ui/icons';
import { COLORS, SPACING } from '@/constants/Colors';
import FeedbackTimeline from '@/components/report/FeedbackTimeline';
import PoseSnapshot from '@/components/report/PoseSnapshot';
import VerdictReport from '@/components/report/VerdictReport';
import type { SessionFeedbackSummary } from '@/types/feedback';
import { FEEDBACK_TYPE_LABEL } from '@/types/feedback';
import type { SessionReportResponse } from '@/types/report';
import { DEPTH_GRADE_LABEL, isCounted } from '@/types/report';
import { SYNC_LEVEL_LABEL, type SyncThresholds } from '@/constants/sync';
import SyncScore from '@/components/ui/SyncScore';
import { styles } from './styles';

export function SummaryCard({ Icon, value, label, highlight }: {
  Icon: LucideIcon;
  value: string;
  label: string;
  highlight?: boolean;
}) {
  return (
    <View style={[styles.summaryCard, highlight && styles.summaryCardPrimary]}>
      <Icon
        size={20}
        color={highlight ? COLORS.emphasis : COLORS.textSecondary}
        strokeWidth={2}
      />
      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

/**
 * 지난번 대비 변화량. 늘면 라임, 줄면 회색이다.
 * redBelow 를 준 항목만 그 값보다 «더» 줄었을 때 빨강이다. 운동 시간·칼로리는 줄어든 것이 나쁜 것이 아니라 주지 않는다.
 */
export function Delta({ label, value, unit, redBelow }: { label: string; value: number | null; unit: string; redBelow?: number }) {
  if (value == null) {
    return (
      <View style={styles.delta}>
        <Text style={styles.deltaLabel}>지난번 대비 {label}</Text>
        <Text style={[styles.deltaValue, { color: COLORS.textSecondary }]}>—</Text>
      </View>
    );
  }
  const bigDrop = redBelow != null && value < redBelow;
  const color = value > 0 ? COLORS.good : bigDrop ? COLORS.error : COLORS.textSecondary;
  const shown = Number.isInteger(value) ? value : Math.round(value * 10) / 10;
  return (
    <View style={styles.delta}>
      <Text style={styles.deltaLabel}>지난번 대비 {label}</Text>
      <Text style={[styles.deltaValue, { color }]}>{shown > 0 ? '+' : ''}{shown}{unit}</Text>
    </View>
  );
}

// 축 점수 색 — 백엔드 gradeOf 컷오프와 맞춘다: 75 이상(좋아요·매우 정확) 라임 · 60~74(양호) 주황 · 60 미만 빨강.
// 예전엔 점수와 상관없이 라임이라 64점 «양호해요» 도 만점처럼 보였다.
function axisColor(score: number): string {
  if (score >= 75) return COLORS.good;
  if (score >= 60) return COLORS.warning;
  return COLORS.error;
}

/** 자세 채점 축 카드 — 점수 + 등급 배지 + 회차별 코멘트 */
export function AxisCard({ title, score, grade, lines, sub }: { title: string; score: number; grade: string; lines: string[]; sub?: string }) {
  const color = axisColor(score);
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.axisCard}>
        <View style={styles.axisScoreRow}>
          <Text style={[styles.axisScore, { color }]}>{score}점</Text>
          <View style={[styles.axisGradeBadge, { backgroundColor: `${color}26` }]}>
            <Text style={[styles.axisGradeText, { color }]}>{grade}</Text>
          </View>
        </View>
        {sub ? <Text style={styles.axisSub}>{sub}</Text> : null}
        {lines.map((line, i) => (
          <Text key={i} style={styles.axisLine}>{line}</Text>
        ))}
      </View>
    </View>
  );
}

/** 자세 채점 축 — 백엔드 계산기가 채점한 종목에만 있다 */
export function AxisCards({ report }: { report: SessionReportResponse }) {
  return (
    <>
      {report.squatDepthAnalysis && (
        <AxisCard title="스쿼트 깊이 정확도" score={report.squatDepthAnalysis.depthScore}
          grade={DEPTH_GRADE_LABEL[report.squatDepthAnalysis.depthGrade]} lines={report.squatDepthAnalysis.narrative}
          sub={report.squatDepthAnalysis.targetKneeDeg != null
            ? `목표: 무릎 ${Math.round(report.squatDepthAnalysis.targetKneeDeg)}° 이하까지 앉기 · 시범 동작 깊이 기준, 1° 얕을 때마다 4점 감점`
            : undefined} />
      )}
      {report.lungeDepthAnalysis && (
        <AxisCard title="런지 깊이 정확도" score={report.lungeDepthAnalysis.depthScore}
          grade={DEPTH_GRADE_LABEL[report.lungeDepthAnalysis.depthGrade]} lines={report.lungeDepthAnalysis.narrative}
          sub={(report.lungeDepthAnalysis.leftAvgKneeAngle != null || report.lungeDepthAnalysis.rightAvgKneeAngle != null)
            ? `${report.lungeDepthAnalysis.leftAvgKneeAngle != null ? `왼쪽 평균 ${Math.round(report.lungeDepthAnalysis.leftAvgKneeAngle)}도` : '왼쪽 기록 없음'} · ${report.lungeDepthAnalysis.rightAvgKneeAngle != null ? `오른쪽 평균 ${Math.round(report.lungeDepthAnalysis.rightAvgKneeAngle)}도` : '오른쪽 기록 없음'}`
            : undefined} />
      )}
      {report.lungeStepLengthAnalysis && (
        <AxisCard title="보폭 정확도" score={report.lungeStepLengthAnalysis.stepScore}
          grade={DEPTH_GRADE_LABEL[report.lungeStepLengthAnalysis.stepGrade]} lines={report.lungeStepLengthAnalysis.narrative} />
      )}
    </>
  );
}

/** 종목별 싱크로율 + 세트별 막대 */
export function SyncRateSection({ report, hasScore, thresholds, getSyncColor }: {
  report: SessionReportResponse; hasScore: boolean; thresholds: SyncThresholds; getSyncColor: (rate: number) => string;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{hasScore ? '종목별 싱크로율' : '운동 내역'}</Text>
      {report.syncRateDetails.map((ex) => (
        <View key={ex.exerciseId} style={styles.exerciseRow}>
          <View style={styles.exerciseInfo}>
            <Text style={styles.exerciseName}>{ex.name}</Text>
            <Text style={styles.exerciseSets}>{ex.setInfo}</Text>
          </View>
          {hasScore && (
            <SyncScore rate={ex.syncRate} thresholds={thresholds} style={styles.exerciseSync} />
          )}
        </View>
      ))}
      {hasScore && report.sets.filter((s) => s.avgSyncRate != null).map((s) => (
        <View key={`set-${s.setNo}`} style={styles.barRow}>
          <Text style={styles.barLabel}>{s.setNo}세트 · {s.reps}회</Text>
          <View style={styles.barBg}>
            <View style={[styles.barFill, { width: `${Math.min(100, s.avgSyncRate!)}%`, backgroundColor: getSyncColor(s.avgSyncRate!) }]} />
          </View>
          <SyncScore rate={s.avgSyncRate} thresholds={thresholds} style={styles.barValue} />
        </View>
      ))}
    </View>
  );
}

// 회차 번호 두 자리(글자 10)가 옆과 안 붙는 너비
const TREND_LABEL_WIDTH = 14;

/** 번호를 적을 막대인지 고른다. 칸이 좁으면 몇 칸씩 건너뛰되 가장 낮은 회차는 늘 적는다. width 0 = 아직 못 쟀다. */
export function trendLabelShown(count: number, worstIndex: number, width: number): boolean[] {
  const step = width > 0 ? Math.max(1, Math.ceil((TREND_LABEL_WIDTH * count) / width)) : 1;
  return Array.from({ length: count }, (_, i) =>
    i === worstIndex || (i % step === 0 && (worstIndex < 0 || Math.abs(i - worstIndex) >= step)),
  );
}

/** 회차별 싱크로율 막대 — 부르는 쪽이 hasScore && repTrend 가 있을 때만 그린다 */
export function RepTrendSection({ report, rejected, thresholds, getSyncColor }: {
  report: SessionReportResponse; rejected: number; thresholds: SyncThresholds; getSyncColor: (rate: number) => string;
}) {
  const worstRep = report.worstSection
    ? report.repTrend.find((r) => r.repNumber === report.worstSection?.repNumber)
    : undefined;
  const [width, setWidth] = useState(0);
  const worstIndex = worstRep ? report.repTrend.indexOf(worstRep) : -1;
  const labelShown = trendLabelShown(report.repTrend.length, worstIndex, width);
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>회차별 싱크로율</Text>
      <View
        testID="rep-trend"
        style={styles.trend}
        // 안쪽 너비 = 전체 - 좌우 여백 - 테두리(styles.trend)
        onLayout={(e) => setWidth(e.nativeEvent.layout.width - SPACING.md * 2 - 2)}
      >
        {report.repTrend.map((p, i) => {
          const counted = isCounted(p);
          const worst = counted && p.repNumber === worstRep?.repNumber;
          return (
            <View key={counted ? `r${p.repNumber}` : `x${p.attemptNumber}`} style={styles.trendCol}>
              <View style={styles.trendTrack}>
                <View
                  style={[
                    styles.trendBar,
                    // 색은 언제나 판정 기준(정석·교정·위험)대로. 최저 회차는 색을 바꾸지 않고 흰 테두리로만 표시한다 —
                    // 예전엔 최저 회차를 빨강으로 칠해 63점(교정 필요)도 «위험»처럼 보였다.
                    // 미인정 시도는 회색 — 점수(높이)는 보여주되 인정 회차와 섞여 보이지 않게
                    { height: `${Math.max(4, Math.min(100, p.syncRate))}%`, backgroundColor: counted ? getSyncColor(p.syncRate) : COLORS.textMuted },
                    worst && styles.trendBarWorst,
                  ]}
                />
              </View>
              <Text style={[styles.trendLabel, worst && styles.trendLabelWorst, !counted && styles.trendLabelRejected]}>
                {labelShown[i] ? (counted ? p.repNumber : '✕') : ''}
              </Text>
            </View>
          );
        })}
      </View>
      {worstRep && (
        <Text style={styles.trendNote}>
          흰 테두리 = 가장 낮았던 {worstRep.repNumber}회차({Math.round(worstRep.syncRate)}%)
        </Text>
      )}
      <Text style={styles.trendNote}>
        {SYNC_LEVEL_LABEL.good} {thresholds.good}% 이상 · {SYNC_LEVEL_LABEL.warn} {thresholds.warn}% 이상 · {SYNC_LEVEL_LABEL.risk} {thresholds.warn}% 미만
      </Text>
      {rejected > 0 && (
        <Text style={styles.trendNote}>회색 ✕ = 횟수 제외 — 횟수엔 안 들어가고 점수엔 들어가요</Text>
      )}
      <VerdictReport sessionId={report.sessionId} reps={report.repTrend} />
    </View>
  );
}

/** 자세 교정 집계 — 백엔드 SessionFeedbackSummary. 부르는 쪽이 totalCount > 0 일 때만 그린다 */
export function FeedbackSection({ summary, sessionId, hasScore }: {
  summary: SessionFeedbackSummary; sessionId: number; hasScore: boolean;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionTitleRow}>
        <AlertTriangle size={18} color={COLORS.warning} strokeWidth={2} />
        <Text style={styles.sectionTitle}>
          자세 교정 알림 · 총 {summary.totalCount}회
        </Text>
      </View>
      {summary.byType.map((bucket) => (
        <View key={bucket.feedbackType} style={styles.feedbackBucket}>
          <View style={styles.feedbackBucketHeader}>
            <Text style={styles.feedbackBucketLabel}>
              {FEEDBACK_TYPE_LABEL[bucket.feedbackType] ?? bucket.feedbackType}
            </Text>
            <Text style={styles.feedbackBucketCount}>{bucket.count}회</Text>
          </View>
          {hasScore && (
            <Text style={styles.feedbackBucketStat}>
              평균 싱크로율 {Number(bucket.avgSyncRate).toFixed(1)}%
              {'  '}·{'  '}최저 {Number(bucket.minSyncRate).toFixed(1)}%
            </Text>
          )}
        </View>
      ))}
      <FeedbackTimeline
        sessionId={sessionId}
        totalCount={summary.totalCount}
        hasScore={hasScore}
      />
    </View>
  );
}

/** Worst 구간 — 가장 낮았던 회차의 설명과 그 순간의 자세 */
export function WorstSection({ worst }: { worst: NonNullable<SessionReportResponse['worstSection']> }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionTitleRow}>
        <AlertTriangle size={18} color={COLORS.warning} strokeWidth={2} />
        <Text style={styles.sectionTitle}>가장 낮았던 구간</Text>
      </View>
      <View style={styles.worstCard}>
        <View style={styles.worstHeader}>
          <AlertTriangle size={16} color={COLORS.warning} strokeWidth={2} />
          <Text style={styles.worstTitle}>
            {worst.exerciseName} — {worst.timeStamp}
          </Text>
        </View>
        <Text style={styles.worstDesc}>{worst.reason}</Text>
        {!!worst.jointCoordinates && (
          <View style={{ marginTop: SPACING.md }}>
            <PoseSnapshot jointCoordinates={worst.jointCoordinates} />
          </View>
        )}
      </View>
    </View>
  );
}

export function AiSafetySection({ text }: { text: string }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionTitleRow}>
        <Sparkles size={18} color={COLORS.decor} strokeWidth={2} />
        <Text style={styles.sectionTitle}>AI 안전 리포트</Text>
      </View>
      <View style={styles.aiCard}>
        <Text style={styles.aiText}>{text}</Text>
      </View>
    </View>
  );
}
