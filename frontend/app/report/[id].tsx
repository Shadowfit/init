import { devWarn } from '@/utils/devLog';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {
  ChevronLeft,
  Download,
  AlertTriangle,
  Target,
  TrendingUp,
  Timer,
  Flame,
  Sparkles,
  Share2,
  Box,
  type LucideIcon,
} from 'lucide-react-native';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import { Alert } from '@/utils/alert';
import Button from '@/components/ui/Button';
import ShareSessionSheet from '@/components/social/ShareSessionSheet';
import CoachingSummary from '@/components/report/CoachingSummary';
import FeedbackTimeline from '@/components/report/FeedbackTimeline';
import PoseSnapshot from '@/components/report/PoseSnapshot';
import LoadError from '@/components/ui/LoadError';
import { useReloadOnReconnect } from '@/utils/network';
import { exercisesService } from '@/services/exercisesService';
import { reportService } from '@/services/reportService';
import { motionRecorder } from '@/lib/motion/recorder';
import type { SessionFeedbackSummary } from '@/types/feedback';
import { FEEDBACK_TYPE_LABEL } from '@/types/feedback';
import type { SessionReportResponse } from '@/types/report';
import { DEPTH_GRADE_LABEL, isCounted } from '@/types/report';
import { REJECT_REASON_LABEL, type RejectReason } from '@/types/pose';
import { syncColor, syncThresholdsFrom } from '@/constants/sync';
import { unmeasuredMessage } from '@/utils/unmeasuredMessage';
import { bumpRecordsVersion } from '@/utils/recordsVersion';

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

// "2026-10-06T11:40:33" → "2026년 10월 6일 월요일"
function formatDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEKDAY[d.getDay()]}요일`;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

// PDF 로 저장할 HTML — 화면과 같은 수치를 인쇄용 흰 배경으로
function reportHtml(r: SessionReportResponse, fb: SessionFeedbackSummary | null): string {
  const rows = r.syncRateDetails
    .map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.setInfo)}</td><td class="n">${Math.round(x.syncRate)}%</td></tr>`)
    .join('');
  const sets = r.sets.length
    ? `<h2>세트별</h2><table><tr><th>세트</th><th>횟수</th><th>평균 싱크로율</th></tr>${r.sets
        .map((s) => `<tr><td>${s.setNo}세트</td><td>${s.reps}회</td><td class="n">${s.avgSyncRate == null ? "—" : s.avgSyncRate.toFixed(1) + "%"}</td></tr>`)
        .join('')}</table>`
    : '';
  const reps = r.repTrend.length
    ? `<h2>회차별 싱크로율</h2><table><tr><th>회차</th><th>시점</th><th>싱크로율</th></tr>${r.repTrend
        .map((p) => isCounted(p)
          ? `<tr${p.repNumber === r.worstSection?.repNumber ? ' class="worst"' : ''}><td>${p.repNumber}회</td><td>${esc(p.timeStamp)}</td><td class="n">${p.syncRate.toFixed(1)}%</td></tr>`
          : `<tr class="rejected"><td>미인정 ${p.attemptNumber ?? ''} (${esc(p.rejectReason ? REJECT_REASON_LABEL[p.rejectReason] ?? p.rejectReason : '사유 없음')})</td><td>${esc(p.timeStamp)}</td><td class="n">${p.syncRate.toFixed(1)}%</td></tr>`)
        .join('')}</table>`
    : '';
  // 자세 채점 축(깊이·보폭) — 있는 것만. 체간(상체)은 2026-10-21 사용자 요청으로 리포트에서 뺐다
  const axes: Array<[string, number, string, string[]]> = [];
  if (r.squatDepthAnalysis) axes.push(['스쿼트 깊이 정확도', r.squatDepthAnalysis.depthScore, DEPTH_GRADE_LABEL[r.squatDepthAnalysis.depthGrade], r.squatDepthAnalysis.narrative]);
  if (r.lungeDepthAnalysis) axes.push(['런지 깊이 정확도', r.lungeDepthAnalysis.depthScore, DEPTH_GRADE_LABEL[r.lungeDepthAnalysis.depthGrade], r.lungeDepthAnalysis.narrative]);
  if (r.lungeStepLengthAnalysis) axes.push(['보폭 정확도', r.lungeStepLengthAnalysis.stepScore, DEPTH_GRADE_LABEL[r.lungeStepLengthAnalysis.stepGrade], r.lungeStepLengthAnalysis.narrative]);
  const analysis = axes.length
    ? axes.map(([title, score, grade, lines]) => `<h2>${esc(title)}</h2><p><b>${score}점 · ${esc(grade)}</b></p>${
        title === '스쿼트 깊이 정확도' && r.squatDepthAnalysis?.targetKneeDeg != null
          ? `<p>목표: 무릎 ${Math.round(r.squatDepthAnalysis.targetKneeDeg)}° 이하까지 앉기 (시범 동작 깊이 기준, 1° 얕을 때마다 4점 감점)</p>` : ''
      }${lines.map((l) => `<p>${esc(l)}</p>`).join('')}`).join('')
    : '';
  const feedback = fb && fb.totalCount > 0
    ? `<h2>자세 교정 알림 · 총 ${fb.totalCount}회</h2><table><tr><th>종류</th><th>횟수</th><th>평균 · 최저 싱크로율</th></tr>${fb.byType
        .map((b) => `<tr><td>${esc(FEEDBACK_TYPE_LABEL[b.feedbackType] ?? b.feedbackType)}</td><td>${b.count}회</td><td class="n">${Number(b.avgSyncRate).toFixed(1)}% · ${Number(b.minSyncRate).toFixed(1)}%</td></tr>`)
        .join('')}</table>`
    : '';
  const worst = r.worstSection
    ? `<h2>Worst 구간</h2><p><b>${esc(r.worstSection.exerciseName)} — ${esc(r.worstSection.timeStamp)}</b><br>${esc(r.worstSection.reason)}</p>`
    : '';
  const ai = r.aiSafetyReport ? `<h2>AI 안전 리포트</h2><p>${esc(r.aiSafetyReport)}</p>` : '';
  const sync = r.scoreAvailable === false ? '—' : `${r.avgSyncRate}%`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,'Malgun Gothic','Apple SD Gothic Neo',sans-serif;color:#1b1f17;padding:28px;font-size:13px}
h1{font-size:22px;margin:0}.date{color:#5a6152;margin:4px 0 20px}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:8px}
.card{border:1px solid #dadfd1;border-radius:8px;padding:12px;text-align:center}.card b{display:block;font-size:20px}.card span{color:#5a6152;font-size:11px}
h2{font-size:15px;margin:22px 0 8px;border-bottom:2px solid #1b1f17;padding-bottom:4px}
table{width:100%;border-collapse:collapse}td,th{padding:6px 4px;border-bottom:1px solid #e3e6dc;text-align:left}th{color:#5a6152;font-size:11px}
.n{text-align:right;font-variant-numeric:tabular-nums}tr.worst td{background:#fbe9e9}tr.rejected td{color:#8a9081}
.foot{margin-top:28px;color:#8a9081;font-size:10px}
</style></head><body>
<h1>ShadowFit 운동 보고서</h1><div class="date">${esc(formatDate(r.startTime))}</div>
<div class="grid">
<div class="card"><b>${sync}</b><span>평균 싱크로율</span></div>
<div class="card"><b>${r.totalReps}</b><span>${(r.rejectedReps ?? 0) > 0 ? `인정 횟수 · 미인정 ${r.rejectedReps}` : '총 운동 횟수'}</span></div>
<div class="card"><b>${r.workoutMinutes}분</b><span>운동 시간</span></div>
<div class="card"><b>${r.caloriesBurned != null ? Math.round(r.caloriesBurned) : '—'}</b><span>${r.caloriesBurned != null ? '소모 칼로리(kcal, 추정)' : '칼로리 · 체중 필요'}</span></div>
</div>
${rejectedSummary(r) ? `<p>${esc(rejectedSummary(r)!)}</p>` : ''}
<h2>종목별 싱크로율</h2><table><tr><th>종목</th><th>세트</th><th>싱크로율</th></tr>${rows}</table>
${sets}${analysis}${reps}${feedback}${worst}${ai}
<div class="foot">세션 #${r.sessionId} · AI 서버가 분석한 rep 기록(pose_data)에서 백엔드가 집계한 값</div>
</body></html>`;
}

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
      router.replace('/(tabs)' as any);
    }
  };

  const [report, setReport] = useState<SessionReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // 다시 시도해 볼 만한 실패인가 — 네트워크·서버 오류는 true, «찾을 수 없음»(404 를 끝까지 받음)·잘못된 주소는 false.
  const [errorRetryable, setErrorRetryable] = useState(false);
  // 값이 바뀌면 아래 불러오기 효과가 처음부터 다시 돈다(다시 시도 버튼·연결 복귀).
  const [reloadKey, setReloadKey] = useState(0);
  // 리포트가 아직 만들어지는 중(404 를 받아 다시 묻는 중)
  const [pending, setPending] = useState(false);
  // 자세 교정 이벤트 집계 (backend SessionFeedbackController)
  const [feedbackSummary, setFeedbackSummary] = useState<SessionFeedbackSummary | null>(null);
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
              bumpRecordsVersion(); // 홈이 돌아오면 일별 목록을 다시 받게 알린다
              handleBack();
            } catch (e: any) {
              const status = e?.response?.status;
              if (status === 404) {
                // 이미 지워졌거나 내 기록이 아니다 — 남겨 둘 이유가 없으니 목록으로 보낸다.
                bumpRecordsVersion();
                Alert.alert('이미 삭제된 기록이에요', '목록을 새로 불러올게요.', [{ text: '확인', onPress: handleBack }]);
              } else if (status === 409) {
                Alert.alert('삭제할 수 없어요', '아직 진행 중인 운동이에요. 운동을 끝낸 뒤에 삭제할 수 있어요.');
              } else {
                Alert.alert('삭제 실패', e?.response?.data?.message ?? '기록을 삭제하지 못했어요. 잠시 후 다시 시도해주세요.');
              }
            } finally {
              setDeleting(false);
            }
          },
        },
      ],
    );
  };

  useEffect(() => {
    if (!Number.isFinite(sessionId)) {
      setError('잘못된 보고서 주소예요.');
      setLoading(false);
      return;
    }
    // 수치는 전부 백엔드 GET /reports/session/{id} — AI 서버가 rep 마다 저장한 pose_data 를 백엔드가 집계한 값이다.
    //
    // 운동 화면은 «종료» 직후 여기로 온다. 그런데 리포트는 종료 → (아웃박스) AI 중지 → AI 완료 콜백 뒤에야 생기는
    // **비동기** 결과라, 첫 조회는 404(R001)가 정상이다(실측: 종료 요청 0.3초 뒤 조회 → 404, 그 1초 뒤 생성).
    // 그래서 404 는 «아직» 으로 보고 잠시 간격을 두고 다시 묻는다. 끝까지 없을 때만 «찾을 수 없어요».
    let cancelled = false;
    const RETRY_DELAY_MS = 1500;
    const MAX_ATTEMPTS = 12; // ≈ 18초
    const load = async (attempt: number) => {
      try {
        const res = await reportService.getSessionReport(sessionId);
        if (cancelled) return;
        setReport(res.data);
        setPending(false);
        setLoading(false);
      } catch (e: any) {
        if (cancelled) return;
        const status = e?.response?.status;
        if (status === 404 && attempt < MAX_ATTEMPTS) {
          setPending(true);
          setTimeout(() => load(attempt + 1), RETRY_DELAY_MS);
          return;
        }
        devWarn('[session-report] status=', status);
        setPending(false);
        setErrorRetryable(status !== 404);
        setError(status === 404 ? '보고서를 찾을 수 없어요. 잠시 후 홈에서 다시 열어주세요.' : '보고서를 불러오지 못했어요. 네트워크를 확인해주세요.');
        setLoading(false);
      }
    };
    load(1);
    exercisesService
      .getSessionFeedbackSummary(sessionId)
      .then((res) => setFeedbackSummary(res.data))
      .catch((e) => {
        devWarn('[feedback-summary] status=', e?.response?.status);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, reloadKey]);

  const retryLoad = useCallback(() => {
    setError(null);
    setErrorRetryable(false);
    setLoading(true);
    setReloadKey((k) => k + 1);
  }, []);
  useReloadOnReconnect(!!error && errorRetryable, retryLoad);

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
    } catch (e: any) {
      Alert.alert('다운로드 실패', e?.message ?? '보고서를 PDF 로 만들지 못했어요.');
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
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={handleBack}>
            <ChevronLeft size={20} color={COLORS.text} strokeWidth={2} />
          </TouchableOpacity>
          <Text style={styles.title}>운동 보고서</Text>
          <View style={{ width: 18 }} />
        </View>
        {loading ? (
          <View style={{ alignItems: 'center', marginTop: SPACING.xxxl, gap: SPACING.md }}>
            <ActivityIndicator color={COLORS.primary} />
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

  const worstRep = report.worstSection
    ? report.repTrend.find((r) => r.repNumber === report.worstSection?.repNumber)
    : undefined;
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
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={handleBack}>
            <ChevronLeft size={20} color={COLORS.text} strokeWidth={2} />
          </TouchableOpacity>
          <View style={{ alignItems: 'center' }}>
            <Text style={styles.title}>운동 보고서</Text>
            <Text style={styles.date}>{formatDate(report.startTime)}</Text>
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={downloading ? '보고서 내려받는 중' : '보고서 내려받기'} accessibilityState={{ busy: downloading, disabled: downloading }} onPress={handleDownload} disabled={downloading} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            {downloading ? (
              <ActivityIndicator size="small" color={COLORS.primary} />
            ) : (
              <Download size={18} color={COLORS.textSecondary} strokeWidth={2} />
            )}
          </TouchableOpacity>
        </View>

        {/* 요약 카드 */}
        <View style={styles.summaryGrid}>
          <SummaryCard Icon={Target} value={hasScore ? `${report.avgSyncRate}%` : '—'} label={hasScore ? '평균 싱크로율' : '싱크로율 미측정'} highlight />
          <SummaryCard Icon={TrendingUp} value={String(report.totalReps)} label={rejected > 0 ? `인정 횟수 · 미인정 ${rejected}` : '총 운동 횟수'} />
          <SummaryCard Icon={Timer} value={`${report.workoutMinutes}분`} label="운동 시간" />
          <SummaryCard Icon={Flame} value={report.caloriesBurned != null ? `${Math.round(report.caloriesBurned)}` : '—'}
            label={report.caloriesBurned != null ? '소모 칼로리(kcal)' : '칼로리 · 체중 필요'} />
        </View>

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
            <Delta label="싱크로율" value={report.comparisonWithPrevious.syncRateDiff} unit="%p" />
            <Delta label="운동 시간" value={report.comparisonWithPrevious.workoutMinutesDiff} unit="분" />
            <Delta label="칼로리" value={report.comparisonWithPrevious.caloriesDiff} unit="" />
          </View>
        )}

        {/* 공유 · 3D 비교 */}
        <View style={[styles.section, { gap: SPACING.sm }]}>
          {canCompare && (
            <Button
              title="내 동작 3D 비교"
              icon={<Box size={18} color={COLORS.primaryText} strokeWidth={2.25} />}
              onPress={() => router.push(`/compare/${report.sessionId}` as any)}
            />
          )}
          <Button
            title="모임 피드에 공유하기"
            variant="outline"
            icon={<Share2 size={18} color={COLORS.primary} strokeWidth={2.25} />}
            onPress={() => setShareOpen(true)}
          />
        </View>

        {/* 오늘의 코칭 — 싱크로율·깊이·보폭 중 가장 먼저 고칠 한 가지 (축 점수가 없으면 아무것도 안 그린다) */}
        <View style={styles.section}>
          <CoachingSummary report={report} />
        </View>

        {/* 자세 채점 축 — 백엔드 계산기가 채점한 종목에만 있다 */}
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

        {/* 종목별 싱크로율 */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{hasScore ? '종목별 싱크로율' : '운동 내역'}</Text>
          {report.syncRateDetails.map((ex) => (
            <View key={ex.exerciseId} style={styles.exerciseRow}>
              <View style={styles.exerciseInfo}>
                <Text style={styles.exerciseName}>{ex.name}</Text>
                <Text style={styles.exerciseSets}>{ex.setInfo}</Text>
              </View>
              {hasScore && (
                <Text style={[styles.exerciseSync, { color: getSyncColor(ex.syncRate) }]}>
                  {Math.round(ex.syncRate)}%
                </Text>
              )}
            </View>
          ))}
          {hasScore && report.sets.filter((s) => s.avgSyncRate != null).map((s) => (
            <View key={`set-${s.setNo}`} style={styles.barRow}>
              <Text style={styles.barLabel}>{s.setNo}세트 · {s.reps}회</Text>
              <View style={styles.barBg}>
                <View style={[styles.barFill, { width: `${Math.min(100, s.avgSyncRate!)}%`, backgroundColor: getSyncColor(s.avgSyncRate!) }]} />
              </View>
              <Text style={[styles.barValue, { color: getSyncColor(s.avgSyncRate!) }]}>{Math.round(s.avgSyncRate!)}%</Text>
            </View>
          ))}
        </View>

        {/* 회차별 추이 */}
        {hasScore && report.repTrend.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>회차별 싱크로율</Text>
            <View style={styles.trend}>
              {report.repTrend.map((p) => {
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
                      {counted ? p.repNumber : '✕'}
                    </Text>
                  </View>
                );
              })}
            </View>
            {worstRep && (
              <Text style={styles.trendNote}>
                흰 테두리 = 가장 낮았던 {worstRep.repNumber}회차({Math.round(worstRep.syncRate)}%) · 색은 정석 {thresholds.good}% / 위험 {thresholds.warn}% 기준
              </Text>
            )}
            {rejected > 0 && (
              <Text style={styles.trendNote}>회색 ✕ = 미인정 시도 — 횟수엔 안 들어가고 점수엔 들어가요</Text>
            )}
          </View>
        )}

        {/* 자세 교정 집계 - 백엔드 SessionFeedbackSummary */}
        {feedbackSummary && feedbackSummary.totalCount > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionTitleRow}>
              <AlertTriangle size={18} color={COLORS.warning} strokeWidth={2} />
              <Text style={styles.sectionTitle}>
                자세 교정 알림 · 총 {feedbackSummary.totalCount}회
              </Text>
            </View>
            {feedbackSummary.byType.map((bucket) => (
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
              sessionId={report.sessionId}
              totalCount={feedbackSummary.totalCount}
              hasScore={hasScore}
            />
          </View>
        )}

        {/* Worst 구간 */}
        {report.worstSection && (
          <View style={styles.section}>
            <View style={styles.sectionTitleRow}>
              <AlertTriangle size={18} color={COLORS.warning} strokeWidth={2} />
              <Text style={styles.sectionTitle}>Worst 구간</Text>
            </View>
            <View style={styles.worstCard}>
              <View style={styles.worstHeader}>
                <AlertTriangle size={16} color={COLORS.warning} strokeWidth={2} />
                <Text style={styles.worstTitle}>
                  {report.worstSection.exerciseName} — {report.worstSection.timeStamp}
                </Text>
              </View>
              <Text style={styles.worstDesc}>{report.worstSection.reason}</Text>
              {!!report.worstSection.jointCoordinates && (
                <View style={{ marginTop: SPACING.md }}>
                  <PoseSnapshot jointCoordinates={report.worstSection.jointCoordinates} />
                </View>
              )}
            </View>
          </View>
        )}

        {/* AI 안전 리포트 */}
        {!!report.aiSafetyReport && (
          <View style={styles.section}>
            <View style={styles.sectionTitleRow}>
              <Sparkles size={18} color={COLORS.primary} strokeWidth={2} />
              <Text style={styles.sectionTitle}>AI 안전 리포트</Text>
            </View>
            <View style={styles.aiCard}>
              <Text style={styles.aiText}>{report.aiSafetyReport}</Text>
            </View>
          </View>
        )}

        {/* 기록 삭제 — 눈에 덜 띄게 맨 아래. 되돌릴 수 없는 동작이라 확인창을 거친다 */}
        <TouchableOpacity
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
        visible={shareOpen}
        sessionId={report.sessionId}
        defaultCaption={defaultCaption}
        onClose={() => setShareOpen(false)}
      />
    </SafeAreaView>
  );
}

function SummaryCard({ Icon, value, label, highlight }: {
  Icon: LucideIcon;
  value: string;
  label: string;
  highlight?: boolean;
}) {
  return (
    <View style={[styles.summaryCard, highlight && styles.summaryCardPrimary]}>
      <Icon
        size={20}
        color={highlight ? COLORS.primary : COLORS.textSecondary}
        strokeWidth={2}
      />
      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

function Delta({ label, value, unit }: { label: string; value: number | null; unit: string }) {
  if (value == null) {
    return (
      <View style={styles.delta}>
        <Text style={styles.deltaLabel}>지난번 대비 {label}</Text>
        <Text style={[styles.deltaValue, { color: COLORS.textSecondary }]}>—</Text>
      </View>
    );
  }
  const color = value > 0 ? COLORS.primary : value < 0 ? COLORS.error : COLORS.textSecondary;
  const shown = Number.isInteger(value) ? value : Math.round(value * 10) / 10;
  return (
    <View style={styles.delta}>
      <Text style={styles.deltaLabel}>지난번 대비 {label}</Text>
      <Text style={[styles.deltaValue, { color }]}>{shown > 0 ? '+' : ''}{shown}{unit}</Text>
    </View>
  );
}

/**
 * «미인정 2회 — 바닥 자세 미확인 2회. …» 한 줄. 미인정이 없으면 null.
 * 인정 기준(무릎 115° 이하 + 바닥 자세가 두 번 연속 찍힘)을 같이 알려줘서 «왜 안 셌지?» 에 답한다.
 */
function rejectedSummary(r: SessionReportResponse): string | null {
  const n = r.rejectedReps ?? 0;
  if (n <= 0) return null;
  const parts = Object.entries(r.rejectedRepsByReason ?? {})
    .filter(([, c]) => (c ?? 0) > 0)
    .map(([k, c]) => `${REJECT_REASON_LABEL[k as RejectReason] ?? k} ${c}회`);
  const why = r.rejectedRepsByReason?.SPLIT_STANCE
    ? '두 발을 나란히 두고, 충분히 앉아 바닥에서 잠깐 멈췄다 일어나야 1회로 세요.'
    : '충분히 앉아 바닥에서 잠깐 멈췄다 일어나야 1회로 세요.';
  return `미인정 ${n}회${parts.length ? ` — ${parts.join(' · ')}` : ''}. 횟수에는 넣지 않았지만 점수에는 반영했어요. ${why}`;
}

// 축 점수 색 — 백엔드 gradeOf 컷오프와 맞춘다: 75 이상(좋아요·매우 정확) 라임 · 60~74(양호) 주황 · 60 미만 빨강.
// 예전엔 점수와 상관없이 라임이라 64점 «양호해요» 도 만점처럼 보였다.
function axisColor(score: number): string {
  if (score >= 75) return COLORS.primary;
  if (score >= 60) return COLORS.warning;
  return COLORS.error;
}

/** 자세 채점 축 카드 — 점수 + 등급 배지 + 회차별 코멘트 */
function AxisCard({ title, score, grade, lines, sub }: { title: string; score: number; grade: string; lines: string[]; sub?: string }) {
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


const styles = StyleSheet.create({
  errorText: { color: COLORS.textSecondary, textAlign: 'center', marginTop: SPACING.xxxl, fontSize: FONT_SIZE.md },
  zeroNote: { color: COLORS.textMuted, fontSize: FONT_SIZE.sm, paddingHorizontal: SPACING.xxl, marginTop: SPACING.md, lineHeight: 20 },
  compareRow: { flexDirection: 'row', gap: SPACING.sm, paddingHorizontal: SPACING.xxl, marginTop: SPACING.md },
  delta: { flex: 1, backgroundColor: COLORS.card, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.cardBorder, padding: SPACING.md, alignItems: 'center' },
  deltaLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  deltaValue: { fontSize: FONT_SIZE.lg, fontWeight: '800', marginTop: 2 },
  trend: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 120, backgroundColor: COLORS.card, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.cardBorder, padding: SPACING.md },
  trendCol: { flex: 1, alignItems: 'center', height: '100%', maxWidth: 28 },
  trendTrack: { flex: 1, width: '100%', justifyContent: 'flex-end' },
  trendBar: { width: '100%', borderRadius: 3 },
  trendLabel: { fontSize: 10, color: COLORS.textMuted, marginTop: 4 },
  trendBarWorst: { borderWidth: 2, borderColor: COLORS.text },
  trendLabelWorst: { color: COLORS.text, fontWeight: '800' },
  trendLabelRejected: { color: COLORS.warning, fontWeight: '800' },
  rejectedNote: { color: COLORS.warning },
  trendNote: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: SPACING.sm },
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.xxl,
    paddingVertical: SPACING.md,
  },
  title: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.text },
  date: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },

  // Summary
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.md,
    paddingHorizontal: SPACING.xxl,
    marginTop: SPACING.md,
  },
  summaryCard: {
    width: '47%',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
    alignItems: 'center',
  },
  summaryCardPrimary: { borderColor: COLORS.primary },
  summaryValue: { fontSize: FONT_SIZE.xxl, fontWeight: '800', color: COLORS.text, marginTop: 4 },
  summaryLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 4 },

  // Section
  section: { paddingHorizontal: SPACING.xxl, marginTop: SPACING.xxl },
  deleteBtn: { alignSelf: 'center', marginTop: SPACING.xxl, paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg },
  deleteText: { color: COLORS.error, fontSize: FONT_SIZE.sm, fontWeight: '600' },
  sectionTitle: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.md },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },

  // 자세 채점 축
  axisCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
  },
  axisScoreRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginBottom: SPACING.sm },
  axisScore: { color: COLORS.primary, fontSize: 32, fontWeight: '800' },
  axisGradeBadge: { paddingHorizontal: SPACING.md, paddingVertical: 4, borderRadius: RADIUS.md, backgroundColor: COLORS.primaryDim },
  axisGradeText: { color: COLORS.primary, fontWeight: '700', fontSize: FONT_SIZE.sm },
  axisSub: { color: COLORS.textSecondary, fontSize: FONT_SIZE.sm, lineHeight: 20, marginBottom: 4 },
  axisLine: { color: COLORS.text, fontSize: FONT_SIZE.sm, lineHeight: 21, marginTop: 3 },

  // Exercise rows
  exerciseRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
    marginBottom: SPACING.sm,
  },
  exerciseInfo: { flex: 1 },
  exerciseName: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text },
  exerciseSets: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, marginTop: 2 },
  exerciseSync: { fontSize: FONT_SIZE.xl, fontWeight: '800' },

  // Bar gauge
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.md,
    gap: SPACING.sm,
  },
  barLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, width: 80 },
  barBg: { flex: 1, height: 8, backgroundColor: COLORS.surfaceLight, borderRadius: 4 },
  barFill: { height: 8, borderRadius: 4 },
  barValue: { fontSize: FONT_SIZE.sm, fontWeight: '700', width: 40, textAlign: 'right' },

  // 자세 교정 집계
  feedbackBucket: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
    marginBottom: SPACING.sm,
  },
  feedbackBucketHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  feedbackBucketLabel: {
    fontSize: FONT_SIZE.md,
    fontWeight: '700',
    color: COLORS.text,
  },
  feedbackBucketCount: {
    fontSize: FONT_SIZE.md,
    fontWeight: '800',
    color: COLORS.warning,
  },
  feedbackBucketStat: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
  },

  // Worst
  worstCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
  },
  worstHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.sm },
  worstTitle: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text },
  worstDesc: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary },

  // AI Report
  aiCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
  },
  aiText: { fontSize: FONT_SIZE.md, color: COLORS.text, lineHeight: 24 },
});
