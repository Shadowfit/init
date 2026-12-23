import { useEffect, useMemo, useRef, useState } from 'react';
import type { AiFeedbackType, LungeProgress, PoseSkipReason, SquatProgress } from '@/types/pose';
import type { VisibilityCause } from '@/lib/visibilityCause';

export type CoachingNotice = { message: string; success: boolean };

/**
 * 운동 중 AI 응답으로 바뀌는 화면 상태 — 횟수·싱크로율·준비 배너 입력·토스트.
 *
 * 값은 좌표 루프(usePoseFrameStream)가 쓰고 화면이 읽는다. 세션 시작·이어하기·종료(useWorkoutSession)도
 * 일부를 바꾼다. 그래서 바꾸는 함수들을 {@link LiveAnalysisActions} 한 묶음으로 내보낸다 — useMemo 로
 * 고정돼 있어 effect 의존성에 넣어도 effect 가 다시 돌지 않는다.
 */
export function useLiveAnalysis() {
  const [lunge, setLunge] = useState<LungeProgress | null>(null);
  // 운동 시작 전/중 «지금 뭘 해야 하는지» 배너용 상태 (ReadinessBanner)
  const [squat, setSquat] = useState<SquatProgress | null>(null);
  const [lastSkip, setLastSkip] = useState<PoseSkipReason | null>(null);
  // LOW_VISIBILITY 일 때 «화면 밖» 인지 «흐릿함(어두움·가림)» 인지(#596, lib/visibilityCause.ts). 다른 스킵이면 의미 없다
  const [visibilityCause, setVisibilityCause] = useState<VisibilityCause | null>(null);
  const [gotResponse, setGotResponse] = useState(false);
  const [aiError, setAiError] = useState(false);
  // 가장 최근 프레임을 카메라에서 가져오지 못했는가 — ReadinessBanner 가 «카메라 영상을 가져오지 못했어요» 로 보여 준다.
  // (예전 captureMessage 문구는 88603bb2(2026-10-20)에서 표시가 배너로 옮겨진 뒤 읽히지 않고 남아 있었다.)
  const [cameraFailed, setCameraFailed] = useState(false);
  const [syncRate, setSyncRate] = useState(0);
  // AI 응답 — 최근 자세 결함 라벨 (시각 표시용)
  const [lastFeedback, setLastFeedback] = useState<AiFeedbackType | null>(null);
  const [coachingNotice, setCoachingNotice] = useState<CoachingNotice | null>(null);
  // AI 응답 — 누적 횟수
  const [repCount, setRepCount] = useState(0);
  // 미인정 시도 수(2026-10-21) — 내려갔다 올라왔지만 1회로 인정되지 않은 시도. 사용자가 «왜 안 세지?» 를 알 수 있게 보여준다
  const [rejectedCount, setRejectedCount] = useState(0);
  // 횟수가 올라간 순간 화면 중앙에 잠깐 띄우는 «✓ N회»
  const [repFlash, setRepFlash] = useState<number | null>(null);

  // useState 의 setter 는 렌더마다 같은 함수라 이 묶음도 한 번만 만든다.
  const actions = useMemo(() => ({
    setLunge, setSquat, setLastSkip, setVisibilityCause, setGotResponse, setAiError, setCameraFailed,
    setSyncRate, setLastFeedback, setCoachingNotice, setRepCount, setRejectedCount,
    /** 운동이 끝났을 때 — 참고 유사도, 알림, 횟수, 배너 입력을 모두 처음으로 */
    resetAll: () => {
      setSyncRate(0);
      setLastFeedback(null);
      setCoachingNotice(null);
      setRepCount(0);
      setRejectedCount(0);
      setLunge(null);
      setCameraFailed(false);
      setSquat(null);
      setLastSkip(null);
      setVisibilityCause(null);
      setGotResponse(false);
      setAiError(false);
      setRepFlash(null);
    },
  }), []);

  // 횟수가 올라가면 «✓ N회» 를 1.2초 띄운다 — 폰 화면만 봐도 방금 인식된 걸 알 수 있게.
  const previousRepCount = useRef(0);
  useEffect(() => {
    if (repCount > previousRepCount.current) {
      setRepFlash(repCount);
      const timer = setTimeout(() => setRepFlash(null), 1200);
      previousRepCount.current = repCount;
      return () => clearTimeout(timer);
    }
    previousRepCount.current = repCount;
  }, [repCount]);

  // 자세 결함 토스트 — 4초 후 자동 사라짐
  useEffect(() => {
    if (!lastFeedback) return;
    const t = setTimeout(() => setLastFeedback(null), 4000);
    return () => clearTimeout(t);
  }, [lastFeedback]);

  useEffect(() => {
    if (!coachingNotice) return;
    const t = setTimeout(() => setCoachingNotice(null), 4000);
    return () => clearTimeout(t);
  }, [coachingNotice]);

  return {
    lunge, squat, lastSkip, visibilityCause, gotResponse, aiError, cameraFailed, syncRate,
    lastFeedback, coachingNotice, repCount, rejectedCount, repFlash,
    actions,
  };
}

export type LiveAnalysisActions = ReturnType<typeof useLiveAnalysis>['actions'];
