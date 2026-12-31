import { useEffect } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import Button from '@/components/ui/Button';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';
import type { ExerciseKind } from '@/components/exercise/screen/exerciseType';
import { cameraCheckText, type CameraCheckStatus } from '@/utils/cameraCheck';

const COLOR: Record<CameraCheckStatus, string> = {
  WAITING: COLORS.white,
  NO_PERSON: COLORS.white,
  OUT_OF_FRAME: COLORS.warning,
  UNCLEAR: COLORS.warning,
  NOT_PLANK: COLORS.warning,
  FRONT: COLORS.warning,
  OK: COLORS.success,
};

type Props = {
  status: CameraCheckStatus;
  kind: ExerciseKind;
  cameraFailed: boolean;
  onSkip: () => void;
  onCancel: () => void;
  bottomInset?: number;
};

/**
 * 첫 운동 전 카메라 위치 확인 화면 — 사람 모양 틀과 지금 고칠 것 하나를 크게 보여 준다.
 * 시작을 막지 않는다: 판단이 틀릴 수 있어 «건너뛰고 시작» 이 늘 눌린다.
 */
export default function CameraCheckOverlay({ status, kind, cameraFailed, onSkip, onCancel, bottomInset = 0 }: Props) {
  const color = COLOR[status];
  const text = cameraFailed && status === 'WAITING'
    ? { title: '카메라를 쓸 수 없어요', detail: '카메라를 쓰는 다른 앱을 닫고 다시 시도해 주세요.' }
    : cameraCheckText(status, kind);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCancel();
      return true;
    });
    return () => sub.remove();
  }, [onCancel]);

  return (
    <View style={styles.fill} pointerEvents="box-none" testID="camera-check">
      <View style={[styles.card, { borderColor: color }]} accessibilityLiveRegion="polite">
        <Text style={styles.step}>카메라 위치 확인</Text>
        <Text style={[styles.title, { color }]} lineBreakStrategyIOS="hangul-word" maxFontSizeMultiplier={1.2}>{text.title}</Text>
        <Text style={styles.detail} lineBreakStrategyIOS="hangul-word" maxFontSizeMultiplier={1.2}>{text.detail}</Text>
      </View>
      <View style={styles.figure} pointerEvents="none">
        {/* 선 사람 모양이라 엎드려 하는 푸시업에는 그리지 않는다 */}
        {kind !== 'push_up' && <Svg width="100%" height="100%" viewBox="0 0 100 240">
          <Circle cx={50} cy={22} r={16} stroke={color} strokeWidth={2} strokeDasharray="6 4" fill="none" />
          <Path
            d="M50 42 C30 42 24 50 23 64 L18 122 L28 124 L34 78 L36 128 L32 232 L46 232 L50 146 L54 232 L68 232 L64 128 L66 78 L72 124 L82 122 L77 64 C76 50 70 42 50 42 Z"
            stroke={color} strokeWidth={2} strokeDasharray="6 4" strokeLinejoin="round" fill="none"
          />
        </Svg>}
      </View>
      <View style={[styles.bottom, { paddingBottom: 30 + bottomInset }]}>
        <Text style={styles.hint}>
          {kind === 'push_up' ? '폰은 몸의 완전한 옆에, 바닥 가까이 두세요. 머리부터 발끝까지 들어와야 해요.'
            : kind === 'lunge' ? '폰은 몸의 완전한 옆에 두세요. 두 다리가 다 보여야 해요.' : '폰은 몸의 정면에서 45도 비낀 곳이나 옆에 두세요.'}
        </Text>
        <Button title="건너뛰고 시작" variant="outline" size="md" onPress={onSkip} testID="camera-check-skip" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  card: {
    marginHorizontal: SPACING.xl,
    marginTop: SPACING.md,
    padding: SPACING.lg,
    borderRadius: RADIUS.md,
    borderWidth: 2,
    backgroundColor: 'rgba(0,0,0,0.72)',
    gap: SPACING.xs,
  },
  step: { color: COLORS.textSecondary, fontSize: FONT_SIZE.sm, fontWeight: '600' },
  title: { fontSize: FONT_SIZE.title, fontWeight: '700' },
  detail: { color: COLORS.text, fontSize: FONT_SIZE.md, lineHeight: 22 },
  figure: { flex: 1, marginVertical: SPACING.md },
  bottom: {
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.md,
    paddingBottom: 30,
    backgroundColor: 'rgba(0,0,0,0.72)',
    gap: SPACING.md,
  },
  hint: { color: COLORS.text, fontSize: FONT_SIZE.sm, lineHeight: 20, textAlign: 'center' },
});
