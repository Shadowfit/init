import { abandonAttempt, trackEvent } from '@/lib/appEvents';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, type AppStateStatus } from 'react-native';
import { useFocusEffect, type useRouter } from 'expo-router';
import { Alert } from '@/utils/alert';
import { devError } from '@/utils/devLog';
import { invalidateRecords } from '@/utils/recordsVersion';
import { WORKOUT_OFFLINE_PROMPT_MS } from '@/utils/offline';
import { exercisesService } from '@/services/exercisesService';
import { queryClient, queryKeys, STALE } from '@/lib/queryClient';
import { aiConfigError } from '@/services/aiService';
import { frameCounts } from '@/lib/devicePose/frameCounts';
import { motionRecorder } from '@/lib/motion/recorder';
import { DEFAULT_SYNC_THRESHOLDS, syncThresholdsFrom, type SyncThresholds } from '@/constants/sync';
import { setPlanFrom, type SetPlan } from '@/utils/workoutSets';
import type { FeedbackTemplate } from '@/types/feedback';
import { exerciseTypeOf, loadExerciseCatalog } from './exerciseType';
import type { LiveAnalysisActions } from './useLiveAnalysis';
import type { WorkoutNotice } from '@/components/exercise/WorkoutNoticeCard';
import { ensureHealthNoticeAcknowledged } from '@/lib/healthNotice';
import { clearPendingEnd, endRetryDelay, loadPendingEnd, savePendingEnd } from '@/lib/pendingEnd';
import { isTransientFailure } from '@/services/transientFailure';
import { useAuthStore } from '@/stores/authStore';
import { errorShape } from '@/utils/apiError';

/** 세션을 열 때 고른 입력 방식. 화면이 매 렌더 최신 값을 넣고, 시작 순간의 값을 이 훅이 붙잡는다. */
export type StartInput = { device: boolean };

type Args<I extends StartInput> = {
  exerciseId: number;
  setExerciseId: (id: number) => void;
  live: LiveAnalysisActions;
  offline: boolean;
  router: ReturnType<typeof useRouter>;
  /** 시작 전에 고른 목표 세트 수. null 이면 정하지 않음 */
  targetSets?: number | null;
  /** 세트당 목표 횟수(루틴 카드). 없으면 서버가 추천으로 정한다. */
  targetReps?: number | null;
  /** 루틴 중인가 — 끝내도 리포트로 가지 않고, 앞 운동이 정리되는 중이면 기다렸다 시작한다. */
  inRoutine?: boolean;
  onSessionStarted?: (sessionId: number) => void;
  onSessionFinished?: (sessionId: number) => void;
  /** 지금 시작하면 쓸 입력 방식(화면이 매 렌더 갱신). 시작 요청에 실어 AI 가 좌표 세션엔 검출기 자리를 안 잡게 한다. */
  startInputRef?: { current: I | null };
};

/**
 * 종료 요청을 다시 보내면 될 실패인가 — 답이 없거나 5xx, 또는 로그인이 살아 있는데 받은 401.
 * 뒤의 401 은 토큰 재발급이 망 때문에 못 끝난 것이다(api.ts «unavailable»). 정말 끝난 로그인이면 그 전에 로그아웃돼 있다.
 */
const canResendEnd = (e: unknown): boolean =>
  isTransientFailure(e) || (errorShape(e).response?.status === 401 && useAuthStore.getState().isAuthenticated);

/** 앞 운동 정리를 기다리는 간격과 횟수(합 30초). Claude 선택(사용자 미확정). */
const PREVIOUS_WAIT_MS = 2000;
const PREVIOUS_WAIT_TRIES = 15;

/**
 * 루틴에서 다음 운동 시작 — 서버는 앞 세션의 분석 결과가 올 때까지 «진행 중» 으로 보고 새 시작을 거절한다(409 W005).
 * 진행 중 세션이 «이미 끝낸 것»(endTime 있음)일 때만 기다린다. 아니면 그대로 던져 이어하기 흐름이 받는다.
 */
async function startAfterPrevious<T>(start: () => Promise<T>, onWait: () => void): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await start();
    } catch (caught) {
      const e = errorShape(caught);
      if (attempt >= PREVIOUS_WAIT_TRIES || e.response?.status !== 409 || e.response?.data?.code !== 'W005') throw caught;
      const active = await exercisesService.getActiveSession();
      if (active.status !== 204 && active.data?.sessionId != null && active.data.endTime == null) throw caught;
      onWait();
      await new Promise((resolve) => setTimeout(resolve, PREVIOUS_WAIT_MS));
    }
  }
}

/**
 * 운동 세션의 수명 — 시작·종료, 이어하기(#59), 뒤로가기 확인, 앱 전경/배경·화면 포커스, 운동 중 연결 끊김 안내.
 *
 * 저절로 뜨는 안내는 알림창이 아니라 notice 로 화면 안에 보인다(#1494) — 폰에서 떨어져 있으면 알림창을 닫을 수 없다.
 * 알림창은 사용자가 방금 누른 것에 답을 받아야 할 때만 쓴다.
 *
 * 백엔드 세션 (POST /exercises/sessions → PATCH /sessions/{id}/end). 세션 비밀값(sessionNonce)과
 * AI 워커 인덱스는 화면 상태로만 들고 저장소에 남기지 않는다(아래 주석).
 */
export function useWorkoutSession<I extends StartInput>({ exerciseId, setExerciseId, live, offline, router, targetSets, targetReps, inRoutine = false, onSessionStarted, onSessionFinished, startInputRef }: Args<I>) {
  // 루틴 값은 비동기 작업(종료 재전송)이 나중에 읽는다 — 늘 최신 것을 본다.
  const routineRef = useRef({ inRoutine, onSessionStarted, onSessionFinished });
  routineRef.current = { inRoutine, onSessionStarted, onSessionFinished };
  // 시작 요청에 실은 입력 방식 — 화면이 세션의 입력 방식을 고정할 때 이 값을 가져간다(takeStartedInput).
  // 시작을 기다리는 사이 화면의 «최신 값» 이 바뀌어도 서버에 밝힌 값과 실제로 쓰는 값이 갈리지 않게 한다.
  const startedInputRef = useRef<I | null>(null);
  const takeStartedInput = useCallback((): I | null => {
    const v = startedInputRef.current;
    startedInputRef.current = null;
    return v;
  }, []);
  const [isRecording, setIsRecording] = useState(false);
  // 이 종목의 판정 기준(정석·위험) — 세션 시작·재부착 응답으로 받는다. 관리자 › 운동 종목에서 정한 값.
  const [thresholds, setThresholds] = useState<SyncThresholds>(DEFAULT_SYNC_THRESHOLDS);
  // 이 세션의 세트 목표 — 시작 응답이나 이어할 세션 조회로 받는다. 세션 도중 바뀌지 않는다.
  const [setPlan, setSetPlan] = useState<SetPlan | null>(null);
  const [sessionId, setSessionId] = useState<number | null>(null);
  // 세션 소유권 비밀값 (#187). sessionId 와 **같이 살고 같이 죽는다** — 화면 상태로만 들고
  // 저장소에 남기지 않는다. 앱 프로세스가 완전히 죽으면(cold start) 이 값도 같이 잃는데,
  // 그건 GET /sessions/active + POST reattach 로 되찾는다(아래 tryResume) — 로컬에 영속시킬
  // 필요가 없다(§4, session-resume-and-ai-state.md — sessionNonce 는 재부착 응답에도 실려온다).
  const [sessionNonce, setSessionNonce] = useState<string | null>(null);
  // AI 워커 인덱스 (2026-08-26). sessionNonce 와 같은 이유로 화면 상태로만 들고 다닌다 —
  // AI 프레임(POST /pose)마다 X-AI-Worker 헤더로 실어야 nginx가 세션 시작 때와 같은
  // 워커로 고정 전달한다. 안 실으면 커널이 무작위 분산시켜 세션 상태가 없는 워커로 갈 수 있다.
  const [aiWorkerIndex, setAiWorkerIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  // 화면 안에 보이는 안내. 새로 시작하거나 이어 받으면 지운다.
  const [notice, setNotice] = useState<WorkoutNotice | null>(null);
  // 페르소나 멘트 프리로드 — 자세 결함 cue 를 음성으로 말할 문장(utils/speech.ts). 폴링 콜백이 읽으므로 ref 로 든다.
  const feedbackTemplatesRef = useRef<FeedbackTemplate[]>([]);

  // 앱 포그라운드 여부 — 백그라운드에서는 폴링만 멈춘다. 세션은 끝내지 않는다(재개로 이어간다).
  const [isForeground, setIsForeground] = useState(true);
  // 이 화면이 포커스돼 있는지 — 다른 탭으로 이동해도 화면은 마운트된 채 남으므로
  // (`_layout.tsx` 에 unmountOnBlur 없음) 별도로 추적해야 폴링을 멈출 수 있다.
  const [isScreenFocused, setIsScreenFocused] = useState(true);
  // tryResume 동시 호출 가드 — 포커스·포그라운드 전환이 거의 같이 일어나 중복 호출될 수 있다.
  const resumingRef = useRef(false);
  // 지금 운동 중인가 — 시작 요청을 기다리는 사이 이어하기가 먼저 끝났는지는 그 요청을 보낸 렌더의 isRecording 으로는 모른다.
  const recordingRef = useRef(isRecording);
  recordingRef.current = isRecording;
  // relink 동시 호출 가드 — 재부착은 멱등하지만 응답이 오기 전에 같은 요청을 겹쳐 보낼 이유는 없다.
  const relinkingRef = useRef(false);
  // 종료를 눌렀지만 서버에 아직 못 알린 세션. 값이 있는 동안 화면은 «종료 대기» 이고(프레임도 안 보낸다) 아래 효과가 다시 보낸다.
  const [endingId, setEndingId] = useState<number | null>(null);
  // 방금 시작 요청이 실패했는가 — 바로 알리지 않고 이어할 세션이 있는지부터 본다(tryResume). 답만 잃은 시작이면 세션은 만들어져 있다.
  const startFailureRef = useRef(false);
  const [startFailures, setStartFailures] = useState(0); // 값이 오르면 아래 효과가 이어할 세션을 다시 찾는다

  // ── 이어하기(#59) ────────────────────────────────────────────────────────
  // 진행 중이던 세션을 찾아 재부착한다. sessionId 를 이미 알고 있으면(같은 마운트 동안
  // 배경↔전경만 오간 경우) AI 상태는 살아있으므로 다시 물을 필요가 없다 — cold start 로
  // 이 화면 인스턴스가 세션을 모를 때만 서버에 묻는다.
  const tryResume = useCallback(async () => {
    if (sessionId != null || isRecording || busy || resumingRef.current) return;
    resumingRef.current = true;
    // 시작 실패는 «알릴 때» 읽는다 — 이 조회가 도는 사이에 시작이 실패했을 수도 있다.
    const tellStartFailed = () => {
      if (!startFailureRef.current) return;
      setNotice({ kind: 'error', title: '운동을 시작하지 못했어요', message: '서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해주세요.' });
    };
    try {
      const active = await exercisesService.getActiveSession();
      const pendingEnd = await loadPendingEnd();
      if (active.status === 204 || active.data?.sessionId == null) { // 이어할 세션 없음
        if (pendingEnd != null) void clearPendingEnd();
        tellStartFailed();
        return;
      }
      if (active.data.endTime != null) { // 이미 종료 요청됨 — 이어하기 권하면 안 됨
        if (pendingEnd != null) void clearPendingEnd();
        if (startFailureRef.current) {
          setNotice({ kind: 'error', title: '방금 끝낸 운동을 정리하고 있어요', message: '잠시 후 다시 시작해주세요.' });
        }
        return;
      }
      if (pendingEnd === active.data.sessionId) {
        // 끝내기를 눌렀는데 알리지 못한 채 앱이 꺼졌던 운동 — 이어 하지 않고 종료를 마저 보낸다.
        abandonAttempt();
        setSessionId(pendingEnd);
        setEndingId(pendingEnd);
        return;
      }

      // 앱이 분석하지 않는 종목의 세션(E7) — 이어받으면 엉뚱하게 채점되거나 AI 가 거절한다. 그렇다고 두면
      // 새 운동 시작이 «이미 진행 중인 운동 세션» (409)으로 막혀, 서버 타임아웃(10분)까지 아무것도 못 한다.
      if (exerciseTypeOf(active.data.exerciseId) == null) {
        // 푸시업은 목록을 받아야 안다. 목록을 못 받았으면 «분석하지 않는 종목» 이라고 단정하지 않는다.
        try {
          await loadExerciseCatalog();
        } catch {
          tellStartFailed();
          return;
        }
      }
      if (exerciseTypeOf(active.data.exerciseId) == null) {
        const staleId = active.data.sessionId;
        Alert.alert(
          '이어할 수 없는 운동이 진행 중이에요',
          '앱에서 분석하지 않는 종목의 운동이 진행 중으로 남아 있어요. 종료해야 새 운동을 시작할 수 있어요.',
          [
            { text: '나중에', style: 'cancel' },
            {
              text: '종료하기',
              style: 'destructive',
              onPress: () => {
                exercisesService
                  .endSession(staleId)
                  .catch(() => setNotice({ kind: 'error', title: '종료하지 못했어요', message: '잠시 후 다시 시도해주세요.' }));
              },
            },
          ],
        );
        return;
      }

      try {
        const re = await exercisesService.reattachSession(active.data.sessionId);
        const r = re.data;
        // 시작의 답만 잃었던 것이면 이번에 시작한 운동이고, 아니면 전에 하던 것이다(#1452).
        if (startFailureRef.current) trackEvent('session_started', r.sessionId);
        else abandonAttempt();
        setExerciseId(active.data.exerciseId);
        setSessionId(r.sessionId);
        setSessionNonce(r.sessionNonce);
        setAiWorkerIndex(r.aiWorkerIndex ?? null);
        setThresholds(syncThresholdsFrom(r));
        setSetPlan(setPlanFrom(active.data));
        live.setRepCount(r.restoredRepCount);
        live.setRejectedCount(r.restoredRejectedCount ?? 0);
        setIsRecording(true);
        // 감수하기로 확정된 손실(session-resume-and-ai-state.md §4-0) — r.message 는 그대로 노출해도
        // 되게 쓰인 문구다.
        setNotice(r.analyzerStateReset ? { kind: 'info', title: '운동을 이어서 해요', message: r.message } : null);
      } catch (caught) {
        const e = errorShape(caught);
        const status = e?.response?.status;
        if (status === 410) {
          setNotice({ kind: 'error', title: '이어하기 시간 초과', message: '너무 오래 지나 이어서 할 수 없어요. 새로 시작해주세요.' });
        } else if (status === 503) {
          setNotice({ kind: 'error', title: 'AI 서버에 연결하지 못했어요', message: '잠시 후 다시 시도해주세요. 진행 중이던 운동 기록은 그대로 남아 있어요.' });
        } else {
          tellStartFailed();
        }
        // 404(남의 세션/없음/이미 끝남) 는 조용히 포기 — 평소대로 "시작" 버튼을 그대로 둔다(시작을 누른 참이었으면 위에서 알린다).
      }
    } catch {
      // GET /sessions/active 실패 — 조용히 포기(연결이 돌아오면 아래 효과가 다시 부른다). 시작을 누른 참이었으면 그건 알린다.
      tellStartFailed();
    } finally {
      startFailureRef.current = false;
      resumingRef.current = false;
    }
    // setExerciseId·live 는 렌더마다 같은 값이다(useState setter, useMemo 묶음).
  }, [sessionId, isRecording, busy, setExerciseId, live]);

  // ── 운동 중 세션 되찾기 ─────────────────────────────────────────────────
  // 프레임이 «세션 없음» 을 이어서 받으면(lib/sessionLinkGrace.ts) 부른다. AI 워커가 세션 도중 죽었다 다시 뜨면
  // 새 워커에는 세션이 없고, 서버는 그걸 스스로 알 길이 없다(프레임이 서버를 안 거친다). 재부착이 DB 에서
  // 횟수·경과 시간을 되살린다. nonce·워커 번호는 같은 값이 돌아오지만(둘 다 DB 기록) 받은 대로 맞춰 둔다.
  // 실패하면 조용히 둔다 — 프레임 쪽이 다시 기다렸다 부르고, 횟수를 다 쓰면 «연결 끊김» 으로 멈춘다.
  const relink = useCallback(() => {
    const id = sessionId;
    if (id == null || relinkingRef.current) return;
    relinkingRef.current = true;
    exercisesService
      .reattachSession(id)
      .then((re) => {
        const r = re.data;
        if (r.sessionId !== id) return;
        if (r.sessionNonce) setSessionNonce(r.sessionNonce);
        if (r.aiWorkerIndex != null) setAiWorkerIndex(r.aiWorkerIndex);
        live.setRepCount(r.restoredRepCount);
        live.setRejectedCount(r.restoredRejectedCount ?? 0);
      })
      .catch((e: unknown) => devError('[session relink] status=', errorShape(e).response?.status))
      .finally(() => { relinkingRef.current = false; });
  }, [sessionId, live]);

  // 화면 포커스 — 최초 진입 + 다른 탭에서 돌아올 때. 포커스를 잃으면 폴링을 멈춘다(§2).
  useFocusEffect(
    useCallback(() => {
      setIsScreenFocused(true);
      tryResume();
      return () => setIsScreenFocused(false);
    }, [tryResume]),
  );

  // 앱 포그라운드/백그라운드 — 백그라운드 진입 시 세션은 끝내지 않고 폴링만 멈춘다.
  // 복귀 시 이 화면 인스턴스가 세션을 잃은 상태(cold start)였다면 tryResume 이 되찾는다.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      setIsForeground(next === 'active');
    });
    return () => sub.remove();
  }, []);
  // 끊긴 채 화면을 열었으면 위 조회가 실패로 끝났다 — 연결이 돌아온 때도 다시 묻는다.
  useEffect(() => {
    // 시작이 방금 실패했으면 끊긴 줄 알아도 부른다 — 그 안에서 실패를 알린다.
    if (isForeground && (!offline || startFailureRef.current)) tryResume();
  }, [isForeground, offline, tryResume, startFailures]);

  // 서버가 종료를 받은 뒤의 화면 정리.
  const finishSession = useCallback((id: number, openReport: boolean) => {
    setEndingId(null);
    setIsRecording(false);
    // 비밀값은 세션과 함께 버린다 (#187). 리포트 화면으로 넘어가면 어차피 언마운트되지만,
    // «끝난 세션의 자격증명이 메모리에 남아 있다» 를 화면 전환 타이밍에 기대지 않는다.
    setSessionNonce(null);
    setAiWorkerIndex(null);
    setSessionId(null);
    // 홈·활동 탭의 기록 조회를 낡은 것으로 만든다 — 뒤에서 늦게 닿은 종료도 다음에 열 때 목록에 나온다.
    invalidateRecords();
    routineRef.current.onSessionFinished?.(id);
    // 루틴 중에는 리포트를 루틴 끝 요약에서 연다.
    if (routineRef.current.inRoutine) return;
    // 스쿼트·런지 모두 리포트로 이동한다 — 런지도 깊이·체간·보폭 점수가 리포트에 나온다.
    if (openReport) router.replace(`/report/${id}`);
  }, [router]);

  // ── 못 알린 종료 다시 보내기 ────────────────────────────────────────────
  // 끊긴 동안은 기다리고, 연결돼 있으면 간격을 늘려 가며 닿을 때까지 보낸다. 다른 탭에 가 있어도 보내되,
  // 그때는 리포트로 끌고 가지 않는다(기록에서 볼 수 있다).
  const focusedRef = useRef(isScreenFocused);
  focusedRef.current = isScreenFocused;
  useEffect(() => {
    if (endingId == null || offline || !isForeground) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const attempt = async (n: number) => {
      try {
        await exercisesService.endSession(endingId);
      } catch (caught) {
        const e = errorShape(caught);
        if (stopped) return;
        if (canResendEnd(e)) {
          timer = setTimeout(() => { void attempt(n + 1); }, endRetryDelay(n + 1));
          return;
        }
        // 서버가 거절했다(지워진 세션 등) — 더 보내도 같다.
        devError('[session end] status=', e?.response?.status);
        void clearPendingEnd();
        finishSession(endingId, false);
        setNotice({ kind: 'error', title: '운동 세션 오류', message: e?.response?.data?.message ?? '운동을 종료하지 못했어요. 기록에서 확인해주세요.' });
        return;
      }
      void clearPendingEnd();
      if (!stopped) finishSession(endingId, focusedRef.current);
    };
    timer = setTimeout(() => { void attempt(0); }, endRetryDelay(0));
    return () => { stopped = true; clearTimeout(timer); };
  }, [endingId, offline, isForeground, finishSession]);

  /** 시작 전에 걸러야 할 것 — 카메라 위치 확인 단계도 폰에서 멀어지기 전에 이것부터 부른다. */
  const prepareStart = async (): Promise<boolean> => {
    // AI 주소가 없거나 https 가 아니면 **시작 전에** 말한다 (이슈 #148).
    //
    // 예전에는 릴리스 빌드가 조용히 http://localhost:8000 을 만들었고, ATS·cleartext 정책이
    // 그걸 막아 «세션은 시작됐는데 카운트가 안 오르는» 상태가 됐다. 원인이 주소라는 단서가
    // 어디에도 없었다. 세션을 만들기 전에 걸러야 DB 에 못 쓸 세션이 안 남는다.
    if (aiConfigError) {
      trackEvent('session_start_failed', 'config');
      Alert.alert('AI 서버 설정 오류', aiConfigError);
      return false;
    }

    // 첫 운동 전 한 번 건강 관련 안내(면책)를 확인받는다. 취소하면 시작하지 않는다.
    return ensureHealthNoticeAcknowledged();
  };

  const handleToggleRecord = async () => {
    if (busy || endingId != null) return;
    if (!isRecording && !(await prepareStart())) return;

    setBusy(true);
    setNotice(null);
    try {
      if (!isRecording) {
        live.setLunge(null);
        live.setCameraFailed(false);
        // ── 시작: 백엔드에 세션 생성 + 멘트 프리로드 ─────────
        // 하프 스쿼트는 시연 범위에서 뺐다(2026-10-06) — depthMode 를 생략하면 백엔드가 FULL 로 취급.
        const input = startInputRef?.current ?? null;
        const request = {
          exerciseId,
          ...(input != null && { inputSource: input.device ? 'DEVICE' as const : 'SERVER' as const }),
          ...(targetSets != null && { targetSets }),
          ...(targetReps != null && { targetRepsPerSet: targetReps }),
        };
        const res = await (routineRef.current.inRoutine
          ? startAfterPrevious(() => exercisesService.startSession(request), () => {
            setNotice({ kind: 'info', title: '앞 운동을 정리하고 있어요', message: '정리되면 바로 시작해요.' });
          })
          : exercisesService.startSession(request));
        setNotice(null);
        startedInputRef.current = input;
        setSessionId(res.data.sessionId);
        trackEvent('session_started', res.data.sessionId);
        routineRef.current.onSessionStarted?.(res.data.sessionId);
        // 3D 동작 비교용 관절 좌표 기록 시작(스쿼트·런지만 기록한다 — recorder 가 종목을 보고 거른다)
        frameCounts.start(res.data.sessionId);
        motionRecorder.start(res.data.sessionId, exerciseTypeOf(exerciseId) ?? 'unsupported'); // 기록기는 스쿼트·런지만 받는다
        setSessionNonce(res.data.sessionNonce);
        setAiWorkerIndex(res.data.aiWorkerIndex ?? null);
        setThresholds(syncThresholdsFrom(res.data));
        setSetPlan(setPlanFrom(res.data));
        // 멘트 프리로드는 실패해도 운동은 진행(그동안은 화면 라벨로 말한다). 이전 운동 종목의 문장은 먼저 비운다.
        feedbackTemplatesRef.current = [];
        // 멘트는 서버에서 고칠 때만 바뀐다 — 30분 안에 다시 시작하면 받은 것을 쓴다.
        queryClient
          .fetchQuery({
            queryKey: queryKeys.feedbackTemplates(exerciseId),
            queryFn: () => exercisesService.getFeedbackTemplates(exerciseId).then((tpl) => tpl.data),
            staleTime: STALE.immutable,
          })
          .then((tpl) => { feedbackTemplatesRef.current = tpl; })
          .catch(() => {});
        setIsRecording(true);
      } else {
        // ── 종료: 백엔드 종료 통보 + 리포트로 이동 ──────────
        const id = sessionId;
        if (id != null) {
          // 보내기 전에 남긴다 — 답을 기다리는 동안(최대 10초) 앱이 꺼져도 다음에 켰을 때 종료를 마저 보낸다.
          await savePendingEnd(id);
          try {
            await exercisesService.endSession(id);
          } catch (e) {
            if (canResendEnd(e)) {
              // 못 닿았다 — 사용자는 이미 끝냈다. 오류로 돌려보내지 않고 닿을 때까지 뒤에서 보낸다.
              setEndingId(id);
              return;
            }
            void clearPendingEnd();
            throw e;
          }
          void clearPendingEnd();
          finishSession(id, true);
        } else {
          setIsRecording(false);
        }
      }
    } catch (caught) {
      const e = errorShape(caught);
      devError('[exercise session] status=', e?.response?.status, 'data=', e?.response?.data);
      if (!isRecording) trackEvent('session_start_failed', e?.response ? 'server_error' : 'offline');
      const inProgress = e?.response?.status === 409 && e?.response?.data?.code === 'W005';
      if (!isRecording && (inProgress || isTransientFailure(e))) {
        // 서버에 진행 중인 세션이 있거나(409), 답만 잃어 만들어졌을 수 있다. 여기서 알리지 않고 이어할 세션부터 찾는다 —
        // startFailures 가 오르면 tryResume 이 돈다. 단, 기다리는 사이 화면을 열 때 시작한 이어하기가 이미 그 세션을 이어받았으면
        // 그대로 둔다 — 번호를 지우면 화면만 «운동 중» 이고 좌표가 하나도 안 나갔다(2026-12-25).
        if (recordingRef.current) return;
        // «연결 끊김» 으로 멈춘 옛 세션 번호가 남아 있으면 그게 막히므로 비운다.
        startFailureRef.current = true;
        setStartFailures((n) => n + 1);
        setSessionId(null);
        setSessionNonce(null);
        setAiWorkerIndex(null);
        return;
      }
      setNotice({ kind: 'error', title: '운동 세션 오류', message: e?.response?.data?.message ?? '운동을 처리하지 못했어요. 기록에서 확인해주세요.' });
      // 시작 실패면 운동 상태 유지 안 함 / 종료 실패면 일단 화면은 종료 처리됨
      if (!isRecording) setIsRecording(false);
    } finally {
      setBusy(false);
    }
  };

  // ── 뒤로가기 ────────────────────────────────────────────────────────────
  // 운동 중에 그냥 나가면 세션이 서버에 «진행 중» 으로 남는다(이어하기 설계 때문에 일부러 안 끊는다).
  // 사용자가 «끝낸 줄 알았는데 안 끝난» 상태가 되지 않게, 운동 중이면 먼저 묻는다.
  const handleBack = useCallback(() => {
    // 종료 대기 중이면 이미 끝낸 운동이다 — 다시 묻지 않는다. 종료는 화면을 나가도 이어서 보낸다.
    if (!isRecording || endingId != null) {
      router.back();
      return;
    }
    Alert.alert(
      '운동을 끝낼까요?',
      inRoutine ? '지금까지의 기록을 남기고 루틴의 다음 순서로 가요.' : '지금까지의 기록으로 리포트를 만들어요.',
      [
        { text: '계속 운동하기', style: 'cancel' },
        { text: inRoutine ? '이 운동 끝내기' : '종료하고 리포트 보기', onPress: () => { void handleToggleRecord(); } },
      ],
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRecording, router, sessionId, busy, endingId, inRoutine]);

  // 안드로이드 하드웨어 뒤로가기도 같은 확인을 거친다. 운동 중이고 이 화면이 보일 때만 가로챈다.
  useEffect(() => {
    if (!isRecording || !isScreenFocused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleBack();
      return true;
    });
    return () => sub.remove();
  }, [isRecording, isScreenFocused, handleBack]);

  // 운동 종료 시 참고 유사도, 알림, 횟수 초기화
  useEffect(() => {
    if (!isRecording) live.resetAll();
  }, [isRecording, live]);

  // ── 운동 중 연결 끊김 (F2, 2026-12-02 결정: 배너 + 자동 재개) ─────────────
  // 끊긴 동안은 좌표 루프(usePoseFrameStream)가 멈춘다(프레임을 찍어도 못 보내고, 실패가 «AI 서버 문제» 로 잘못 보인다).
  // 연결이 돌아오면 루프가 다시 돌아 이어서 센다. 세션은 서버·AI 에 그대로 살아 있다 —
  // AI 는 유입이 1시간 없을 때까지 세션을 들고 있고(SESSION_IDLE_TTL_SEC), 백엔드는 마지막 활동 뒤
  // 10분(exercise.session.timeout.idle-minutes 기본값)이 지나야 세션을 끝낸다.
  // 30초가 지나면 안내 카드에 «나가기» 가 붙는다. 예전에는 알림창으로 물었는데, 폰까지 와서 닫아야 했다(#1494).
  const [offlineLong, setOfflineLong] = useState(false);
  useEffect(() => {
    if (!offline || !isRecording || endingId != null) return;
    const t = setTimeout(() => setOfflineLong(true), WORKOUT_OFFLINE_PROMPT_MS);
    return () => {
      clearTimeout(t);
      setOfflineLong(false);
    };
  }, [offline, isRecording, endingId]);
  // 끊긴 상태라 서버에 종료를 알릴 수 없다. 세션은 그대로 두고 화면만 나간다 — 돌아오면 tryResume 이 되찾는다.
  const leaveOffline = useCallback(() => router.back(), [router]);

  return {
    takeStartedInput,
    // 종료 대기 중에는 시작·종료 버튼을 막고 프레임도 보내지 않는다.
    isRecording, setIsRecording, busy: busy || endingId != null, ending: endingId != null, thresholds, setPlan,
    sessionId, sessionNonce, aiWorkerIndex,
    isForeground, isScreenFocused,
    feedbackTemplatesRef,
    prepareStart, handleToggleRecord, handleBack, relink,
    notice, setNotice, offlineLong, leaveOffline,
  };
}
