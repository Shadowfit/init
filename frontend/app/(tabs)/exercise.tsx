import { useIsOffline } from '@/utils/network';
import { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform, Linking } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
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
} from '@/components/ui/icons';
import { COLORS, SPACING } from '@/constants/Colors';
import Button from '@/components/ui/Button';
import { styles } from '@/components/exercise/screen/styles';
import { useLiveAnalysis } from '@/components/exercise/screen/useLiveAnalysis';
import { useWorkoutSession } from '@/components/exercise/screen/useWorkoutSession';
import { useWorkoutCues } from '@/components/exercise/screen/useWorkoutCues';
import { usePoseFrameStream } from '@/components/exercise/screen/usePoseFrameStream';
import { useDevicePoseChoice } from '@/components/exercise/screen/useDevicePoseChoice';
import { useKeepScreenOn } from '@/components/exercise/screen/useKeepScreenOn';
import { PoseCameraView, isPoseCameraAvailable, type PoseErrorEvent, type PoseFrameEvent } from '@/modules/pose-camera';
import type { PoseModelVariant } from '@/lib/devicePose/model';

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
 * - components/exercise/screen/styles.ts             — 스타일
 */
export default function ExerciseScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ exerciseId?: string }>();
  // 운동 종목 — 라우트 param 우선, 기본 1(스쿼트). 추후 종목 선택 UI 추가 시 정리.
  const [exerciseId, setExerciseId] = useState(params.exerciseId === '2' ? 2 : 1);
  const isLunge = exerciseId === 2;

  const [permission, requestPermission] = useCameraPermissions();
  const [guideOpen, setGuideOpen] = useState(false);
  // 3D 목각인형 시범 패널. 카메라와 같이 돌면 폰이 버벅일 수 있어 운동 중에는 띄우지 않는다.
  const [demoOpen, setDemoOpen] = useState(false);
  // 자세 맞출 때 쓰는 3x3 격자 안내선 — 카메라 화면에 겹쳐 그리기만 한다(분석 입력에는 영향 없다)
  const [gridOn, setGridOn] = useState(false);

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

  const readiness = deriveReadiness({ isRecording, isLunge, gotResponse, aiError, offline, cameraFailed, lastSkip, visibilityCause, squat, lunge });
  const liveSyncColor = syncColorOf(syncRate, thresholds);

  const { beep, say } = useWorkoutCues({
    isRecording, isLunge, syncRate, thresholds,
    readinessTone: readiness.tone,
    feedbackTemplatesRef: session.feedbackTemplatesRef,
  });

  // 입력 방식은 세션 하나 안에서 바뀌면 안 된다 — 서버가 첫 프레임으로 세션의 입력 방식을 고정하고, 다른 쪽은 «세션 없음» 으로
  // 거절한다. 그래서 세션이 열린 순간의 방식·모델을 붙잡아 두고, 세션이 끝나야 다시 고른다. 고르는 건 기기 자동 선택(3단계):
  // 미리보기로 속도를 재 full → lite → 미지원. 읽는 중(choice null)에는 카메라를 띄워 둔다.
  const devicePose = useDevicePoseChoice({ requested: DEVICE_POSE_AVAILABLE, forced: FORCED_POSE_MODEL, sessionActive: sessionId != null });
  // device 는 늘 true 다 — 시작 요청에 inputSource: DEVICE 로 실려, AI 가 이 세션에 사진용 자리를 잡지 않던 시절의 계약을 그대로 쓴다.
  const deviceNow = { device: true, variant: devicePose.variant ?? 'full' };
  const frozenInput = useRef<typeof deviceNow | null>(null);
  startInputRef.current = deviceNow;
  if (sessionId == null) frozenInput.current = null;
  // 새로 시작한 세션이면 시작 요청에 실은 값을 쓴다(서버에 밝힌 방식과 같아야 한다). 이어하기는 지금 값.
  else if (frozenInput.current == null) frozenInput.current = session.takeStartedInput() ?? deviceNow;
  const deviceVariant = (frozenInput.current ?? deviceNow).variant;
  const isForegroundAndFocused = session.isForeground && session.isScreenFocused;

  const deviceStream = usePoseFrameStream({
    enabled: devicePose.choice !== 'unsupported', modelVariant: deviceVariant, exerciseId, busy, isRecording,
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
              + '카메라 화면은 기기 안에서만 처리돼 서버로 전송되지 않아요. 기기가 찾은 자세 좌표만 분석을 위해 서버로 보내고 기록해요.'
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

        {devicePose.modelError && (
          <View style={styles.cameraErrorPanel} testID="exercise-model-error">
            <CameraIcon size={32} color={COLORS.textMuted} strokeWidth={1.75} />
            <Text style={styles.permTitle}>자세 인식 모델을 받지 못했어요</Text>
            <Text style={styles.permDesc}>인터넷 연결을 확인한 뒤 다시 시도해 주세요.</Text>
            {__DEV__ && <Text style={styles.permDesc}>{devicePose.modelError}</Text>}
            <Button title="다시 시도" onPress={devicePose.retryModel} style={{ marginTop: SPACING.lg }} />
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
