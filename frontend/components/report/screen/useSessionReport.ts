import { useCallback, useEffect, useState } from 'react';
import { devWarn } from '@/utils/devLog';
import { useReloadOnReconnect } from '@/utils/network';
import { exercisesService } from '@/services/exercisesService';
import { reportService } from '@/services/reportService';
import type { SessionFeedbackSummary } from '@/types/feedback';
import type { SessionReportResponse } from '@/types/report';

/**
 * 리포트와 자세 교정 집계를 불러온다. 리포트가 아직 만들어지는 중(404)이면 잠시 간격을 두고 다시 묻고,
 * 네트워크·서버 오류는 «다시 시도» 와 연결 복귀 때 처음부터 다시 부른다.
 */
export function useSessionReport(sessionId: number) {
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

  return { report, loading, error, errorRetryable, pending, feedbackSummary, retryLoad };
}
