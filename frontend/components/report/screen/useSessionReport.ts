import { useFocusQuery } from '@/lib/useFocusQuery';
import { queryKeys, STALE } from '@/lib/queryClient';
import { exercisesService } from '@/services/exercisesService';
import { reportService } from '@/services/reportService';
import { errorShape } from '@/utils/apiError';

const RETRY_DELAY_MS = 1500;
const MAX_ATTEMPTS = 12; // ≈ 18초
const isNotReady = (e: unknown) => errorShape(e).response?.status === 404;

/**
 * 리포트와 자세 교정 집계를 불러온다. 리포트가 아직 만들어지는 중(404)이면 잠시 간격을 두고 다시 묻고,
 * 네트워크·서버 오류와 끝까지 404 인 경우는 «다시 시도» 로 처음부터 다시 부른다.
 *
 * 수치는 전부 백엔드 GET /reports/session/{id} — AI 서버가 rep 마다 저장한 pose_data 를 백엔드가 집계한 값이다.
 *
 * 운동 화면은 «종료» 직후 여기로 온다. 그런데 리포트는 종료 → (아웃박스) AI 중지 → AI 완료 콜백 뒤에야 생기는
 * **비동기** 결과라, 첫 조회는 404(R001)가 정상이다(실측: 종료 요청 0.3초 뒤 조회 → 404, 그 1초 뒤 생성).
 * 그래서 404 는 «아직» 으로 보고 잠시 간격을 두고 다시 묻는다. 끝까지 없을 때만 «찾을 수 없어요».
 */
export function useSessionReport(sessionId: number) {
  const valid = Number.isFinite(sessionId);
  const report = useFocusQuery({
    queryKey: queryKeys.sessionReport(sessionId),
    queryFn: () => reportService.getSessionReport(sessionId).then((res) => res.data),
    enabled: valid,
    // 만들어진 리포트는 거의 안 바뀐다(판정 색 기준을 관리자가 바꾸는 정도). 404 는 값이 없어 계속 낡은 것이다.
    staleTime: STALE.profile,
    retry: (failures, e) => isNotReady(e) && failures < MAX_ATTEMPTS - 1,
    retryDelay: RETRY_DELAY_MS,
  });
  // 자세 교정 이벤트 집계 (backend SessionFeedbackController). 실패하면 그 칸만 비운다.
  const feedback = useFocusQuery({
    queryKey: queryKeys.sessionFeedback(sessionId),
    queryFn: () => exercisesService.getSessionFeedbackSummary(sessionId).then((res) => res.data),
    enabled: valid,
    // 운동 직후에는 늦게 닿는 교정 이벤트가 있을 수 있어 짧게.
    staleTime: STALE.records,
  });

  // 이미 받은 리포트가 있으면 다시 받기가 실패해도 그대로 보여 준다.
  const failed = report.failed && !report.data;
  const notFound = failed && isNotReady(report.error);
  let error: string | null = null;
  if (!valid) error = '잘못된 보고서 주소예요.';
  else if (notFound) error = '보고서를 아직 찾을 수 없어요. 잠시 후 다시 시도해주세요.';
  else if (failed) error = '보고서를 불러오지 못했어요. 네트워크를 확인해주세요.';

  return {
    report: report.data ?? null,
    loading: report.loading,
    error,
    /** 다시 시도해 볼 만한 실패인가 — 주소가 잘못된 경우만 빼고 모두. 404 도 리포트가 늦게 만들어진 것일 수 있다 */
    errorRetryable: failed,
    /** 리포트가 아직 만들어지는 중(404 를 받아 다시 묻는 중) */
    pending: report.loading && report.failureCount > 0,
    feedbackSummary: feedback.data ?? null,
    retryLoad: report.reload,
  };
}
