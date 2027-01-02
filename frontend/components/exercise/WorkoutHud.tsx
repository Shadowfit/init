import { View, Text, StyleSheet, TouchableOpacity, useWindowDimensions } from 'react-native';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';
import { FEEDBACK_TYPE_LABEL } from '@/types/feedback';
import type { AiFeedbackType, LungeProgress } from '@/types/pose';
import type { ExerciseKind } from '@/components/exercise/screen/exerciseType';
import { TONE_COLOR, type Readiness } from './ReadinessBanner';
import { displayPosition, isAllDone, setLabel, type SetPlan } from '@/utils/workoutSets';
import type { CoachingNotice } from './screen/useLiveAnalysis';
import type { SyncThresholds } from '@/constants/sync';
import SyncScore from '@/components/ui/SyncScore';

export interface WorkoutMessage {
  title: string;
  detail?: string;
  color: string;
}

/**
 * 운동 중 상단에 띄울 안내 **하나**를 고른다. 떨어져서 보는 화면이라 여러 개를 작게 띄우지 않는다.
 *
 * 순서: 측정이 멈춘 상태(끊김·안 보임) > 자세 교정(4초) > 준비 단계 > 동작 안내.
 * 멈춤이 먼저인 이유: 횟수가 안 올라가는 동안에는 교정보다 «왜 안 세는지» 를 알아야 한다.
 */
export function selectWorkoutMessage(
  readiness: Readiness,
  coachingNotice: CoachingNotice | null,
  lastFeedback: AiFeedbackType | null,
): WorkoutMessage {
  const color = TONE_COLOR[readiness.tone];
  if (readiness.tone === 'error' || readiness.tone === 'warn') {
    return { title: readiness.title, detail: readiness.detail, color };
  }
  if (coachingNotice) {
    return { title: coachingNotice.message, color: coachingNotice.success ? COLORS.success : COLORS.warning };
  }
  if (lastFeedback) {
    return { title: FEEDBACK_TYPE_LABEL[lastFeedback] ?? lastFeedback, color: COLORS.warning };
  }
  // 움직이는 중에는 «운동 중» 이라는 제목보다 지금 할 동작이 필요하다.
  if (readiness.tone === 'active') return { title: readiness.detail || readiness.title, color };
  return { title: readiness.title, detail: readiness.detail, color };
}

export function WorkoutMessageCard({ message }: { message: WorkoutMessage }) {
  return (
    <View style={[styles.message, { borderColor: message.color }]} accessibilityLiveRegion="polite" testID="workout-message">
      <Text style={[styles.messageTitle, { color: message.color }]} lineBreakStrategyIOS="hangul-word" maxFontSizeMultiplier={1.2}>{message.title}</Text>
      {!!message.detail && <Text style={styles.messageDetail} lineBreakStrategyIOS="hangul-word" maxFontSizeMultiplier={1.2}>{message.detail}</Text>}
    </View>
  );
}

/** 연결이 오래 끊겼을 때의 안내. 기다리는 사람은 아무것도 안 해도 되고, 그만할 사람만 «나가기» 를 누른다. */
export function OfflineLongCard({ onLeave }: { onLeave: () => void }) {
  return (
    <View style={[styles.message, { borderColor: COLORS.error }]} accessibilityLiveRegion="polite" testID="workout-offline-long">
      <Text style={[styles.messageTitle, { color: COLORS.error }]} lineBreakStrategyIOS="hangul-word" maxFontSizeMultiplier={1.2}>인터넷 연결이 30초 넘게 끊겨 있어요</Text>
      <Text style={styles.messageDetail} lineBreakStrategyIOS="hangul-word" maxFontSizeMultiplier={1.2}>
        연결되면 자동으로 이어서 셀게요. 지금 나가도 운동은 끝나지 않아요. 10분 안에 이 화면으로 돌아오면 이어서 할 수 있어요.
      </Text>
      <View style={styles.restButtons}>
        <TouchableOpacity style={styles.restButton} onPress={onLeave} accessibilityRole="button" accessibilityLabel="운동을 끝내지 않고 나가기">
          <Text style={styles.restButtonText} maxFontSizeMultiplier={1.2}>나가기</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

interface RestCardProps {
  left: number;
  /** 다음에 할 세트 («2/3세트») */
  next: string;
  /** 세트 마지막 회차의 교정 안내 — 휴식 카드가 안내 카드를 가리므로 여기에 잠깐 같이 보여 준다 */
  notice: CoachingNotice | null;
  onExtend: () => void;
  onSkip: () => void;
}

/** 세트 사이 휴식 — 남은 시간과 다음 세트. 멀리서 보므로 숫자를 크게 둔다. */
export function RestCard({ left, next, notice, onExtend, onSkip }: RestCardProps) {
  return (
    <View style={[styles.message, { borderColor: COLORS.highlight }]} testID="workout-rest">
      <Text style={[styles.restTime, { color: COLORS.emphasis }]} maxFontSizeMultiplier={1}>휴식 {left}초</Text>
      <Text style={styles.messageDetail} lineBreakStrategyIOS="hangul-word" maxFontSizeMultiplier={1.2}>{notice?.message ?? `다음은 ${next}예요`}</Text>
      <View style={styles.restButtons}>
        <TouchableOpacity style={styles.restButton} onPress={onExtend} accessibilityRole="button" accessibilityLabel="휴식 30초 늘리기">
          <Text style={styles.restButtonText} maxFontSizeMultiplier={1.2}>+30초</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.restButton} onPress={onSkip} accessibilityRole="button" accessibilityLabel="휴식 끝내고 바로 시작">
          <Text style={styles.restButtonText} maxFontSizeMultiplier={1.2}>바로 시작</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const COUNT_MAX_FONT = 104;

/**
 * 횟수 글자 크기 — 화면 폭과 자릿수로 정한다. 숫자가 잘리면 100 이 «1» 로 읽힌다.
 * adjustsFontSizeToFit 만 믿지 않는 이유: 웹에는 없어서 실제로 잘렸다(네이티브에서는 안전망으로 같이 둔다).
 */
export function countFontSize(repCount: number, screenWidth: number): number {
  // 바깥 여백 32 + 안쪽 여백 32 + 종료 버튼 72 + 칸 사이 24 + 싱크로율 칸 약 92
  const room = screenWidth - 252;
  // 굵은 숫자 한 자의 폭은 글자 크기의 약 0.6
  return Math.max(28, Math.min(COUNT_MAX_FONT, Math.floor(room / (String(repCount).length * 0.6))));
}

interface WorkoutPanelProps {
  repCount: number;
  rejectedCount: number;
  /** 방금 횟수가 올라갔다(1.2초) — 숫자판을 초록으로 바꿔 멀리서도 «인식됐다» 를 알게 한다 */
  justCounted: boolean;
  kind: ExerciseKind;
  lunge: LungeProgress | null;
  /** 0 은 «아직 측정 전» */
  syncRate: number;
  thresholds?: SyncThresholds;
  busy: boolean;
  /** 세트 목표. null 이면 총 횟수만 보여 준다 */
  setPlan?: SetPlan | null;
  resting?: boolean;
  onStop: () => void;
  /** 탭바를 숨긴 화면에서 홈 표시줄만큼 띄운다 */
  bottomInset?: number;
}

/** 운동 중 하단 숫자판 — 횟수(크게) · 싱크로율(런지는 좌우 횟수, 푸시업은 없음) · 종료 버튼 */
export function WorkoutPanel({ repCount, rejectedCount, justCounted, kind, lunge, syncRate, thresholds, busy, setPlan = null, resting = false, onStop, bottomInset = 0 }: WorkoutPanelProps) {
  const { width } = useWindowDimensions();
  const at = setPlan ? displayPosition(setPlan, repCount, resting) : null;
  const shown = at ? at.repInSet : repCount;
  const countSize = countFontSize(shown, width);
  const remaining = setPlan ? Math.max(0, setPlan.repsPerSet - shown) : 0;
  // 목표 세트를 다 채운 뒤 더 하는 회차에는 «남음» 을 다시 세지 않는다.
  const remainingText = setPlan && isAllDone(setPlan, repCount) ? '목표 달성' : remaining > 0 ? `${remaining}회 남음` : '세트 완료';
  return (
    <View style={[styles.panel, { bottom: SPACING.lg + bottomInset }, justCounted && styles.panelCounted]} testID="workout-panel">
      <View style={styles.row}>
        <View style={styles.count} accessible accessibilityLabel={setPlan && at ? `${setLabel(setPlan, at.setNo)} ${shown}회, 목표 ${setPlan.repsPerSet}회, ${remainingText}` : `센 횟수 ${repCount}회`}>
          <Text
            style={[styles.countValue, { fontSize: countSize }, justCounted && styles.onCounted]}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1}
          >
            {shown}
          </Text>
          {setPlan && at && (
            <Text style={[styles.setText, justCounted && styles.onCounted]} maxFontSizeMultiplier={1.2}>
              {`${setLabel(setPlan, at.setNo)}\n${remainingText}`}
            </Text>
          )}
        </View>

        <View style={styles.side}>
          {kind === 'push_up' ? null : kind === 'lunge' ? (
            <>
              <Text style={styles.sideText} maxFontSizeMultiplier={1.2}>왼쪽 {lunge?.left_reps ?? 0}</Text>
              <Text style={styles.sideText} maxFontSizeMultiplier={1.2}>오른쪽 {lunge?.right_reps ?? 0}</Text>
            </>
          ) : (
            <>
              <Text style={styles.sideLabel} maxFontSizeMultiplier={1.2}>싱크로율</Text>
              {syncRate > 0
                ? (
                  <SyncScore
                    rate={syncRate}
                    thresholds={thresholds}
                    color={justCounted ? COLORS.white : undefined}
                    style={styles.sync}
                    labelStyle={styles.syncLabel}
                    stacked
                    maxFontSizeMultiplier={1}
                  />
                )
                : <Text style={styles.sideText} maxFontSizeMultiplier={1.2}>측정 전</Text>}
            </>
          )}
          {rejectedCount > 0 && (
            <Text style={[styles.rejected, justCounted && styles.onCounted]} maxFontSizeMultiplier={1.2}>횟수 제외 {rejectedCount}</Text>
          )}
        </View>

        <TouchableOpacity
          style={[styles.stop, busy && { opacity: 0.6 }]}
          onPress={onStop}
          disabled={busy}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="운동 종료"
          accessibilityState={{ disabled: busy }}
          testID="exercise-record-button"
        >
          <View style={styles.stopDot} />
        </TouchableOpacity>
      </View>
      {setPlan && isAllDone(setPlan, repCount) && (
        <Text style={styles.note}>목표한 {setPlan.sets}세트를 모두 끝냈어요. 종료 버튼을 누르면 리포트를 볼 수 있어요.</Text>
      )}
      {kind === 'lunge' && !!lunge?.unassigned_reps && (
        <Text style={styles.note}>이전 {lunge.unassigned_reps}회는 좌우 정보 없이 이어 왔어요.</Text>
      )}
    </View>
  );
}

// 글자 크기는 «폰을 세워 두고 2~3m 떨어져서» 를 가정했다. Claude 선택(사용자 미확정) — 실기기에서 거리별로 재지 않았다.
const styles = StyleSheet.create({
  message: {
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.md,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 3,
    backgroundColor: 'rgba(0,0,0,0.78)',
    gap: SPACING.xs,
  },
  messageTitle: { fontSize: 26, lineHeight: 34, fontWeight: '700', textAlign: 'center' },
  restTime: { fontSize: 44, lineHeight: 52, fontWeight: '700', textAlign: 'center', fontVariant: ['tabular-nums'] },
  restButtons: { flexDirection: 'row', justifyContent: 'center', gap: SPACING.md, marginTop: SPACING.sm },
  restButton: { minHeight: 48, justifyContent: 'center', paddingHorizontal: SPACING.xl, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.white },
  restButtonText: { fontSize: 18, fontWeight: '700', color: COLORS.white },
  setText: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.white, paddingBottom: SPACING.xs },
  messageDetail: { fontSize: 18, lineHeight: 25, fontWeight: '600', color: COLORS.text, textAlign: 'center' },

  panel: {
    position: 'absolute',
    left: SPACING.lg,
    right: SPACING.lg,
    bottom: SPACING.lg,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.xl,
    backgroundColor: 'rgba(0,0,0,0.78)',
  },
  // 흰 글자와 대비가 나도록 COLORS.success 보다 어두운 초록
  panelCounted: { backgroundColor: '#1B6E2B' },
  onCounted: { color: COLORS.white },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  count: { flex: 1 },
  countValue: { lineHeight: 116, fontWeight: '700', color: COLORS.emphasis, fontVariant: ['tabular-nums'] },
  side: { alignItems: 'center', gap: 2 },
  sideLabel: { fontSize: FONT_SIZE.md, fontWeight: '600', color: COLORS.white },
  sideText: { fontSize: FONT_SIZE.xl, fontWeight: '700', color: COLORS.white },
  sync: { fontSize: 36, lineHeight: 42, fontWeight: '700', fontVariant: ['tabular-nums'] },
  syncLabel: { fontSize: FONT_SIZE.lg, fontWeight: '700' },
  rejected: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.warning },
  stop: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 4,
    borderColor: COLORS.white,
    backgroundColor: COLORS.error,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stopDot: { width: 26, height: 26, borderRadius: 5, backgroundColor: COLORS.white },
  note: { fontSize: FONT_SIZE.sm, color: COLORS.white, textAlign: 'center', paddingBottom: SPACING.xs },
});
