import { devWarn } from '@/utils/devLog';
import { useIsOffline } from '@/utils/network';
import { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform, Linking } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FEEDBACK_TYPE_LABEL } from '@/types/feedback';
import ReadinessBanner, { deriveReadiness } from '@/components/exercise/ReadinessBanner';
import MannequinDemo from '@/components/exercise/MannequinDemo';
import { syncColor as syncColorOf } from '@/constants/sync';
import {
  Camera as CameraIcon,
  ChevronLeft,
  Grid3x3,
  Zap,
  ChevronUp,
  ChevronDown,
  Box,
  X,
} from 'lucide-react-native';
import { COLORS, SPACING } from '@/constants/Colors';
import Button from '@/components/ui/Button';
import { styles } from '@/components/exercise/screen/styles';
import { useLiveAnalysis } from '@/components/exercise/screen/useLiveAnalysis';
import { useWorkoutSession } from '@/components/exercise/screen/useWorkoutSession';
import { useWorkoutCues } from '@/components/exercise/screen/useWorkoutCues';
import { usePoseStream } from '@/components/exercise/screen/usePoseStream';
import { usePoseFrameStream } from '@/components/exercise/screen/usePoseFrameStream';
import { useDevicePoseChoice } from '@/components/exercise/screen/useDevicePoseChoice';
import { useKeepScreenOn } from '@/components/exercise/screen/useKeepScreenOn';
import { PoseCameraView, isPoseCameraAvailable, type PoseErrorEvent, type PoseFrameEvent } from '@/modules/pose-camera';
import type { PoseModelVariant } from '@/lib/devicePose/model';

// 좌표 입력(온디바이스 설계 2단계) — 폰이 관절을 찾아 좌표만 보낸다. 실기기 검증 전이라 기본은 사진 경로이고,
// EXPO_PUBLIC_POSE_INPUT=device 이면서 네이티브 모듈이 든 빌드에서만 켜진다. 모델은 full 이 기본(서버와 같다).
const DEVICE_POSE_REQUESTED = process.env.EXPO_PUBLIC_POSE_INPUT === 'device' && isPoseCameraAvailable();
// 시험용으로 모델을 못박는다 — 비워 두면 기기마다 재서 고른다(useDevicePoseChoice).
const FORCED_POSE_MODEL: PoseModelVariant | null =
  process.env.EXPO_PUBLIC_POSE_MODEL === 'lite' || process.env.EXPO_PUBLIC_POSE_MODEL === 'full' ? process.env.EXPO_PUBLIC_POSE_MODEL : null;
const DEVICE_TARGET_FPS = 15;

/**
 * 운동 화면 — 카메라로 자세를 찍어 AI 가 횟수·싱크로율을 판정한다.
 *
 * 2026-12-09 에 1,100줄이 넘던 이 파일을 나눴다. 동작은 그대로다. 이 파일에는 화면 조립(종목 선택·카메라·오버레이)만 남는다.
 * - components/exercise/screen/useWorkoutSession.ts — 세션 시작·종료, 이어하기, 뒤로가기, 전경/배경·포커스, 연결 끊김 안내
 * - components/exercise/screen/usePoseStream.ts      — 프레임 촬영 → AI 전송 → 응답 반영 루프
 * - components/exercise/screen/useLiveAnalysis.ts    — AI 응답으로 바뀌는 화면 상태(횟수·싱크로율·배너 입력·토스트)
 * - components/exercise/screen/useWorkoutCues.ts     — 효과음·음성·진동 안내
 * - components/exercise/screen/styles.ts             — 스타일
 */
export default function ExerciseScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ exerciseId?: string }>();
  // 운동 종목 — 라우트 param 우선, 기본 1(스쿼트). 추후 종목 선택 UI 추가 시 정리.
  const [exerciseId, setExerciseId] = useState(params.exerciseId === '2' ? 2 : 1);
  const isLunge = exerciseId === 2;
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraRetryKey, setCameraRetryKey] = useState(0);
  // 분석용 촬영 해상도(안드로이드). 지정하지 않으면 폰이 12MP(4000x3000) 원본을 찍는다 —
  // 2026-10-06 실기기에서 프레임 간격이 1.3~2초(≈0.5fps)로 늘어져 횟수를 못 셌다. 같은 사진을
  // 960px 로 줄여도 MediaPipe 관절 가시성은 유지(오히려 12MP 에서 검출 실패하던 프레임도 검출됨)된다.
  const [pictureSize, setPictureSize] = useState<string | undefined>(undefined);

  const [permission, requestPermission] = useCameraPermissions();
  const [guideOpen, setGuideOpen] = useState(false);
  // 3D 목각인형 시범 패널. 카메라와 같이 돌면 폰이 버벅일 수 있어 운동 중에는 띄우지 않는다.
  const [demoOpen, setDemoOpen] = useState(false);
  // 자세 맞출 때 쓰는 3x3 격자 안내선 — 카메라 화면에 겹쳐 그리기만 한다(분석 입력에는 영향 없다)
  const [gridOn, setGridOn] = useState(false);
  // 카메라 ref (takePictureAsync 호출용)
  const cameraRef = useRef<CameraView | null>(null);

  const offline = useIsOffline();
  const live = useLiveAnalysis();
  const {
    lunge, squat, lastSkip, visibilityCause, gotResponse, aiError, cameraFailed, syncRate,
    lastFeedback, coachingNotice, repCount, rejectedCount, repFlash,
  } = live;
  // 지금 시작하면 쓸 입력 방식 — 아래에서 매 렌더 채운다. 세션 시작 요청에 실려 AI 가 좌표 세션엔 검출기 자리를 안 잡는다.
  const startInputRef = useRef<{ device: boolean; variant: PoseModelVariant } | null>(null);
  const session = useWorkoutSession({ exerciseId, setExerciseId, live: live.actions, offline, router, startInputRef });
  const { isRecording, busy, thresholds, sessionId, handleToggleRecord, handleBack } = session;
  // 운동 중 자동 잠금으로 카메라가 멈추지 않게 — 다른 탭으로 가면 푼다.
  useKeepScreenOn(isRecording && session.isScreenFocused);

  const lastRouteExercise = useRef(params.exerciseId);
  useEffect(() => {
    if (lastRouteExercise.current === params.exerciseId) return;
    lastRouteExercise.current = params.exerciseId;
    if (!isRecording && !busy && sessionId == null) {
      setExerciseId(params.exerciseId === '2' ? 2 : 1);
      live.actions.setLunge(null);
    }
  }, [params.exerciseId, isRecording, busy, sessionId, live.actions]);

  // 카메라가 준비되면 분석에 충분한 가장 작은 4:3 촬영 크기를 고른다(긴 변 1024px 이상).
  // 비율을 맞추는 이유: pictureSize 를 주면 ratio 설정이 무시돼, 미리보기와 다른 비율을 고르면
  // 사진이 미리보기와 다른 영역으로 잘린다. getAvailablePictureSizesAsync 는 안드로이드 전용이라
  // iOS 는 건드리지 않는다(기존 동작 유지). 실패해도 운동은 기존처럼 원본 해상도로 진행한다.
  const handleCameraReady = async () => {
    if (Platform.OS !== 'android') return;
    try {
      const sizes = (await cameraRef.current?.getAvailablePictureSizesAsync()) ?? [];
      const candidates = sizes
        .map((label) => {
          const [w, h] = label.split('x').map(Number);
          return { label, w, h };
        })
        .filter((s) => s.w > 0 && s.h > 0 && Math.abs(s.w / s.h - 4 / 3) < 0.02 && Math.max(s.w, s.h) >= 1024)
        .sort((a, b) => a.w * a.h - b.w * b.h);
      if (__DEV__) {
        // eslint-disable-next-line no-console
        console.log('[camera] pictureSize 선택:', candidates[0]?.label ?? '없음(원본 유지)', '/ 후보:', sizes.join(','));
      }
      if (candidates[0]) setPictureSize(candidates[0].label);
    } catch (e) {
      if (__DEV__) {
        // eslint-disable-next-line no-console
        devWarn('[camera] pictureSize 조회 실패 — 원본 해상도 유지:', (e as Error).message);
      }
    }
  };

  const readiness = deriveReadiness({ isRecording, isLunge, gotResponse, aiError, offline, cameraFailed, lastSkip, visibilityCause, squat, lunge });
  const liveSyncColor = syncColorOf(syncRate, thresholds);

  const { beep, say } = useWorkoutCues({
    isRecording, isLunge, syncRate, thresholds,
    readinessTone: readiness.tone,
    feedbackTemplatesRef: session.feedbackTemplatesRef,
  });

  // 입력 방식은 세션 하나 안에서 바뀌면 안 된다 — 서버가 첫 프레임으로 세션의 입력 방식을 고정하고, 다른 쪽은 «세션 없음» 으로
  // 거절한다. 그래서 세션이 열린 순간의 방식·모델을 붙잡아 두고, 세션이 끝나야 다시 고른다. 고르는 건 기기 자동 선택(3단계):
  // 미리보기로 속도를 재 full → lite → 사진 방식. 읽는 중(choice null)에는 폰 방식 카메라를 띄워 둔다.
  const devicePose = useDevicePoseChoice({ requested: DEVICE_POSE_REQUESTED, forced: FORCED_POSE_MODEL, sessionActive: sessionId != null });
  const deviceNow = { device: DEVICE_POSE_REQUESTED && devicePose.choice !== 'photo', variant: devicePose.variant ?? 'full' };
  const frozenInput = useRef<typeof deviceNow | null>(null);
  startInputRef.current = deviceNow;
  if (sessionId == null) frozenInput.current = null;
  // 새로 시작한 세션이면 시작 요청에 실은 값을 쓴다(서버에 밝힌 방식과 같아야 한다). 이어하기는 지금 값.
  else if (frozenInput.current == null) frozenInput.current = session.takeStartedInput() ?? deviceNow;
  const useDevice = (frozenInput.current ?? deviceNow).device;
  const deviceVariant = (frozenInput.current ?? deviceNow).variant;
  const isForegroundAndFocused = session.isForeground && session.isScreenFocused;

  const deviceStream = usePoseFrameStream({
    enabled: useDevice, modelVariant: deviceVariant, exerciseId, busy, isRecording,
    setIsRecording: session.setIsRecording,
    sessionId, sessionNonce: session.sessionNonce, aiWorkerIndex: session.aiWorkerIndex,
    isForeground: session.isForeground, isScreenFocused: session.isScreenFocused, offline,
    live: live.actions, beep, say, relink: session.relink,
  });

  // 프레임 콜백은 네이티브가 부른다 — 둘 다 안정된 함수라 합친 것도 다시 만들어지지 않는다.
  const { onPoseTick, onPoseError: onChoiceError } = devicePose;
  const { onPose: onStreamPose, onPoseError: onStreamError } = deviceStream;
  const onDevicePose = useCallback((e: { nativeEvent: PoseFrameEvent }) => {
    onPoseTick(e.nativeEvent.tMs);
    onStreamPose(e);
  }, [onPoseTick, onStreamPose]);
  const onDevicePoseError = useCallback((e: { nativeEvent: PoseErrorEvent }) => {
    onChoiceError(e);
    onStreamError(e);
  }, [onChoiceError, onStreamError]);

  usePoseStream({
    disabled: useDevice,
    cameraRef, exerciseId, busy, isRecording,
    setIsRecording: session.setIsRecording,
    sessionId, sessionNonce: session.sessionNonce, aiWorkerIndex: session.aiWorkerIndex,
    isForeground: session.isForeground, isScreenFocused: session.isScreenFocused, offline,
    live: live.actions, beep, say, relink: session.relink,
  });

  // 카메라 권한 없을 때
  if (!permission) {
    return (
      <View style={styles.center}>
        <Text style={styles.permText}>카메라 연결 중...</Text>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.center} testID="exercise-permission">
        <CameraIcon size={48} color={COLORS.textMuted} strokeWidth={1.75} />
        <Text style={styles.permTitle}>카메라 권한이 필요합니다</Text>
        <Text style={styles.permDesc}>
          {permission.canAskAgain
            ? '실시간 자세 분석을 위해 카메라 접근을 허용해주세요.\n\n'
              + '운동 중 카메라 화면은 자세 분석을 위해 서버로 전송돼요. 분석에만 쓰이고 화면은 보관하지 않으며, 자세 좌표만 기록돼요.'
            : '카메라 권한이 꺼져 있어요. 설정에서 카메라를 허용한 뒤 돌아와 주세요.'}
        </Text>
        <Button
          title={permission.canAskAgain ? '카메라 허용' : '설정 열기'}
          // 영구 거부 뒤에는 requestPermission() 이 아무 일도 하지 않는다 — 버튼이 «눌러도 반응 없음» 이 되지 않게 설정 앱으로 보낸다.
          onPress={permission.canAskAgain ? requestPermission : () => { void Linking.openSettings(); }}
          testID="exercise-permission-button"
          style={{ marginTop: SPACING.xl }}
        />
      </View>
    );
  }

  // 카메라 위에 겹치는 화면(격자·배너·버튼). 두 카메라 뷰가 같이 쓴다.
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
        <View style={styles.topOverlay}>
          <TouchableOpacity
            onPress={handleBack}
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

        {cameraError && (
          <View style={styles.cameraErrorPanel}>
            <CameraIcon size={32} color={COLORS.textMuted} strokeWidth={1.75} />
            <Text style={styles.permTitle}>카메라를 열 수 없습니다</Text>
            <Text style={styles.permDesc}>
              {Platform.OS === 'web'
                ? '브라우저의 카메라 권한과 연결된 카메라를 확인해주세요.'
                : '기기의 카메라 권한과 연결 상태를 확인해주세요.'}
            </Text>
            {__DEV__ && <Text style={styles.permDesc}>{cameraError}</Text>}
            <Button
              title="다시 시도"
              onPress={() => { setCameraError(null); setCameraRetryKey((key) => key + 1); }}
              style={{ marginTop: SPACING.lg }}
            />
          </View>
        )}

        {/* 종목 선택과 측정 상태 */}
        <View style={styles.exercisePicker}>
          {([{ id: 1, name: '스쿼트' }, { id: 2, name: '전방 런지' }]).map((exercise) => (
            <TouchableOpacity
              key={exercise.id}
              accessibilityRole="button"
              accessibilityState={{ selected: exerciseId === exercise.id, disabled: isRecording || busy }}
              disabled={isRecording || busy}
              onPress={() => { setExerciseId(exercise.id); live.actions.setLunge(null); live.actions.setCameraFailed(false); }}
              style={[styles.exerciseChoice, exerciseId === exercise.id && styles.exerciseSelected]}
            >
              <Text style={styles.exerciseChoiceText}>{exercise.name}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {/* 지금 뭘 해야 하는지 — 몸이 보이는지, 준비 자세를 인식했는지, 운동 중인지 */}
        <ReadinessBanner readiness={readiness} />
        {isLunge ? (
          <View style={styles.lungePanel}>
            <Text style={styles.lungeTitle}>전방 런지 · 횟수 측정</Text>
            {isRecording && <Text style={styles.lungeSides}>{lunge ? `왼쪽 ${lunge.left_reps}회 · 오른쪽 ${lunge.right_reps}회` : '좌우 횟수 확인 중...'}</Text>}
            {!!lunge?.unassigned_reps && <Text style={styles.guideRow}>이전 {lunge.unassigned_reps}회는 좌우 정보 없이 복원되었습니다.</Text>}
            <Text style={styles.guideRow}>운동이 끝나면 깊이·상체·보폭 점수를 리포트에서 확인할 수 있어요.</Text>
          </View>
        ) : (
        <View style={styles.syncGauge}>
          {/* 색: 정석(≥ good) 라임 · 교정 필요(≥ warn) 주황 · 위험 빨강 — 기준은 종목별 관리자 설정 */}
          <Zap size={14} color={isRecording && syncRate > 0 ? liveSyncColor : COLORS.textMuted} strokeWidth={2}
            fill={isRecording && syncRate > 0 ? liveSyncColor : 'transparent'} />
          <Text style={styles.syncLabel}>싱크로율</Text>
          <View style={styles.syncBarBg}>
            {isRecording && syncRate > 0 && (
              <View style={[styles.syncBarFill, { width: `${Math.min(100, syncRate)}%`, backgroundColor: liveSyncColor }]} />
            )}
          </View>
          <Text style={[styles.syncValue, isRecording && syncRate > 0 && { color: liveSyncColor }]}>
            {isRecording && syncRate > 0 ? `${syncRate}%` : '측정 전'}
          </Text>
        </View>
        )}

        {/* 자세 결함 토스트 (AI feedback_type 응답) */}
        {(coachingNotice || lastFeedback) && (
          <View style={[styles.feedbackToast, coachingNotice?.success && styles.feedbackToastSuccess]}>
            <Zap size={14} color={coachingNotice?.success ? COLORS.success : COLORS.warning}
              strokeWidth={2} fill={coachingNotice?.success ? COLORS.success : COLORS.warning} />
            <Text style={styles.feedbackToastText}>
              {coachingNotice?.message ?? (lastFeedback ? FEEDBACK_TYPE_LABEL[lastFeedback] ?? lastFeedback : '')}
            </Text>
          </View>
        )}

        {/* AI가 완료 동작으로 판정한 횟수 */}
        <View style={styles.repCounter}>
          <Text style={styles.repValue}>{repCount}</Text>
          <Text style={styles.repLabel}>인정 횟수</Text>
          {rejectedCount > 0 && (
            <Text style={styles.rejectedLabel}>미인정 {rejectedCount}</Text>
          )}
        </View>

        {/* 촬영 가이드 (접기/펴기) */}
        <TouchableOpacity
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
            <Text style={styles.guideRow}>{isLunge ? '📐  완전한 측면(옆)에 카메라 고정 · 양쪽 무릎과 발끝이 보여야 합니다' : '📐  정면 기준 45° 위치에 카메라 고정'}</Text>
            {isLunge && <Text style={styles.guideRow}>🦵  다리를 앞뒤로 벌린 자세에서 무릎을 굽혔다 펴주세요</Text>}
            <Text style={styles.guideRow}>🧍  머리부터 발목까지 여백을 두고 촬영</Text>
            <Text style={styles.guideRow}>⏱️  시작과 종료 때 똑바로 선 자세를 2초 유지</Text>
            <Text style={styles.guideRow}>💡  밝은 조명, 단색 배경 권장</Text>
            <Text style={styles.guideRow}>🚫  무릎을 가리는 랙·기구와 여러 사람 환경은 피해주세요</Text>
          </View>
        )}

        {/* 횟수가 인식된 순간 «✓ N회» */}
        {repFlash != null && (
          <View pointerEvents="none" style={styles.repFlash}>
            <Text style={styles.repFlashText}>✓ {repFlash}회</Text>
          </View>
        )}

        {/* 3D 목각인형 시범 */}
        {demoOpen && !isRecording && (
          <View style={styles.demoPanel}>
            <View style={styles.demoHeader}>
              <Text style={styles.demoTitle}>{isLunge ? '전방 런지' : '스쿼트'} 3D 시범</Text>
              <TouchableOpacity onPress={() => setDemoOpen(false)} style={styles.demoClose} accessibilityLabel="시범 닫기">
                <X size={18} color={COLORS.text} strokeWidth={2} />
              </TouchableOpacity>
            </View>
            <MannequinDemo exercise={isLunge ? 'lunge' : 'squat'} />
          </View>
        )}

        {/* 하단: 3D 시범 + 운동 시작/종료 버튼 */}
        <View style={styles.bottomOverlay}>
          <View style={styles.bottomCenter}>
            <Text style={styles.recordHint}>
              {isRecording ? '운동 중... 끝나면 버튼을 눌러 종료하세요' : '버튼을 눌러 운동을 시작하세요'}
            </Text>
            <TouchableOpacity
              style={[
                styles.recordBtn,
                isRecording && styles.recordBtnActive,
                busy && { opacity: 0.6 },
              ]}
              onPress={handleToggleRecord}
              disabled={busy}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={isRecording ? '운동 종료' : '운동 시작'}
              testID="exercise-record-button"
            >
              <View
                style={[styles.recordDot, isRecording && styles.recordDotActive]}
              />
            </TouchableOpacity>
          </View>

          {/* 3D 시범 열기 */}
          {!isRecording && <TouchableOpacity style={styles.refVideoBtn} activeOpacity={0.7} onPress={() => setDemoOpen((open) => !open)}>
            <Box size={18} color={COLORS.primary} strokeWidth={2} />
            <Text style={styles.refVideoText}>3D 시범</Text>
          </TouchableOpacity>}
        </View>
    </>
  );

  return (
    <View style={styles.container}>
      {/* 카메라 뷰 — 좌표 입력이면 폰이 관절을 찾는 PoseCameraView, 아니면 사진 경로의 CameraView */}
      {useDevice ? (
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
      ) : (
      <CameraView
        key={cameraRetryKey}
        ref={cameraRef}
        style={styles.camera}
        facing="front"
        // 운동 중 ~3fps 로 takePictureAsync 를 계속 부르는데, 기본값(true)이면 매 촬영마다 셔터
        // 애니메이션(화면 번쩍임)이 재생된다. 분석용 프레임 캡처라 끈다(2026-10-06).
        animateShutter={false}
        pictureSize={pictureSize}
        onCameraReady={handleCameraReady}
        onMountError={(error) => setCameraError(error.message || '카메라 연결에 실패했습니다.')}
      >
        {cameraOverlay}
      </CameraView>
      )}
    </View>
  );
}
