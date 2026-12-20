import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, type AppStateStatus } from 'react-native';
import { useFocusEffect, type useRouter } from 'expo-router';
import { Alert } from '@/utils/alert';
import { devError } from '@/utils/devLog';
import { WORKOUT_OFFLINE_PROMPT_MS } from '@/utils/offline';
import { exercisesService } from '@/services/exercisesService';
import { aiConfigError } from '@/services/aiService';
import { motionRecorder } from '@/lib/motion/recorder';
import { DEFAULT_SYNC_THRESHOLDS, syncThresholdsFrom, type SyncThresholds } from '@/constants/sync';
import type { FeedbackTemplate } from '@/types/feedback';
import { exerciseTypeOf } from './exerciseType';
import type { LiveAnalysisActions } from './useLiveAnalysis';
import { ensureHealthNoticeAcknowledged } from '@/lib/healthNotice';

/** 세션을 열 때 고른 입력 방식. 화면이 매 렌더 최신 값을 넣고, 시작 순간의 값을 이 훅이 붙잡는다. */
export type StartInput = { device: boolean };

type Args<I extends StartInput> = {
  exerciseId: number;
  setExerciseId: (id: number) => void;
  live: LiveAnalysisActions;
  offline: boolean;
  router: ReturnType<typeof useRouter>;
  /** 지금 시작하면 쓸 입력 방식(화면이 매 렌더 갱신). 시작 요청에 실어 AI 가 좌표 세션엔 검출기 자리를 안 잡게 한다. */
  startInputRef?: { current: I | null };
};

/**
 * 운동 세션의 수명 — 시작·종료, 이어하기(#59), 뒤로가기 확인, 앱 전경/배경·화면 포커스, 운동 중 연결 끊김 안내.
 *
 * 백엔드 세션 (POST /exercises/sessions → PATCH /sessions/{id}/end). 세션 비밀값(sessionNonce)과
 * AI 워커 인덱스는 화면 상태로만 들고 저장소에 남기지 않는다(아래 주석).
 */
export function useWorkoutSession<I extends StartInput>({ exerciseId, setExerciseId, live, offline, router, startInputRef }: Args<I>) {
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
  // 페르소나 멘트 프리로드 — 자세 결함 cue 를 음성으로 말할 문장(utils/speech.ts). 폴링 콜백이 읽으므로 ref 로 든다.
  const feedbackTemplatesRef = useRef<FeedbackTemplate[]>([]);

  // 앱 포그라운드 여부 — 백그라운드에서는 폴링만 멈춘다. 세션은 끝내지 않는다(재개로 이어간다).
  const [isForeground, setIsForeground] = useState(true);
  // 이 화면이 포커스돼 있는지 — 다른 탭으로 이동해도 화면은 마운트된 채 남으므로
  // (`_layout.tsx` 에 unmountOnBlur 없음) 별도로 추적해야 폴링을 멈출 수 있다.
  const [isScreenFocused, setIsScreenFocused] = useState(true);
  // tryResume 동시 호출 가드 — 포커스·포그라운드 전환이 거의 같이 일어나 중복 호출될 수 있다.
  const resumingRef = useRef(false);
  // relink 동시 호출 가드 — 재부착은 멱등하지만 응답이 오기 전에 같은 요청을 겹쳐 보낼 이유는 없다.
  const relinkingRef = useRef(false);

  // ── 이어하기(#59) ────────────────────────────────────────────────────────
  // 진행 중이던 세션을 찾아 재부착한다. sessionId 를 이미 알고 있으면(같은 마운트 동안
  // 배경↔전경만 오간 경우) AI 상태는 살아있으므로 다시 물을 필요가 없다 — cold start 로
  // 이 화면 인스턴스가 세션을 모를 때만 서버에 묻는다.
  const tryResume = useCallback(async () => {
    if (sessionId != null || isRecording || busy || resumingRef.current) return;
    resumingRef.current = true;
    try {
      const active = await exercisesService.getActiveSession();
      if (active.status === 204 || active.data?.sessionId == null) return; // 이어할 세션 없음
      if (active.data.endTime != null) return; // 이미 종료 요청됨 — 이어하기 권하면 안 됨

      // 앱이 분석하지 않는 종목의 세션(E7) — 이어받으면 엉뚱하게 채점되거나 AI 가 거절한다. 그렇다고 두면
      // 새 운동 시작이 «이미 진행 중인 운동 세션» (409)으로 막혀, 서버 타임아웃(10분)까지 아무것도 못 한다.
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
                  .catch(() => Alert.alert('종료하지 못했어요', '잠시 후 다시 시도해주세요.'));
              },
            },
          ],
        );
        return;
      }

      try {
        const re = await exercisesService.reattachSession(active.data.sessionId);
        const r = re.data;
        setExerciseId(active.data.exerciseId);
        setSessionId(r.sessionId);
        setSessionNonce(r.sessionNonce);
        setAiWorkerIndex(r.aiWorkerIndex ?? null);
        setThresholds(syncThresholdsFrom(r));
        live.setRepCount(r.restoredRepCount);
        live.setRejectedCount(r.restoredRejectedCount ?? 0);
        setIsRecording(true);
        if (r.analyzerStateReset) {
          // 감수하기로 확정된 손실(session-resume-and-ai-state.md §4-0) — 그대로 노출해도
          // 되게 쓰인 문구다.
          Alert.alert('운동을 이어합니다', r.message);
        }
      } catch (e: any) {
        const status = e?.response?.status;
        if (status === 410) {
          Alert.alert('이어하기 시간 초과', '너무 오래 지나 이어할 수 없습니다. 새로 시작해주세요.');
        } else if (status === 503) {
          Alert.alert(
            'AI 서버 연결 실패',
            '잠시 후 다시 시도해주세요. 진행 중이던 운동 기록은 그대로 남아 있습니다.',
          );
        }
        // 404(남의 세션/없음/이미 끝남) 는 조용히 포기 — 평소대로 "시작" 버튼을 그대로 둔다.
      }
    } catch {
      // GET /sessions/active 실패 — 조용히 포기. 사용자는 그냥 새로 시작할 수 있다.
    } finally {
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
      .catch((e: any) => devError('[session relink] status=', e?.response?.status))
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
  useEffect(() => {
    if (isForeground) tryResume();
  }, [isForeground, tryResume]);

  const handleToggleRecord = async () => {
    if (busy) return;

    // AI 주소가 없거나 https 가 아니면 **시작 전에** 말한다 (이슈 #148).
    //
    // 예전에는 릴리스 빌드가 조용히 http://localhost:8000 을 만들었고, ATS·cleartext 정책이
    // 그걸 막아 «세션은 시작됐는데 카운트가 안 오르는» 상태가 됐다. 원인이 주소라는 단서가
    // 어디에도 없었다. 세션을 만들기 전에 걸러야 DB 에 못 쓸 세션이 안 남는다.
    if (!isRecording && aiConfigError) {
      Alert.alert('AI 서버 설정 오류', aiConfigError);
      return;
    }

    // 첫 운동 전 한 번 건강 관련 안내(면책)를 확인받는다. 취소하면 시작하지 않는다.
    if (!isRecording && !(await ensureHealthNoticeAcknowledged())) return;

    setBusy(true);
    try {
      if (!isRecording) {
        live.setLunge(null);
        live.setCameraFailed(false);
        // ── 시작: 백엔드에 세션 생성 + 멘트 프리로드 ─────────
        // 하프 스쿼트는 시연 범위에서 뺐다(2026-10-06) — depthMode 를 생략하면 백엔드가 FULL 로 취급.
        const input = startInputRef?.current ?? null;
        const res = await exercisesService.startSession(
          input == null ? { exerciseId } : { exerciseId, inputSource: input.device ? 'DEVICE' : 'SERVER' },
        );
        startedInputRef.current = input;
        setSessionId(res.data.sessionId);
        // 3D 동작 비교용 관절 좌표 기록 시작(스쿼트·런지만 기록한다 — recorder 가 종목을 보고 거른다)
        motionRecorder.start(res.data.sessionId, exerciseTypeOf(exerciseId) ?? 'unsupported'); // 기록기는 스쿼트·런지만 받는다
        setSessionNonce(res.data.sessionNonce);
        setAiWorkerIndex(res.data.aiWorkerIndex ?? null);
        setThresholds(syncThresholdsFrom(res.data));
        // 멘트 프리로드는 실패해도 운동은 진행(그동안은 화면 라벨로 말한다). 이전 운동 종목의 문장은 먼저 비운다.
        feedbackTemplatesRef.current = [];
        exercisesService
          .getFeedbackTemplates(exerciseId)
          .then((tpl) => { feedbackTemplatesRef.current = tpl.data; })
          .catch(() => {});
        setIsRecording(true);
      } else {
        // ── 종료: 백엔드 종료 통보 + 리포트로 이동 ──────────
        const id = sessionId;
        if (id != null) await exercisesService.endSession(id);
        setIsRecording(false);
        // 비밀값은 세션과 함께 버린다 (#187). 리포트 화면으로 넘어가면 어차피 언마운트되지만,
        // «끝난 세션의 자격증명이 메모리에 남아 있다» 를 화면 전환 타이밍에 기대지 않는다.
        setSessionNonce(null);
        setAiWorkerIndex(null);
        setSessionId(null);
        // 스쿼트·런지 모두 리포트로 이동한다 — 런지도 깊이·체간·보폭 점수가 리포트에 나온다.
        if (id != null) router.replace(`/report/${id}` as any);
      }
    } catch (e: any) {
      devError('[exercise session] status=', e?.response?.status, 'data=', e?.response?.data);
      Alert.alert(
        '운동 세션 오류',
        e?.response?.data?.message ?? '세션 처리 중 오류가 발생했습니다',
      );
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
    if (!isRecording) {
      router.back();
      return;
    }
    Alert.alert(
      '운동을 끝낼까요?',
      '지금까지의 기록으로 리포트를 만들어요.',
      [
        { text: '계속 운동하기', style: 'cancel' },
        { text: '종료하고 리포트 보기', onPress: () => { void handleToggleRecord(); } },
      ],
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRecording, router, sessionId, busy]);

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
  useEffect(() => {
    if (!offline || !isRecording) return;
    const t = setTimeout(() => {
      Alert.alert(
        '인터넷 연결이 30초째 끊겨 있어요',
        '연결되면 자동으로 이어서 셉니다.\n지금 나가도 운동은 끝나지 않아요 — 10분 안에 이 화면으로 돌아오면 이어서 할 수 있어요.',
        [
          { text: '계속 기다리기', style: 'cancel' },
          // 끊긴 상태라 서버에 종료를 알릴 수 없다. 세션은 그대로 두고 화면만 나간다 — 돌아오면 tryResume 이 되찾는다.
          { text: '나가기', onPress: () => router.back() },
        ],
      );
    }, WORKOUT_OFFLINE_PROMPT_MS);
    return () => clearTimeout(t);
  }, [offline, isRecording, router]);

  return {
    takeStartedInput,
    isRecording, setIsRecording, busy, thresholds,
    sessionId, sessionNonce, aiWorkerIndex,
    isForeground, isScreenFocused,
    feedbackTemplatesRef,
    handleToggleRecord, handleBack, relink,
  };
}
