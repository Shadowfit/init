// 리포트 상세 화면(app/report/[id].tsx)의 섹션들 — 요약 수치, 지난번 대비, 자세 채점 축, 종목별 싱크로율,
// 회차별 추이, 자세 교정 집계, Worst 구간, AI 안전 리포트. 화면 파일이 800줄을 넘어 나눴다(2026-12-09).
import { useState } from 'react';
import { View, Text } from 'react-native';
import { COLORS, SPACING } from '@/constants/Colors';
import FeedbackTimeline from '@/components/report/FeedbackTimeline';
import PoseSnapshot from '@/components/report/PoseSnapshot';
import VerdictReport from '@/components/report/VerdictReport';
import type { SessionFeedbackSummary } from '@/types/feedback';
import { FEEDBACK_TYPE_LABEL } from '@/types/feedback';
import type { RepSyncRate, SessionReportResponse } from '@/types/report';
import { DEPTH_GRADE_LABEL, isCounted } from '@/types/report';
import { SYNC_LEVEL_LABEL, syncLevel, type SyncThresholds } from '@/constants/sync';
import SyncScore from '@/components/ui/SyncScore';
import { styles } from './styles';

/** 요약 수치 — 싱크로율 하나만 크게, 나머지는 한 줄. 화면 읽기는 «이름 값» 으로 읽는다 */
export function Summary({ report, hasScore, rejected }: { report: SessionReportResponse; hasScore: boolean; rejected: number }) {
  const rate = hasScore ? `${report.avgSyncRate}%` : '—';
  const rateLabel = hasScore ? '평균 싱크로율' : '싱크로율 미측정';
  const stats = [
    { value: `${report.totalReps}회`, label: rejected > 0 ? `센 횟수 · 횟수 제외 ${rejected}` : '총 운동 횟수' },
    { value: `${report.workoutMinutes}분`, label: '운동 시간' },
    report.caloriesBurned != null
      ? { value: `${Math.round(report.caloriesBurned)}`, label: '소모 칼로리(kcal)' }
      : { value: '—', label: '칼로리 · 체중 필요' },
  ];
  return (
    <View style={styles.summary}>
      <View accessible accessibilityLabel={`${rateLabel} ${rate}`}>
        <Text style={styles.summaryRate}>{rate}</Text>
        <Text style={styles.summaryLabel}>{rateLabel}</Text>
      </View>
      <View style={styles.statRow}>
        {stats.map((s) => (
          <View key={s.label} style={styles.stat} accessible accessibilityLabel={`${s.label} ${s.value}`}>
            <Text style={styles.statValue}>{s.value}</Text>
            <Text style={styles.summaryLabel}>{s.label}</Text>
          </View>
        ))}
      </View>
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
      <View style={styles.delta} accessible accessibilityLabel={`지난번 대비 ${label} 비교할 기록 없음`}>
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

/** 자세 채점 축 — 점수 + 등급 + 회차별 코멘트 */
export function AxisCard({ title, score, grade, lines, sub }: { title: string; score: number; grade: string; lines: string[]; sub?: string }) {
  const color = axisColor(score);
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.axisScoreRow}>
        <Text style={styles.axisScore}>{score}점</Text>
        <Text style={[styles.axisGradeText, { color }]}>{grade}</Text>
      </View>
      {sub ? <Text style={styles.axisSub}>{sub}</Text> : null}
      {lines.map((line, i) => (
        <Text key={i} style={styles.axisLine}>{line}</Text>
      ))}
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
  // 종목도 세트도 하나뿐이면 위의 평균과 같은 값이라 그리지 않는다. 점수가 없는 날은 세트 구성을 여기서만 알 수 있다.
  const sets = hasScore ? report.sets.filter((s) => s.avgSyncRate != null) : [];
  const showRows = !hasScore || report.syncRateDetails.length > 1;
  if (!showRows && sets.length < 2) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{!hasScore ? '운동 내역' : showRows ? '종목별 싱크로율' : '세트별 싱크로율'}</Text>
      {showRows && report.syncRateDetails.map((ex) => (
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
      {sets.map((s) => (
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

/** 막대그래프를 글로 옮긴 것. 화면 읽기가 읽는다. */
export function trendDescription(reps: RepSyncRate[], thresholds: SyncThresholds): string {
  const lines = reps.map((r) => {
    const rate = Math.round(r.syncRate);
    return isCounted(r) ? `${r.repNumber}회차 ${rate}% ${SYNC_LEVEL_LABEL[syncLevel(rate, thresholds)]}` : `횟수 제외 ${rate}%`;
  });
  return `회차별 싱크로율 그래프. ${lines.join(', ')}`;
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
        // 막대마다 멈추면 30회 운동에서 서른 번 넘겨야 한다 — 그래프 하나로 읽는다(#1422)
        accessible
        accessibilityRole="image"
        accessibilityLabel={trendDescription(report.repTrend, thresholds)}
        style={styles.trend}
        // 그래프는 카드 없이 화면 폭을 그대로 쓴다
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {report.repTrend.map((p, i) => {
          const counted = isCounted(p);
          const worst = counted && p.repNumber === worstRep?.repNumber;
          return (
            <View key={counted ? `r${p.repNumber}` : `x${p.attemptNumber}`} style={styles.trendCol}>
              <View style={styles.trendTrack}>
                {/* 판정 기준선. 칸마다 그려서 막대 높이와 같은 눈금을 쓴다 */}
                <View style={[styles.trendLine, { bottom: `${thresholds.good}%` }]} />
                <View style={[styles.trendLine, { bottom: `${thresholds.warn}%` }]} />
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
              {/* 칸 너비가 정해져 있어 글씨를 끝까지 키우면 옆 번호와 겹친다. 값은 위 설명과 아래 글로도 알 수 있다 */}
              <Text maxFontSizeMultiplier={1.3} style={[styles.trendLabel, worst && styles.trendLabelWorst, !counted && styles.trendLabelRejected]}>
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
        <Text style={{ color: COLORS.syncHigh }}>■</Text> {SYNC_LEVEL_LABEL.good} {thresholds.good}% 이상{'  '}
        <Text style={{ color: COLORS.syncMid }}>■</Text> {SYNC_LEVEL_LABEL.warn} {thresholds.warn}% 이상{'  '}
        <Text style={{ color: COLORS.syncLow }}>■</Text> {SYNC_LEVEL_LABEL.risk} {thresholds.warn}% 미만
      </Text>
      <Text style={styles.trendNote}>가로선 = {thresholds.good}% · {thresholds.warn}% 기준</Text>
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
      <Text style={styles.sectionTitle}>자세 교정 알림 · 총 {summary.totalCount}회</Text>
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
      <Text style={styles.sectionTitle}>가장 낮았던 구간</Text>
      <Text style={styles.worstTitle}>
        {worst.exerciseName} — {worst.timeStamp}
      </Text>
      <Text style={styles.worstDesc}>{worst.reason}</Text>
      {!!worst.jointCoordinates && (
        <View style={{ marginTop: SPACING.md }}>
          <PoseSnapshot jointCoordinates={worst.jointCoordinates} />
        </View>
      )}
    </View>
  );
}

export function AiSafetySection({ text }: { text: string }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>AI 안전 리포트</Text>
      <Text style={styles.aiText}>{text}</Text>
    </View>
  );
}
