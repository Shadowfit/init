import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {
  ChevronLeft,
  Download,
  Target,
  TrendingUp,
  Timer,
  Flame,
  Share2,
  Box,
} from '@/components/ui/icons';
import { COLORS, SPACING } from '@/constants/Colors';
import { Alert } from '@/utils/alert';
import Button from '@/components/ui/Button';
import ShareSessionSheet from '@/components/social/ShareSessionSheet';
import { COMMUNITY_ENABLED } from '@/constants/features';
import CoachingSummary from '@/components/report/CoachingSummary';
import LoadError from '@/components/ui/LoadError';
import { exercisesService } from '@/services/exercisesService';
import { motionRecorder } from '@/lib/motion/recorder';
import { syncColor, syncThresholdsFrom } from '@/constants/sync';
import { unmeasuredMessage } from '@/utils/unmeasuredMessage';
import { invalidateRecords } from '@/utils/recordsVersion';
import { styles } from '@/components/report/screen/styles';
import { formatDate, rejectedSummary, reportHtml } from '@/components/report/screen/reportHtml';
import { useSessionReport } from '@/components/report/screen/useSessionReport';
import {
  AiSafetySection, AxisCards, Delta, FeedbackSection, RepTrendSection, SummaryCard, SyncRateSection, WorstSection,
} from '@/components/report/screen/sections';
import { errorShape } from '@/utils/apiError';
import { SYNC_RATE_HELP } from '@/constants/terms';

/**
 * 운동 보고서 상세.
 *
 * 2026-12-09 에 800줄이 넘던 이 파일을 나눴다. 동작은 그대로다. 이 파일에는 화면 조립과 내려받기·공유·삭제만 남는다.
 * - components/report/screen/useSessionReport.ts — 리포트·교정 집계 불러오기(아직 만드는 중이면 다시 묻기)
 * - components/report/screen/sections.tsx        — 요약 카드, 채점 축, 싱크로율, 회차별 추이, 교정 집계, Worst, AI 안전 리포트
 * - components/report/screen/reportHtml.ts       — 날짜, 미인정 요약, PDF 로 저장할 HTML
 * - components/report/screen/styles.ts           — 스타일
 */

export default function ReportScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const sessionId = id ? Number(id) : NaN;

  // 운동 화면이 router.replace 로 들어와서 stack 이 비어있을 수 있음.
  // canGoBack false 면 탭 홈으로 안전하게 이동.
  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  const { report, loading, error, errorRetryable, pending, feedbackSummary, retryLoad } = useSessionReport(sessionId);
  const [downloading, setDownloading] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // 이 운동 기록 삭제 — 서버가 pose_data·세트·리포트·피드백 로그를 함께 지우고 그날 합계를 다시 센다.
  // 모임 피드 글(group_events)은 payload 에 세션 정보를 «스냅샷» 으로 담고 FK 가 없어, 서버 deleteSession 이 건드리지 않는다 —
  // 글이 남는다는 것을 확인창에 밝힌다(안 밝히면 «공유한 것도 같이 지워진다» 고 오해한다).
  // 되돌릴 수 없어서 확인을 한 번 받는다. 진행 중 세션은 서버가 409 로 막는다(여기 오는 리포트는 끝난 세션이다).
  const handleDelete = () => {
    if (deleting || !Number.isFinite(sessionId)) return;
    Alert.alert(
      '이 운동 기록을 삭제할까요?',
      '자세 분석 기록과 리포트가 모두 지워지고 되돌릴 수 없어요. 오늘 운동 합계도 다시 계산돼요.\n\n모임에 이미 공유한 글은 그대로 남아요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '삭제',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              await exercisesService.deleteSession(sessionId);
              motionRecorder.clear(sessionId); // 폰에 남은 3D 비교용 좌표도 같이 버린다
              invalidateRecords(); // 홈·활동 탭이 기록을 다시 받게 한다
              handleBack();
            } catch (caught) {
              const e = errorShape(caught);
              const status = e?.response?.status;
              if (status === 404) {
                // 이미 지워졌거나 내 기록이 아니다 — 남겨 둘 이유가 없으니 목록으로 보낸다.
                invalidateRecords();
                Alert.alert('이미 삭제된 기록이에요', '목록을 새로 불러올게요.', [{ text: '목록으로', onPress: handleBack }]);
              } else if (status === 409) {
                Alert.alert('삭제할 수 없어요', '아직 진행 중인 운동이에요. 운동을 끝낸 뒤에 삭제할 수 있어요.');
              } else {
                Alert.alert('삭제하지 못했어요', e?.response?.data?.message ?? '기록은 그대로 남아 있어요. 잠시 후 다시 시도해주세요.');
              }
            } finally {
              setDeleting(false);
            }
          },
        },
      ],
    );
  };

  // 다운로드 — 폰은 PDF 파일을 만들어 공유 시트(파일 저장 · 카톡 등)로, 웹은 인쇄 창(«PDF 로 저장»)으로.
  const handleDownload = async () => {
    if (!report) return;
    setDownloading(true);
    try {
      const html = reportHtml(report, feedbackSummary);
      if (Platform.OS === 'web') {
        await Print.printAsync({ html });
      } else {
        const { uri } = await Print.printToFileAsync({ html });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: '운동 보고서 저장', UTI: 'com.adobe.pdf' });
        } else {
          Alert.alert('저장 완료', `PDF 를 만들었어요.\n${uri}`);
        }
      }
    } catch (caught) {
      const e = errorShape(caught);
      Alert.alert('보고서를 저장하지 못했어요', e?.message ?? 'PDF 를 만들지 못했어요. 운동 기록은 그대로예요. 잠시 후 다시 시도해주세요.');
    } finally {
      setDownloading(false);
    }
  };

  const main = report?.syncRateDetails[0];
  const defaultCaption = report && main ? `오늘 ${main.name} ${report.totalReps}회 완료! 💪` : '';
  // 횟수만 재는 종목(scoreAvailable=false)은 싱크로율을 보여주지 않는다
  const hasScore = report?.scoreAvailable !== false;
  // 3D 동작 비교 — 운동 중에 모은 관절 좌표가 이 기기 메모리에 남아 있을 때만(앱을 껐다 켜면 사라진다)
  const canCompare = report ? motionRecorder.hasRepsFor(report.sessionId) : false;

  if (loading || !report) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={handleBack} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <ChevronLeft size={20} color={COLORS.text} strokeWidth={2} />
          </TouchableOpacity>
          <Text style={styles.title}>운동 보고서</Text>
          <View style={{ width: 18 }} />
        </View>
        {loading ? (
          <View style={{ alignItems: 'center', marginTop: SPACING.xxxl, gap: SPACING.md }}>
            <ActivityIndicator color={COLORS.progress} />
            {pending && <Text style={styles.zeroNote}>AI 가 방금 운동을 정리하고 있어요…</Text>}
          </View>
        ) : error && errorRetryable ? (
          <LoadError message={error} onRetry={retryLoad} />
        ) : (
          <Text style={styles.errorText}>{error}</Text>
        )}
      </SafeAreaView>
    );
  }

  // 싱크로율 색 — 이 종목의 판정 기준(정석·위험, 관리자 설정)으로. 서버가 안 보내면 80/60
  const thresholds = syncThresholdsFrom(report);
  const getSyncColor = (rate: number) => syncColor(rate, thresholds);
  // 미인정 시도(2026-10-21) — 횟수엔 안 들어가고 점수엔 들어간다. 구버전 리포트는 없음 → 0
  const rejected = report.rejectedReps ?? 0;
  const rejectedText = rejectedSummary(report);

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {/* 헤더 */}
        <View style={styles.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={handleBack} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <ChevronLeft size={20} color={COLORS.text} strokeWidth={2} />
          </TouchableOpacity>
          <View style={{ alignItems: 'center' }}>
            <Text style={styles.title}>운동 보고서</Text>
            <Text style={styles.date}>{formatDate(report.startTime)}</Text>
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={downloading ? '보고서 내려받는 중' : '보고서 내려받기'} accessibilityState={{ busy: downloading, disabled: downloading }} onPress={handleDownload} disabled={downloading} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            {downloading ? (
              <ActivityIndicator size="small" color={COLORS.progress} />
            ) : (
              <Download size={18} color={COLORS.textSecondary} strokeWidth={2} />
            )}
          </TouchableOpacity>
        </View>

        {/* 요약 카드 */}
        <View style={styles.summaryGrid}>
          <SummaryCard Icon={Target} value={hasScore ? `${report.avgSyncRate}%` : '—'} label={hasScore ? '평균 싱크로율' : '싱크로율 미측정'} highlight />
          <SummaryCard Icon={TrendingUp} value={String(report.totalReps)} label={rejected > 0 ? `센 횟수 · 횟수 제외 ${rejected}` : '총 운동 횟수'} />
          <SummaryCard Icon={Timer} value={`${report.workoutMinutes}분`} label="운동 시간" />
          <SummaryCard Icon={Flame} value={report.caloriesBurned != null ? `${Math.round(report.caloriesBurned)}` : '—'}
            label={report.caloriesBurned != null ? '소모 칼로리(kcal)' : '칼로리 · 체중 필요'} />
        </View>
        {hasScore && <Text style={styles.zeroNote}>{SYNC_RATE_HELP}.</Text>}

        {report.totalReps === 0 && rejected === 0 && (
          <Text style={styles.zeroNote}>{unmeasuredMessage(report.measurementStatus)}</Text>
        )}
        {report.completedWithoutAi && (
          <Text style={styles.zeroNote}>AI 요약 없이 완료됐어요. 연결이 끊겨 분석 결과를 받지 못해, 저장된 자세 기록으로 횟수와 점수를 계산했어요.</Text>
        )}
        {rejectedText && (
          <Text style={[styles.zeroNote, styles.rejectedNote]}>{rejectedText}</Text>
        )}
        {!hasScore && report.totalReps > 0 && (
          <Text style={styles.zeroNote}>이 종목은 횟수만 측정해요. 동작 유사도(싱크로율)는 재지 않았어요.</Text>
        )}

        {/* 이전 세션 대비 */}
        {report.comparisonWithPrevious && (
          <View style={styles.compareRow}>
            <Delta label="싱크로율" value={report.comparisonWithPrevious.syncRateDiff} unit="%p" redBelow={-5} />
            <Delta label="운동 시간" value={report.comparisonWithPrevious.workoutMinutesDiff} unit="분" />
            <Delta label="칼로리" value={report.comparisonWithPrevious.caloriesDiff} unit="" />
          </View>
        )}

        {/* 공유 · 3D 비교 */}
        <View style={[styles.section, { gap: SPACING.sm }]}>
          {canCompare && (
            <Button
              title="내 동작 3D 비교"
              icon={<Box size={18} color={COLORS.onAction} strokeWidth={2.25} />}
              onPress={() => router.push(`/compare/${report.sessionId}`)}
            />
          )}
          {/* 모임 피드 공유 — 커뮤니티를 끄면 뺀다(constants/features.ts) */}
          {COMMUNITY_ENABLED && (
            <Button
              title="모임 피드에 공유하기"
              variant="outline"
              icon={<Share2 size={18} color={COLORS.action} strokeWidth={2.25} />}
              onPress={() => setShareOpen(true)}
            />
          )}
        </View>

        {/* 오늘의 코칭 — 싱크로율·깊이·보폭 중 가장 먼저 고칠 한 가지 (축 점수가 없으면 아무것도 안 그린다) */}
        <View style={styles.section}>
          <CoachingSummary report={report} />
        </View>

        {/* 자세 채점 축 — 백엔드 계산기가 채점한 종목에만 있다 */}
        <AxisCards report={report} />

        {/* 종목별 싱크로율 */}
        <SyncRateSection report={report} hasScore={hasScore} thresholds={thresholds} getSyncColor={getSyncColor} />

        {/* 회차별 추이 */}
        {hasScore && report.repTrend.length > 0 && (
          <RepTrendSection report={report} rejected={rejected} thresholds={thresholds} getSyncColor={getSyncColor} />
        )}

        {/* 자세 교정 집계 - 백엔드 SessionFeedbackSummary */}
        {feedbackSummary && feedbackSummary.totalCount > 0 && (
          <FeedbackSection summary={feedbackSummary} sessionId={report.sessionId} hasScore={hasScore} />
        )}

        {/* Worst 구간 */}
        {report.worstSection && <WorstSection worst={report.worstSection} />}

        {/* AI 안전 리포트 */}
        {!!report.aiSafetyReport && <AiSafetySection text={report.aiSafetyReport} />}

        {/* 기록 삭제 — 눈에 덜 띄게 맨 아래. 되돌릴 수 없는 동작이라 확인창을 거친다 */}
        <TouchableOpacity
          accessibilityState={{ disabled: deleting, busy: deleting }}
          style={styles.deleteBtn}
          onPress={handleDelete}
          disabled={deleting}
          activeOpacity={0.7}
          accessibilityRole="button"
        >
          <Text style={styles.deleteText}>{deleting ? '삭제하는 중...' : '이 운동 기록 삭제'}</Text>
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>

      <ShareSessionSheet
        visible={COMMUNITY_ENABLED && shareOpen}
        sessionId={report.sessionId}
        defaultCaption={defaultCaption}
        onClose={() => setShareOpen(false)}
      />
    </SafeAreaView>
  );
}
