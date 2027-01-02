import { useIsOffline } from '@/utils/network';
import { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform, Linking } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useWorkoutUiStore } from '@/stores/workoutUiStore';
import ReadinessBanner, { deriveReadiness } from '@/components/exercise/ReadinessBanner';
import { OfflineLongCard, RestCard, WorkoutMessageCard, WorkoutPanel, selectWorkoutMessage } from '@/components/exercise/WorkoutHud';
import WorkoutNoticeCard from '@/components/exercise/WorkoutNoticeCard';
import CameraCheckOverlay from '@/components/exercise/CameraCheckOverlay';
import MannequinDemo from '@/components/exercise/MannequinDemo';
import {
  Camera as CameraIcon,
  ChevronLeft,
  Grid3x3,
  ChevronUp,
  ChevronDown,
  Box,
  X,
} from '@/components/ui/icons';
import { COLORS, SPACING } from '@/constants/Colors';
import Button from '@/components/ui/Button';
import { styles } from '@/components/exercise/screen/styles';
import { PUSH_UP_CODE, exerciseTypeOf, loadExerciseCatalog } from '@/components/exercise/screen/exerciseType';
import { queryKeys } from '@/lib/queryClient';
import { useFocusQuery } from '@/lib/useFocusQuery';
import { useLiveAnalysis } from '@/components/exercise/screen/useLiveAnalysis';
import { useWorkoutSession } from '@/components/exercise/screen/useWorkoutSession';
import { useWorkoutCues, type Outage } from '@/components/exercise/screen/useWorkoutCues';
import { usePoseFrameStream } from '@/components/exercise/screen/usePoseFrameStream';
import { useDevicePoseChoice } from '@/components/exercise/screen/useDevicePoseChoice';
import { useSetRest } from '@/components/exercise/screen/useSetRest';
import { useRestSec } from '@/components/exercise/screen/useRestSec';
import { SET_CHOICES, isAllDone, positionOf, setLabel } from '@/utils/workoutSets';
import { useAutoEnd, useMoveRest, useRoutine } from '@/components/exercise/screen/useRoutine';
import { AutoEndCard, MoveRestPanel, RoutineBanner, RoutineSummary } from '@/components/routine/RoutineOverlays';
import { useRoutineStore } from '@/stores/routineStore';
import { placementText } from '@/utils/routine';
import { useCameraCheck } from '@/components/exercise/screen/useCameraCheck';
import { markCameraChecked, needsCameraCheck } from '@/lib/cameraCheckStore';
import { stopSpeaking } from '@/lib/speechPlayer';
import { cameraCheckPassSpeech, type CameraCheckStatus } from '@/utils/cameraCheck';
import { useExerciseEvents } from '@/components/exercise/screen/useExerciseEvents';
import { trackEvent } from '@/lib/appEvents';
import { useKeepScreenOn } from '@/components/exercise/screen/useKeepScreenOn';
import { PoseCameraView, isPoseCameraAvailable, type PoseErrorEvent, type PoseFrameEvent } from '@/modules/pose-camera';
import type { PoseModelVariant } from '@/lib/devicePose/model';
import { SYNC_RATE_HELP } from '@/constants/terms';

// 좌표 입력(ADR-0014) — 폰(웹은 브라우저)이 관절을 찾아 좌표만 보낸다. 유일한 입력 방식이다: 서버가 사진에서 관절을 찾던
// 사진 경로는 2026-12-20 걷어냈다. 네이티브 모듈이 없는 빌드(Expo Go)나 카메라·WebAssembly 가 없는 브라우저는 «미지원» 안내다.
const DEVICE_POSE_AVAILABLE = isPoseCameraAvailable();
// 시험용으로 모델을 못박는다 — 비워 두면 기기마다 재서 고른다(useDevicePoseChoice).
const FORCED_POSE_MODEL: PoseModelVariant | null =
  process.env.EXPO_PUBLIC_POSE_MODEL === 'lite' || process.env.EXPO_PUBLIC_POSE_MODEL === 'full' ? process.env.EXPO_PUBLIC_POSE_MODEL : null;
const DEVICE_TARGET_FPS = 15;

/**
 * 운동 화면 — 폰이 카메라로 관절을 찾아 좌표를 보내고, AI 가 횟수·싱크로율을 판정한다.
 *
 * 2026-12-09 에 1,100줄이 넘던 이 파일을 나눴다. 동작은 그대로다. 이 파일에는 화면 조립(종목 선택·카메라·오버레이)만 남는다.
 * - components/exercise/screen/useWorkoutSession.ts — 세션 시작·종료, 이어하기, 뒤로가기, 전경/배경·포커스, 연결 끊김 안내
 * - components/exercise/screen/usePoseFrameStream.ts — 좌표 묶음 → AI 전송 → 응답 반영 (사진 루프 usePoseStream 은 2026-12-20 삭제)
 * - components/exercise/screen/useDevicePoseChoice.ts — 기기 속도로 full → lite → 미지원 고르기
 * - components/exercise/screen/useLiveAnalysis.ts    — AI 응답으로 바뀌는 화면 상태(횟수·싱크로율·배너 입력·토스트)
 * - components/exercise/screen/useWorkoutCues.ts     — 효과음·음성·진동 안내
 * - components/exercise/screen/useSetRest.ts         — 세트 사이 휴식 타이머
 * - components/exercise/screen/useCameraCheck.ts     — 첫 운동 전 카메라 위치 확인
 * - components/exercise/screen/useRoutine.ts         — 루틴 진행(종목 사이 휴식·자동 종료). 화면은 components/routine
 * - components/exercise/screen/styles.ts             — 스타일
 */
export default function ExerciseScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ exerciseId?: string }>();
  // 운동 종목 — 라우트 param 우선, 기본 1(스쿼트). 추후 종목 선택 UI 추가 시 정리.
  const [exerciseId, setExerciseId] = useState(params.exerciseId === '2' ? 2 : 1);
  // 푸시업은 서버에서 켜져 있을 때만 고를 수 있다(문턱을 실제 영상으로 확인할 때까지 꺼 둔다 — V67).
  const catalog = useFocusQuery({ queryKey: queryKeys.exerciseCatalog, queryFn: loadExerciseCatalog, staleTime: 60_000 });
  const pushUp = catalog.data?.find((x) => x.code === PUSH_UP_CODE && x.analysisSupported);
  const kind = exerciseTypeOf(exerciseId) ?? 'squat';
  const isLunge = kind === 'lunge';
  const isPushUp = kind === 'push_up';

  const [permission, requestPermission] = useCameraPermissions();
  const [guideOpen, setGuideOpen] = useState(false);
  // 3D 목각인형 시범 패널. 카메라와 같이 돌면 폰이 버벅일 수 있어 운동 중에는 띄우지 않는다.
  const [demoOpen, setDemoOpen] = useState(false);
  // 자세 맞출 때 쓰는 3x3 격자 안내선 — 카메라 화면에 겹쳐 그리기만 한다(분석 입력에는 영향 없다)
  const [gridOn, setGridOn] = useState(false);

  // 목표 세트 수 — 시작할 때 서버에 보낸다. 기본은 «자유»(정하지 않음).
  const [targetSets, setTargetSets] = useState<number | null>(null);

  // 루틴 — 카드가 있으면 종목·세트·횟수를 카드가 정한다. 짜는 화면은 app/routine.tsx.
  const { run: routine, card } = useRoutine();
  const routineActions = useRoutineStore.getState();

  const offline = useIsOffline();
  const live = useLiveAnalysis();
  const {
    lunge, squat, lastSkip, visibilityCause, gotResponse, aiError, cameraFailed, syncRate,
    lastFeedback, coachingNotice, repCount, rejectedCount, repFlash,
  } = live;
  // 지금 시작하면 쓸 입력 방식 — 아래에서 매 렌더 채운다. 세션 시작 요청에 실려 AI 가 좌표 세션엔 검출기 자리를 안 잡는다.
  const startInputRef = useRef<{ device: boolean; variant: PoseModelVariant } | null>(null);
  const session = useWorkoutSession({ exerciseId, setExerciseId, live: live.actions, offline, router, startInputRef,
    targetSets: card ? card.sets : targetSets, targetReps: card?.reps, inRoutine: card != null,
    onSessionStarted: routineActions.sessionStarted, onSessionFinished: routineActions.sessionFinished,
  });
  const { isRecording, busy, thresholds, setPlan, sessionId, handleToggleRecord, handleBack } = session;
  // 카메라 위치 확인 단계 — 첫 운동 전에 자동으로, 그 뒤에는 «위치 확인» 을 눌렀을 때. 운동이 시작되거나(이어하기 포함) 화면을 떠나면 끝난다.
  const [checkRequested, setCheckRequested] = useState(false);
  const checking = checkRequested && !isRecording && !busy && sessionId == null && session.isScreenFocused;
  if (checkRequested && (isRecording || !session.isScreenFocused)) setCheckRequested(false);
  // 운동 중(과 위치 확인 중) 자동 잠금으로 카메라가 멈추지 않게 — 다른 탭으로 가면 푼다.
  const moving = routine?.phase === 'rest' && !isRecording && sessionId == null;
  useKeepScreenOn((isRecording || checking || moving) && session.isScreenFocused);
  // 운동 중에는 탭바를 숨긴다. 종료를 기다리는 동안(ending)은 다른 화면에 가 있어도 되므로 다시 보인다.
  const immersive = session.isScreenFocused && ((isRecording && !session.ending) || checking);
  const setImmersive = useWorkoutUiStore((s) => s.setImmersive);
  useEffect(() => {
    if (!immersive) return;
    setImmersive(true);
    return () => setImmersive(false);
  }, [immersive, setImmersive]);
  const insets = useSafeAreaInsets();
  // 탭바가 없으면 화면 아래 끝(홈 표시줄)을 여기서 비켜야 한다.
  const bottomInset = immersive ? insets.bottom : 0;

  const lastRouteExercise = useRef(params.exerciseId);
  useEffect(() => {
    if (lastRouteExercise.current === params.exerciseId) return;
    lastRouteExercise.current = params.exerciseId;
    if (!isRecording && !busy && sessionId == null) {
      setExerciseId(params.exerciseId === '2' ? 2 : 1);
      live.actions.setLunge(null);
    }
  }, [params.exerciseId, isRecording, busy, sessionId, live.actions]);

  // 루틴의 지금 카드로 종목을 맞춘다. 운동 중(이어하기 포함)에는 건드리지 않는다.
  useEffect(() => {
    if (card == null || isRecording || busy || sessionId != null || exerciseId === card.exerciseId) return;
    setExerciseId(card.exerciseId);
    live.actions.setLunge(null);
  }, [card, exerciseId, isRecording, busy, sessionId, live.actions]);
  useEffect(() => {
    if (card != null && isRecording) useRoutineStore.getState().setReps(repCount);
  }, [card, isRecording, repCount]);

  const readiness = deriveReadiness({ isRecording, ending: session.ending, kind, gotResponse, aiError, offline, cameraFailed, lastSkip, visibilityCause, squat, lunge });

  const restSec = useRestSec(isRecording && setPlan != null, card?.restSec);
  // 다른 탭을 보고 있으면 휴식이 끝나도 말하지 않는다.
  const announceRestEnd = () => {
    if (setPlan == null || !session.isScreenFocused) return;
    announce(`휴식 끝. ${positionOf(setPlan, repCount).setNo + 1}세트를 시작하세요`);
  };
  const { restLeft, skip: skipRest, extend: extendRest } = useSetRest({
    plan: setPlan, repCount, active: isRecording && !session.ending, restSec, onRestEnd: announceRestEnd,
  });

  // 화면의 안내(deriveReadiness)와 같은 순서로 하나만 말한다.
  const canAnnounceOutage = isRecording && !session.ending && session.isForeground && session.isScreenFocused;
  const failure: Outage | null = offline ? 'offline' : cameraFailed ? 'camera' : aiError ? 'server' : null;
  const { beep, say, announce } = useWorkoutCues({
    isRecording, kind, syncRate, thresholds,
    readinessTone: readiness.tone,
    feedbackTemplatesRef: session.feedbackTemplatesRef,
    setPlan, restSec, resting: restLeft != null,
    outage: canAnnounceOutage ? failure : null,
  });

  // 안내가 새로 뜨면 소리로도 알린다 — 운동 중에는 화면을 안 보고 있을 수 있다. useWorkoutCues 뒤에 둔다: 운동이 멈추면
  // 그쪽 효과가 하던 말을 끊으므로, 그 뒤에 말해야 들린다.
  const { notice, setNotice } = session;
  const dismissNotice = useCallback(() => setNotice(null), [setNotice]);
  const onLinkLost = useCallback(
    (message: string) => setNotice({ kind: 'error', title: '운동 세션 연결 끊김', message }),
    [setNotice],
  );
  const focused = session.isScreenFocused;
  const spokenNotice = useRef<typeof notice>(null);
  useEffect(() => {
    if (notice === spokenNotice.current) return;
    spokenNotice.current = notice;
    if (notice && focused) announce(notice.title, notice.kind === 'error' ? 'stop' : 'count');
  }, [notice, focused, announce]);

  const passCameraCheck = (status: CameraCheckStatus) => {
    setCheckRequested(false);
    markCheckDone('passed', status);
    // 정면인 채로 시간이 지나 넘어간 것은 통과로 적지 않는다 — 다음에 다시 확인한다.
    if (status === 'OK') void markCameraChecked(exerciseId);
    announce(cameraCheckPassSpeech(status, kind));
    void handleToggleRecord();
  };
  const cameraCheck = useCameraCheck({ active: checking, kind, announce, onPass: passCameraCheck });
  const cancelCameraCheck = useCallback(() => {
    setCheckRequested(false);
    stopSpeaking();
  }, []);
  const preparing = useRef(false);
  // 루틴의 휴식 화면에서 시작 — 종목이 바뀌면 폰 자리도 바뀌므로 늘 위치 확인부터 한다.
  const startNext = () => {
    useRoutineStore.getState().beginExercise();
    void handleStart(true);
  };
  const handleStart = async (forceCheck: boolean) => {
    if (busy || preparing.current) return;
    preparing.current = true;
    trackEvent('start_pressed', exerciseId);
    try {
      if (!forceCheck && !(await needsCameraCheck(exerciseId))) return void handleToggleRecord();
      // 면책 안내는 폰 앞에 있을 때 받는다 — 확인 단계가 끝나고 뜨면 멀리서 누를 수 없다.
      if (await session.prepareStart()) setCheckRequested(true);
    } finally {
      preparing.current = false;
    }
  };

  // 입력 방식은 세션 하나 안에서 바뀌면 안 된다 — 서버가 첫 프레임으로 세션의 입력 방식을 고정하고, 다른 쪽은 «세션 없음» 으로
  // 거절한다. 그래서 세션이 열린 순간의 방식·모델을 붙잡아 두고, 세션이 끝나야 다시 고른다. 고르는 건 기기 자동 선택(3단계):
  // 미리보기로 속도를 재 full → lite → 미지원. 읽는 중(choice null)에는 카메라를 띄워 둔다.
  // 시작 응답을 기다리는 동안(busy)도 «세션 중» 이다 — 그 사이 측정이 끝나 모델을 바꾸면, 요청에 실은 모델과 어긋나 관절 찾기가 꺼졌다.
  const devicePose = useDevicePoseChoice({ requested: DEVICE_POSE_AVAILABLE, forced: FORCED_POSE_MODEL, sessionActive: sessionId != null || busy });
  // device 는 늘 true 다 — 시작 요청에 inputSource: DEVICE 로 실려, AI 가 이 세션에 사진용 자리를 잡지 않던 시절의 계약을 그대로 쓴다.
  const deviceNow = { device: true, variant: devicePose.variant ?? 'full' };
  const frozenInput = useRef<typeof deviceNow | null>(null);
  startInputRef.current = deviceNow;
  if (sessionId == null) frozenInput.current = null;
  // 새로 시작한 세션이면 시작 요청에 실은 값을 쓴다(서버에 밝힌 방식과 같아야 한다). 이어하기는 지금 값.
  else if (frozenInput.current == null) frozenInput.current = session.takeStartedInput() ?? deviceNow;
  const deviceVariant = (frozenInput.current ?? deviceNow).variant;
  const isForegroundAndFocused = session.isForeground && session.isScreenFocused;

  const markCheckDone = useExerciseEvents({
    exerciseId, isScreenFocused: session.isScreenFocused,
    working: isRecording || busy || session.ending,
    permissionBlocked: permission != null && !permission.granted && !permission.canAskAgain,
    unsupported: permission?.granted && devicePose.choice === 'unsupported' && sessionId == null ? devicePose.unsupportedReason : null,
    checking, checkStatus: cameraCheck.status,
  });
  const askPermission = async () => {
    trackEvent('camera_permission_asked');
    const result = await requestPermission();
    trackEvent('camera_permission_result', result.granted ? 'granted' : result.canAskAgain ? 'denied' : 'blocked');
  };

  const deviceStream = usePoseFrameStream({
    enabled: devicePose.choice !== 'unsupported', modelVariant: deviceVariant, exerciseId, busy, isRecording,
    setIsRecording: session.setIsRecording,
    sessionId, sessionNonce: session.sessionNonce, aiWorkerIndex: session.aiWorkerIndex,
    isForeground: session.isForeground, isScreenFocused: session.isScreenFocused, offline,
    live: live.actions, beep, say, relink: session.relink, onLinkLost,
  });

  // 프레임 콜백은 네이티브가 부른다 — 둘 다 안정된 함수라 합친 것도 다시 만들어지지 않는다.
  const { onPoseTick, onPoseError: onChoiceError } = devicePose;
  const { onPose: onStreamPose, onPoseError: onStreamError } = deviceStream;
  const { onPose: onCheckPose } = cameraCheck;
  const onDevicePose = useCallback((e: { nativeEvent: PoseFrameEvent }) => {
    onPoseTick(e.nativeEvent.tMs);
    onStreamPose(e);
    onCheckPose(e);
  }, [onPoseTick, onStreamPose, onCheckPose]);
  const onDevicePoseError = useCallback((e: { nativeEvent: PoseErrorEvent }) => {
    onChoiceError(e);
    onStreamError(e);
  }, [onChoiceError, onStreamError]);

  // ── 루틴 ──
  const moveLeft = useMoveRest(moving ? routine.restEndsAt : null, session.isScreenFocused && session.isForeground && devicePose.modelPath != null, startNext);
  const restAnnounced = useRef<number | null>(null);
  useEffect(() => {
    if (!moving || card == null || !session.isScreenFocused) {
      if (!moving) restAnnounced.current = null;
      return;
    }
    if (restAnnounced.current === routine.index || exerciseId !== card.exerciseId) return;
    restAnnounced.current = routine.index;
    announce(`다음은 ${card.name}. ${placementText(kind)}`);
  }, [moving, card, routine?.index, exerciseId, kind, announce, session.isScreenFocused]);

  const allDone = card != null && isRecording && !session.ending && setPlan != null && isAllDone(setPlan, repCount);
  const toggleRef = useRef(handleToggleRecord);
  toggleRef.current = handleToggleRecord;
  const endByRoutine = useCallback(() => { void toggleRef.current(); }, []);
  const autoEnd = useAutoEnd(allDone, sessionId, endByRoutine);

  // 카메라 권한 없을 때
  if (!permission) {
    return (
      <View style={styles.center}>
        <Text style={styles.permText}>카메라 연결 중…</Text>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.center} testID="exercise-permission">
        <CameraIcon size={48} color={COLORS.textMuted} strokeWidth={1.75} />
        <Text style={styles.permTitle}>카메라 권한이 필요해요</Text>
        <Text style={styles.permDesc}>
          {permission.canAskAgain
            ? '실시간 자세 분석을 위해 카메라 접근을 허용해주세요.\n\n'
              + '카메라 화면은 기기 안에서만 처리돼 서버로 전송되지 않아요. 기기가 찾은 자세 좌표만 분석을 위해 서버로 보내고 기록해요.'
            : '카메라 권한이 꺼져 있어요. 설정에서 카메라를 허용한 뒤 돌아와 주세요.'}
        </Text>
        <Button
          title={permission.canAskAgain ? '카메라 허용' : '설정 열기'}
          // 영구 거부 뒤에는 requestPermission() 이 아무 일도 하지 않는다 — 버튼이 «눌러도 반응 없음» 이 되지 않게 설정 앱으로 보낸다.
          onPress={permission.canAskAgain ? askPermission : () => { void Linking.openSettings(); }}
          testID="exercise-permission-button"
          style={{ marginTop: SPACING.xl }}
        />
      </View>
    );
  }

  // 이 기기에서는 관절 찾기를 못 돌린다(네이티브 모듈 없음·모델 열기 실패·lite 로도 2fps 미만). 진행 중 세션이 있으면
  // 그 세션은 끝까지 카메라를 띄운다 — 미지원 판단은 세션이 끝난 뒤에 적용되기 때문이다(useDevicePoseChoice).
  if (devicePose.choice === 'unsupported' && sessionId == null) {
    return (
      <View style={styles.center} testID="exercise-unsupported-device">
        <CameraIcon size={48} color={COLORS.textMuted} strokeWidth={1.75} />
        <Text style={styles.permTitle}>이 기기에서는 운동 분석을 지원하지 않아요</Text>
        <Text style={styles.permDesc}>
          {Platform.OS === 'web'
            ? '이 브라우저에서는 카메라로 자세를 찾을 수 없어요. 최신 Chrome·Edge·Safari 에서 다시 열어 주세요.'
            : '이 기기에서는 자세 인식이 너무 느려 횟수를 정확히 셀 수 없어요. 다른 기기에서 이용해 주세요.'}
        </Text>
        <Button title="뒤로" onPress={handleBack} style={{ marginTop: SPACING.xl }} />
      </View>
    );
  }

  // 카메라 위에 겹치는 화면(격자·배너·버튼).
  const cameraOverlay = (
    <>
        {gridOn && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <View style={[styles.gridLine, styles.gridV, { left: '33.333%' }]} />
            <View style={[styles.gridLine, styles.gridV, { left: '66.666%' }]} />
            <View style={[styles.gridLine, styles.gridH, { top: '33.333%' }]} />
            <View style={[styles.gridLine, styles.gridH, { top: '66.666%' }]} />
          </View>
        )}
        {/* 상단 UI 오버레이 */}
        <View style={[styles.topOverlay, { paddingTop: insets.top + SPACING.md }]}>
          <TouchableOpacity
            onPress={checking ? cancelCameraCheck : handleBack}
            accessibilityRole="button"
            accessibilityLabel="뒤로가기"
            style={styles.iconBtn}
          >
            <ChevronLeft size={20} color={COLORS.text} strokeWidth={2} />
          </TouchableOpacity>
          <View style={styles.topRight}>
            <TouchableOpacity
              onPress={() => setGridOn((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel="격자 안내선"
              accessibilityState={{ selected: gridOn }}
              style={[styles.iconBtn, gridOn && styles.iconBtnActive]}
            >
              <Grid3x3 size={18} color={COLORS.text} strokeWidth={2} />
            </TouchableOpacity>
          </View>
        </View>

        {notice && <WorkoutNoticeCard notice={notice} onDismiss={dismissNotice} />}

        {devicePose.modelError && (
          <View style={styles.cameraErrorPanel} testID="exercise-model-error">
            <CameraIcon size={32} color={COLORS.textMuted} strokeWidth={1.75} />
            <Text style={styles.permTitle}>자세 인식 모델을 받지 못했어요</Text>
            <Text style={styles.permDesc}>인터넷 연결을 확인한 뒤 다시 시도해 주세요.</Text>
            {__DEV__ && <Text style={styles.permDesc}>{devicePose.modelError}</Text>}
            <Button title="다시 시도" onPress={devicePose.retryModel} style={{ marginTop: SPACING.lg }} />
          </View>
        )}

        {routine?.phase === 'summary' && !isRecording ? (
          <RoutineSummary run={routine} onOpenReport={(id) => router.push(`/report/${id}`)} onClose={routineActions.clearRun} />
        ) : isRecording ? (
          // 운동 중 — 떨어져서 보는 화면이다. 안내 하나와 숫자만 크게 남기고 종목 선택·촬영 가이드는 숨긴다.
          <>
            {/* 쉬는 중에는 화면 밖으로 나가도 된다 — «안 보여요» 대신 휴식을 보여 준다. 끊김·카메라 오류는 쉬는 중에도 먼저다. */}
            {setPlan != null && restLeft != null && readiness.tone !== 'error' ? (
              <RestCard
                left={restLeft}
                next={setLabel(setPlan, positionOf(setPlan, repCount).setNo + 1)}
                notice={coachingNotice}
                onExtend={extendRest}
                onSkip={skipRest}
              />
            ) : session.offlineLong ? (
              <OfflineLongCard onLeave={session.leaveOffline} />
            ) : (
              <WorkoutMessageCard message={selectWorkoutMessage(readiness, coachingNotice, lastFeedback)} />
            )}
            <WorkoutPanel
              repCount={repCount}
              rejectedCount={rejectedCount}
              justCounted={repFlash != null}
              kind={kind}
              lunge={lunge}
              syncRate={syncRate}
              thresholds={thresholds}
              busy={busy}
              setPlan={setPlan}
              resting={restLeft != null}
              // 뒤로가기와 같은 확인을 거친다 — 한 번 잘못 눌러 운동이 끝나지 않게.
              onStop={handleBack}
              bottomInset={bottomInset}
            />
            {autoEnd.left != null && routine != null && (
              <AutoEndCard left={autoEnd.left} last={routine.index === routine.cards.length - 1} onKeepGoing={autoEnd.keepGoing} />
            )}
          </>
        ) : checking ? (
          <CameraCheckOverlay
            status={cameraCheck.status}
            kind={kind}
            cameraFailed={cameraFailed}
            bottomInset={bottomInset}
            onSkip={() => { markCheckDone('skipped', cameraCheck.status); cancelCameraCheck(); void handleToggleRecord(); }}
            onCancel={cancelCameraCheck}
          />
        ) : moving ? (
          <MoveRestPanel
            run={routine}
            kind={kind}
            left={moveLeft}
            disabled={busy}
            onExtend={() => routineActions.extendRest(30)}
            onStart={startNext}
            onQuit={routineActions.quit}
          />
        ) : (
          <>
            {routine != null && card != null ? <RoutineBanner run={routine} onQuit={routineActions.quit} /> : <>
            {/* 종목 선택과 측정 상태 */}
            <View style={styles.exercisePicker}>
              {([{ id: 1, name: '스쿼트' }, { id: 2, name: '전방 런지' }, ...(pushUp ? [{ id: pushUp.id, name: '푸시업' }] : [])]).map((exercise) => (
                <TouchableOpacity
                  key={exercise.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: exerciseId === exercise.id, disabled: busy }}
                  disabled={busy}
                  onPress={() => { setExerciseId(exercise.id); live.actions.setLunge(null); live.actions.setCameraFailed(false); }}
                  style={[styles.exerciseChoice, exerciseId === exercise.id && styles.exerciseSelected]}
                >
                  <Text style={styles.exerciseChoiceText}>{exercise.name}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {/* 목표 세트 수 — 세트당 횟수는 서버가 추천으로 정한다 */}
            <View style={styles.setPicker}>
              <Text style={styles.setPickerLabel}>세트</Text>
              {SET_CHOICES.map((n) => (
                <TouchableOpacity
                  key={n ?? 'open'}
                  accessibilityRole="button"
                  accessibilityLabel={n == null ? '세트 수 정하지 않기' : `${n}세트`}
                  accessibilityState={{ selected: targetSets === n, disabled: busy }}
                  disabled={busy}
                  onPress={() => setTargetSets(n)}
                  style={[styles.setChoice, targetSets === n && styles.exerciseSelected]}
                >
                  <Text style={styles.exerciseChoiceText}>{n ?? '자유'}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="루틴 짜기" disabled={busy} onPress={() => router.push('/routine')} style={styles.setChoice}>
                <Text style={styles.exerciseChoiceText}>루틴</Text>
              </TouchableOpacity>
            </View>
            </>}
            {/* 지금 뭘 해야 하는지 — 폰을 세워 두고 시작 버튼을 누르기 */}
            <ReadinessBanner readiness={readiness} />
            {isLunge && (
              <View style={styles.lungePanel}>
                <Text style={styles.lungeTitle}>전방 런지 · 횟수 측정</Text>
                <Text style={styles.guideRow}>운동이 끝나면 깊이·상체·보폭 점수를 리포트에서 확인할 수 있어요.</Text>
              </View>
            )}

            {isPushUp && (
              <View style={styles.lungePanel}>
                <Text style={styles.lungeTitle}>푸시업 · 횟수 측정</Text>
                <Text style={styles.guideRow}>지금은 횟수만 세요. 자세 점수는 나오지 않아요.</Text>
              </View>
            )}

            {/* 촬영 가이드 (접기/펴기) */}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ expanded: guideOpen }}
              style={styles.guideToggle}
              onPress={() => setGuideOpen(!guideOpen)}
              activeOpacity={0.7}
            >
              <Text style={styles.guideToggleText}>촬영 가이드</Text>
              {guideOpen ? (
                <ChevronUp size={14} color={COLORS.textSecondary} strokeWidth={2} />
              ) : (
                <ChevronDown size={14} color={COLORS.textSecondary} strokeWidth={2} />
              )}
            </TouchableOpacity>
            {guideOpen && (
              <View style={styles.guidePanel}>
                <Text style={styles.guideRow}>{isPushUp ? '📐  완전한 측면(옆)에, 바닥 가까이 카메라 고정' : isLunge ? '📐  완전한 측면(옆)에 카메라 고정 · 양쪽 무릎과 발끝이 보여야 해요' : '📐  정면 기준 45° 위치에 카메라 고정'}</Text>
                {isLunge && <Text style={styles.guideRow}>🦵  다리를 앞뒤로 벌린 자세에서 무릎을 굽혔다 펴주세요</Text>}
                {isPushUp && <Text style={styles.guideRow}>💪  팔꿈치를 깊이 굽혔다 끝까지 펴야 1회로 세요</Text>}
                <Text style={styles.guideRow}>🧍  머리부터 발목까지 여백을 두고 촬영</Text>
                {!isPushUp && <Text style={styles.guideRow}>⏱️  시작과 종료 때 똑바로 선 자세를 2초 유지</Text>}
                <Text style={styles.guideRow}>💡  밝은 조명, 단색 배경 권장</Text>
                <Text style={styles.guideRow}>🚫  {isPushUp ? '팔' : '무릎'}을 가리는 랙·기구와 여러 사람 환경은 피해주세요</Text>
                {kind === 'squat' && <Text style={styles.guideRow}>📊  {SYNC_RATE_HELP}</Text>}
              </View>
            )}

            {/* 3D 목각인형 시범 */}
            {demoOpen && !isPushUp && (
              <View style={styles.demoPanel}>
                <View style={styles.demoHeader}>
                  <Text style={styles.demoTitle}>{isLunge ? '전방 런지' : '스쿼트'} 3D 시범</Text>
                  <TouchableOpacity accessibilityRole="button" onPress={() => setDemoOpen(false)} style={styles.demoClose} accessibilityLabel="시범 닫기">
                    <X size={18} color={COLORS.text} strokeWidth={2} />
                  </TouchableOpacity>
                </View>
                <MannequinDemo exercise={isLunge ? 'lunge' : 'squat'} />
              </View>
            )}

            {/* 하단: 위치 확인 + 운동 시작 버튼 + 3D 시범 */}
            <View style={styles.bottomOverlay}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="카메라 위치 확인하고 시작" accessibilityState={{ disabled: busy }} disabled={busy} style={styles.checkBtn} activeOpacity={0.7} onPress={() => { void handleStart(true); }}>
                <CameraIcon size={18} color={COLORS.action} strokeWidth={2} />
                <Text style={styles.refVideoText}>위치 확인</Text>
              </TouchableOpacity>
              <View style={styles.bottomCenter}>
                <Text style={styles.recordHint}>버튼을 눌러 운동을 시작하세요</Text>
                <TouchableOpacity
                  accessibilityState={{ disabled: busy, busy }}
                  style={[styles.recordBtn, busy && { opacity: 0.6 }]}
                  onPress={() => { void handleStart(false); }}
                  disabled={busy}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="운동 시작"
                  testID="exercise-record-button"
                >
                  <View style={styles.recordDot} />
                </TouchableOpacity>
              </View>

              {/* 3D 시범 열기 — 푸시업은 시범이 없다. 가운데 버튼이 밀리지 않게 자리는 남긴다 */}
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: demoOpen }} disabled={isPushUp} style={[styles.refVideoBtn, isPushUp && { opacity: 0 }]} accessibilityElementsHidden={isPushUp} importantForAccessibility={isPushUp ? 'no-hide-descendants' : 'auto'} activeOpacity={0.7} onPress={() => setDemoOpen((open) => !open)}>
                <Box size={18} color={COLORS.action} strokeWidth={2} />
                <Text style={styles.refVideoText}>3D 시범</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
    </>
  );

  return (
    <View style={styles.container}>
      {/* 카메라 뷰 — 폰(웹은 브라우저)이 관절을 찾는 PoseCameraView */}
        <View style={styles.camera}>
          <PoseCameraView
            style={StyleSheet.absoluteFill}
            active={isForegroundAndFocused}
            // 시험용 — 에뮬레이터는 후면 가상 장면에 사진을 붙여 관절 찾기를 확인한다(EXPO_PUBLIC_POSE_FACING=back).
            facing={process.env.EXPO_PUBLIC_POSE_FACING === 'back' ? 'back' : 'front'}
            modelPath={devicePose.variant === deviceVariant ? devicePose.modelPath : null}
            targetFps={DEVICE_TARGET_FPS}
            onPose={onDevicePose}
            onReady={devicePose.onReady}
            onPoseError={onDevicePoseError}
          />
          {cameraOverlay}
        </View>
    </View>
  );
}
