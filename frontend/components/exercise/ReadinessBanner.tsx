import { View, Text, StyleSheet } from 'react-native';
import { COLORS, FONT_SIZE, RADIUS } from '@/constants/Colors';
import type { LungeProgress, PoseSkipReason, SquatProgress } from '@/types/pose';
import type { ExerciseKind } from '@/components/exercise/screen/exerciseType';
import type { VisibilityCause } from '@/lib/visibilityCause';

export type ReadinessTone = 'idle' | 'wait' | 'warn' | 'ready' | 'active' | 'error';

export interface Readiness {
  tone: ReadinessTone;
  title: string;
  detail?: string;
  /** 0: 운동 전, 1: 몸이 보이게 서기, 2: 똑바로 서기, 3: 준비 완료·운동 중 */
  step: 0 | 1 | 2 | 3;
}

interface ReadinessInput {
  isRecording: boolean;
  /** 종료를 눌렀지만 서버에 아직 알리지 못해 다시 보내는 중 */
  ending?: boolean;
  kind: ExerciseKind;
  /** AI 응답을 한 번이라도 받았는가 */
  gotResponse: boolean;
  /** AI 에 연결하지 못했다(네트워크/서버) */
  aiError: boolean;
  /** 기기 인터넷이 끊겼다(NetInfo). 이 동안 운동 화면은 프레임을 보내지 않는다 — 횟수 집계가 멈춘다 */
  offline?: boolean;
  /** 가장 최근 프레임을 카메라에서 가져오지 못했다. 이 동안은 AI 에 보낼 것이 없어 횟수 집계가 멈춘다 */
  cameraFailed?: boolean;
  /** 가장 최근 «판정에 못 들어간» 사유. 정상 판정이 오면 null */
  lastSkip: PoseSkipReason | null;
  /** lastSkip 이 LOW_VISIBILITY 일 때 그 원인(#596). 없으면 예전 문구(«뒤로 물러나») */
  visibilityCause?: VisibilityCause | null;
  squat: SquatProgress | null;
  lunge: LungeProgress | null;
}

/** 관절 모델을 받기 전 — 이 동안은 시작 버튼을 막는다. 앱은 처음 한 번 내려받고, 그 뒤에는 금방 지나간다. */
export const MODEL_PREPARING: Readiness = {
  tone: 'wait', step: 0, title: '자세 인식 모델을 준비하고 있어요', detail: '처음에는 내려받느라 조금 걸릴 수 있어요. 준비되면 시작할 수 있어요.',
};

/**
 * 지금 사용자가 무엇을 해야 하는지를 AI 응답에서 계산한다 (2026-10-06).
 *
 * 우선순위: 기기 오프라인 > 카메라 프레임 실패 > 연결 문제 > 사람/하체가 안 보임 > 스쿼트·런지 단계.
 * 카메라 실패가 AI 연결 문제보다 먼저인 이유: 프레임이 없으면 AI 에 보내지도 않아서 aiError 는 직전 값 그대로다.
 * 오프라인이 AI 연결 문제보다 먼저인 이유: 끊긴 동안은 프레임을 아예 안 보내서(운동 화면) «AI 서버를
 * 확인하고 있어요» 가 사실이 아니다 — 사용자가 할 일은 서버가 아니라 자기 와이파이·데이터를 보는 것이다. 안 보이는 동안에는 단계 정보가
 * 낡았을 수 있어서(카운터가 마지막으로 본 값) «안 보임» 이 항상 먼저다.
 */
export function deriveReadiness(i: ReadinessInput): Readiness {
  if (i.ending) {
    return { tone: 'wait', step: 0, title: '운동 종료를 기다리고 있어요', detail: '연결되면 자동으로 종료하고 리포트를 보여드려요. 지금까지 센 횟수는 그대로예요.' };
  }
  if (!i.isRecording) {
    return { tone: 'idle', step: 0, title: '운동 시작 전', detail: '전신이 보이게 폰을 세워두고, 아래 버튼을 눌러 운동을 시작하세요.' };
  }
  if (i.offline) {
    return { tone: 'error', step: 1, title: '인터넷 연결이 끊겼어요', detail: '횟수 집계를 잠시 멈췄어요. 연결되면 자동으로 이어서 셀게요.' };
  }
  if (i.cameraFailed) {
    return { tone: 'error', step: 1, title: '카메라 영상을 가져오지 못했어요', detail: '카메라 상태를 확인해주세요. 영상이 다시 들어오면 이어서 셀게요.' };
  }
  if (i.aiError) {
    return { tone: 'error', step: 1, title: '연결이 불안정해요', detail: '인터넷이 약하거나 서버가 잠시 바빠요. 연결되면 자동으로 이어서 셀게요.' };
  }
  if (!i.gotResponse) {
    return { tone: 'wait', step: 1, title: '카메라 연결 중…', detail: '잠시만 기다려주세요.' };
  }
  if (i.lastSkip === 'NO_POSE') {
    return { tone: 'warn', step: 1, title: '사람이 보이지 않아요', detail: '카메라 앞에 서서 머리부터 발끝까지 화면에 들어오게 해주세요.' };
  }
  if (i.lastSkip === 'TARGET_CHANGED') {
    return { tone: 'warn', step: 1, title: '다른 사람이 보여요', detail: '화면에 한 명만 들어오게 하고, 거울을 등지고 서주세요.' };
  }
  if (i.kind === 'push_up' && i.lastSkip === 'LOW_VISIBILITY') {
    return i.visibilityCause === 'UNCLEAR'
      ? { tone: 'warn', step: 1, title: '팔이 흐릿하게 보여요', detail: '조명을 밝게 하고, 팔을 가리는 물건을 치워 주세요.' }
      : { tone: 'warn', step: 1, title: '어깨·팔꿈치·손이 잘 안 보여요', detail: '폰을 조금 더 멀리 두고 옆모습 전체가 보이게 해주세요.' };
  }
  if (i.lastSkip === 'LOW_VISIBILITY' && i.visibilityCause === 'UNCLEAR') {
    // 관절이 화면 안에 있는데 흐릿하다 — 물러나도 안 고쳐진다. 어둡거나 무언가 가리고 있다(#596)
    return { tone: 'warn', step: 1, title: '무릎·발목이 흐릿하게 보여요', detail: '조명을 밝게 하거나 밝은 곳으로 옮기고, 무릎을 가리는 물건을 치워 주세요.' };
  }
  if (i.lastSkip === 'LOW_VISIBILITY') {
    return { tone: 'warn', step: 1, title: '무릎·발목이 잘 안 보여요', detail: '뒤로 물러나 발끝까지 화면에 들어오게 서주세요.' };
  }
  if (i.kind === 'push_up') {
    return { tone: 'ready', step: 3, title: '푸시업을 시작하세요', detail: '옆모습이 보이게 엎드려, 팔꿈치를 깊이 굽혔다 끝까지 펴세요.' };
  }
  if (i.kind === 'lunge') {
    if (i.lunge?.phase === 'returning' || i.lunge?.phase === 'descending') {
      return { tone: 'active', step: 3, title: '운동 중', detail: i.lunge.guidance };
    }
    return { tone: 'ready', step: 3, title: '준비 완료', detail: '다리를 앞뒤로 벌리고 무릎을 굽혔다 펴세요.' };
  }
  switch (i.squat?.stage) {
    case 'ready':
      return { tone: 'ready', step: 3, title: '준비 완료', detail: '이제 스쿼트를 시작하세요.' };
    case 'descending':
    case 'bottom':
      return { tone: 'active', step: 3, title: '운동 중', detail: i.squat.guidance };
    case 'waiting_for_standing':
      return { tone: 'wait', step: 2, title: '똑바로 서 주세요', detail: i.squat.guidance };
    default:
      return { tone: 'wait', step: 2, title: '자세를 확인하고 있어요', detail: '똑바로 선 채로 잠시 기다려주세요.' };
  }
}

export const TONE_COLOR: Record<ReadinessTone, string> = {
  idle: 'rgba(255,255,255,0.35)',
  wait: COLORS.progress,
  warn: COLORS.warning,
  ready: COLORS.success,
  active: COLORS.progress,
  error: COLORS.error,
};

const STEP_LABELS = ['전신 보이기', '똑바로 서기', '운동 시작'];

export default function ReadinessBanner({ readiness }: { readiness: Readiness }) {
  const color = TONE_COLOR[readiness.tone];
  return (
    <View style={[styles.banner, { borderColor: color }]} accessibilityLiveRegion="polite">
      {readiness.step > 0 && (
        <View style={styles.steps}>
          {STEP_LABELS.map((label, index) => {
            const done = readiness.step >= index + 1;
            return (
              <View key={label} style={styles.step}>
                <View style={[styles.dot, done && { backgroundColor: color, borderColor: color }]}>
                  <Text style={[styles.dotText, done && styles.dotTextDone]}>{done && readiness.step > index + 1 ? '✓' : index + 1}</Text>
                </View>
                <Text style={[styles.stepLabel, done && { color: COLORS.text }]}>{label}</Text>
              </View>
            );
          })}
        </View>
      )}
      <Text style={[styles.title, { color }]}>{readiness.title}</Text>
      {!!readiness.detail && <Text style={styles.detail}>{readiness.detail}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: 20,
    marginTop: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: RADIUS.md,
    borderWidth: 2,
    backgroundColor: 'rgba(0,0,0,0.72)',
    gap: 6,
  },
  steps: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotText: { color: 'rgba(255,255,255,0.5)', fontSize: 12, fontWeight: '700' },
  dotTextDone: { color: COLORS.onProgress },
  stepLabel: { color: 'rgba(255,255,255,0.5)', fontSize: FONT_SIZE.xs, fontWeight: '600' },
  title: { fontSize: FONT_SIZE.lg, fontWeight: '700' },
  detail: { color: COLORS.text, fontSize: FONT_SIZE.sm, lineHeight: 20 },
});
