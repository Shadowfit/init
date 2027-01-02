import { devError } from '@/utils/devLog';
import { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Alert } from '@/utils/alert';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ChevronLeft,
  Dumbbell,
  Ruler,
  Weight,
  UserCog,
  Sprout,
  Crosshair,
  Apple,
  HeartPulse,
  type LucideIcon,
} from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import LoadError from '@/components/ui/LoadError';
import NumberStepper from '@/components/ui/NumberStepper';
import Loading from '@/components/ui/Loading';
import { consentService } from '@/services/consentService';
import { CONSENT_VERSION } from '@/constants/consent';
import { openLegalDocument } from '@/utils/legalLinks';
import type {
  WorkoutLevel,
  SelectedPersona,
  OnboardingData,
} from '@/types/user';
import { memberService } from '@/services/memberService';
import { queryClient, queryKeys } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { errorShape } from '@/utils/apiError';

const TOTAL_STEPS = 4; // 레벨·키·몸무게·페르소나 (기준 영상 선택은 #802 로 없어졌다)
// 마이페이지에서 한 항목만 고칠 때의 `?field=` 값 — 순서가 단계 번호다.
const FIELDS = ['level', 'height', 'weight', 'persona'] as const;
const FIELD_TITLES = ['운동 수준', '키', '현재 몸무게', '트레이너 페르소나'];
const HEIGHT_RANGE = { min: 100, max: 220 };
const WEIGHT_RANGE = { min: 30, max: 150 };
const inRange = (v: number | null, r: { min: number; max: number }) => v !== null && v >= r.min && v <= r.max;

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const userEmail = useAuthStore((s) => s.user?.email);
  const markOnboardingCompleted = useAuthStore((s) => s.markOnboardingCompleted);
  const { field } = useLocalSearchParams<{ field?: string }>();
  const fieldStep = FIELDS.findIndex((f) => f === field);
  const single = fieldStep >= 0; // 마이페이지에서 한 항목만 고치러 들어왔다
  const [step, setStep] = useState(single ? fieldStep : 0);
  const [submitting, setSubmitting] = useState(false);
  // 건강정보(키·몸무게) 수집·이용 동의 — 일반 가입 동의와 분리해 몸 정보를 받기 직전에 따로 받는다.
  const [healthConsent, setHealthConsent] = useState(false);
  // null = 아직 모름 — 알기 전에 동의 칸을 띄우면 떴다가 사라진다.
  const [agreedBefore, setAgreedBefore] = useState<boolean | null>(null);
  // 백엔드 OnboardingRequestDto 와 키 이름 일치
  const [data, setData] = useState<OnboardingData>({
    workoutLevel: null,
    height: null,
    weight: null,
    persona: null,
  });

  const [loadState, setLoadState] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [loadAttempt, setLoadAttempt] = useState(0);

  // 저장된 값으로 채운 뒤에 고르게 한다. 신규 회원도 서버는 200 과 빈 값으로 답하므로 실패는 정말 못 불러온 것이다.
  // 그때 빈 칸을 보여 주면 이미 저장된 키·몸무게를 모른 채 새로 적게 된다.
  // 없는 값은 비워 둔다 — 기본값을 채워 두면 그대로 넘겨 남의 몸으로 칼로리가 계산된다.
  useEffect(() => {
    if (!userEmail) return;
    let stale = false;
    memberService
      .getOnboarding(userEmail)
      .then((res) => {
        if (stale) return;
        const existing = res.data;
        setData({
          workoutLevel: existing.workoutLevel ?? null,
          height: existing.height ?? null,
          weight: existing.weight ?? null,
          persona: existing.selectedPersona ?? null,
        });
        setLoadState('ready');
      })
      .catch(() => {
        if (!stale) setLoadState('failed');
      });
    return () => { stale = true; };
  }, [userEmail, loadAttempt]);

  // 이미 건강정보에 동의한 회원(마이페이지에서 수정 진입 등)은 체크된 채로 시작한다.
  useEffect(() => {
    if (!userEmail) return;
    consentService
      .getStatus()
      .then((res) => {
        const { agreed, current } = res.data;
        if (agreed.some((a) => a.type === 'HEALTH_INFO' && a.version === current.HEALTH_INFO)) {
          setHealthConsent(true);
          setAgreedBefore(true);
        } else {
          setAgreedBefore(false);
        }
      })
      .catch(() => {
        setAgreedBefore(false);
        // 현황을 못 읽으면 체크 안 된 채로 둔다 — 사용자가 직접 동의하면 된다.
      });
  }, [userEmail]);

  const retryLoad = () => {
    setLoadState('loading');
    setLoadAttempt((n) => n + 1);
  };

  const canNext = () => {
    switch (step) {
      case 0: return data.workoutLevel !== null && (!single || healthConsent);
      case 1: return healthConsent && inRange(data.height, HEIGHT_RANGE); // 키 — 건강정보 동의가 있어야 다음
      case 2: return (!single || healthConsent) && inRange(data.weight, WEIGHT_RANGE);
      case 3: return data.persona !== null;
      default: return false;
    }
  };

  /** «다음» 이 눌리지 않는 이유 — 눌리면 undefined */
  const blockedReason = () => {
    if (canNext()) return undefined;
    if (step === 0) return data.workoutLevel === null ? '운동 수준을 골라주세요' : '건강정보 동의에 체크해주세요';
    if (step === 3) return '트레이너 스타일을 골라주세요';
    if (!healthConsent && (step === 1 || single)) return '건강정보 동의에 체크해주세요';
    const [name, unit, range] = step === 1 ? ['키를', 'cm', HEIGHT_RANGE] as const : ['몸무게를', 'kg', WEIGHT_RANGE] as const;
    return `${name} ${range.min}~${range.max}${unit} 사이로 입력해주세요`;
  };

  const closeEdit = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/mypage'));

  const showSaveError = (caught: unknown) => {
    const e = errorShape(caught);
    devError('[onboarding patch] status=', e.response?.status, 'data=', e.response?.data);
    const msg = e.response?.data?.message || '설정을 저장하지 못했어요. 잠시 후 다시 시도해주세요.';
    Alert.alert('설정을 저장하지 못했어요', msg);
  };

  // 한 항목만 저장한다 — 서버는 보낸 값만 바꾼다. 트레이너 스타일은 건강정보가 아니라 동의를 묻지 않는다.
  const handleSaveField = async () => {
    if (!userEmail) return;
    setSubmitting(true);
    try {
      if (field !== 'persona') {
        await consentService.record([{ type: 'HEALTH_INFO', version: CONSENT_VERSION.HEALTH_INFO }]);
      }
      await memberService.updateOnboarding(userEmail, {
        ...(field === 'level' && { workoutLevel: data.workoutLevel ?? undefined }),
        ...(field === 'height' && { height: data.height ?? undefined }),
        ...(field === 'weight' && { weight: data.weight ?? undefined }),
        ...(field === 'persona' && { selectedPersona: data.persona ?? undefined }),
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.onboardingAll });
      // 추천은 운동 수준에서 나온다.
      void queryClient.invalidateQueries({ queryKey: queryKeys.nextSession });
      closeEdit();
    } catch (caught) {
      showSaveError(caught);
    } finally {
      setSubmitting(false);
    }
  };

  const handleNext = async () => {
    if (single) return handleSaveField();
    if (step < TOTAL_STEPS - 1) {
      setStep(step + 1);
      return;
    }

    // 마지막 step → 백엔드에 PATCH
    if (!userEmail) {
      Alert.alert('다시 로그인해주세요', '로그인 정보를 찾지 못했어요.');
      router.replace('/(auth)/login');
      return;
    }
    if (!data.workoutLevel || !data.persona || data.height === null || data.weight === null) {
      Alert.alert('아직 고르지 않은 항목이 있어요', '모든 항목을 선택해주세요.');
      return;
    }

    setSubmitting(true);
    try {
      // 키·몸무게를 보내기 전에 건강정보 동의를 기록한다(멱등 — 이미 했어도 안전하다). 서버가 동의를 강제하는 중이면
      // 이 기록이 없을 때 몸 정보 저장을 거절한다.
      await consentService.record([{ type: 'HEALTH_INFO', version: CONSENT_VERSION.HEALTH_INFO }]);
      await memberService.updateOnboarding(userEmail, {
        selectedPersona: data.persona,
        workoutLevel: data.workoutLevel,
        height: data.height,
        weight: data.weight,
      });
      // 마이페이지가 이 값을 5분 캐시한다 — 고쳤으니 낡은 값이 보이지 않게 버린다.
      queryClient.invalidateQueries({ queryKey: queryKeys.onboardingAll });
      // 추천은 운동 수준에서 나온다.
      void queryClient.invalidateQueries({ queryKey: queryKeys.nextSession });
      markOnboardingCompleted(); // 가드가 (onboarding) 으로 다시 안 빠지게
      router.replace('/(tabs)');
    } catch (caught) {
      showSaveError(caught);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBack = () => {
    if (step > 0) setStep(step - 1);
  };

  // 한 항목 수정에서 아직 건강정보에 동의하지 않았으면(거뒀으면) 그 화면에서 받는다.
  const askConsentHere = single && agreedBefore === false && (step === 0 || step === 2);
  const consentBox = <HealthConsent checked={healthConsent} onChange={setHealthConsent} />;

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* 상단 — 가입 온보딩은 진행 막대, 한 항목 수정은 제목 */}
      <View style={styles.header}>
        {single || step > 0 ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="뒤로가기"
            onPress={single ? closeEdit : handleBack}
            style={styles.backBtn}
          >
            <ChevronLeft size={20} color={COLORS.text} strokeWidth={2} />
          </TouchableOpacity>
        ) : (
          <View style={styles.backBtn} />
        )}
        {single ? (
          <>
            <Text style={styles.editTitle} accessibilityRole="header">{FIELD_TITLES[fieldStep]} 수정</Text>
            <View style={styles.backBtn} />
          </>
        ) : (
          <>
            <View style={styles.progressBar}>
              {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
                <View
                  key={i}
                  style={[styles.progressDot, i <= step && styles.progressDotActive]}
                />
              ))}
            </View>
            <Text style={styles.stepText}>{step + 1}/{TOTAL_STEPS}</Text>
          </>
        )}
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {loadState === 'loading' && <Loading />}
        {loadState === 'failed' && (
          <LoadError message="저장된 정보를 불러오지 못했어요." onRetry={retryLoad} />
        )}
        {loadState === 'ready' && step === 0 && <StepLevel data={data} setData={setData} />}
        {loadState === 'ready' && step === 1 && (
          <StepHeight data={data} setData={setData}>
            {(!single || agreedBefore === false) && consentBox}
          </StepHeight>
        )}
        {loadState === 'ready' && step === 2 && <StepWeight data={data} setData={setData} />}
        {loadState === 'ready' && step === 3 && <StepPersona data={data} setData={setData} />}
        {loadState === 'ready' && askConsentHere && consentBox}
      </ScrollView>

      {/* 하단 버튼 */}
      {loadState === 'ready' && (
        <View style={[styles.footer, { paddingBottom: SPACING.lg + insets.bottom }]}>
          {blockedReason() && <Text style={styles.blockedReason} accessibilityLiveRegion="polite">{blockedReason()}</Text>}
          <Button
            title={single ? '저장' : step === TOTAL_STEPS - 1 ? '완료' : '다음'}
            onPress={handleNext}
            disabled={!canNext() || submitting}
            loading={submitting}
            testID="onboarding-next"
          />
        </View>
      )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ─── Step 1: 운동 수준 ──────────────────────────────
// 백엔드 WorkoutLevel: STARTER < BEGINNER < INTERMEDIATE < ADVANCED < EXPERT
const LEVELS: { key: WorkoutLevel; label: string; desc: string }[] = [
  { key: 'STARTER', label: '입문', desc: '운동 자세, 운동 루틴 등 아무것도 몰라요' },
  { key: 'BEGINNER', label: '초급', desc: '자세는 조금 알지만 무슨 운동을 해야 할지 몰라요' },
  { key: 'INTERMEDIATE', label: '중급', desc: '운동 자세를 잘 알고, 나만의 루틴이 있어요' },
  { key: 'ADVANCED', label: '고급', desc: '운동을 직업으로 삼을 만큼의 지식이 있어요' },
  { key: 'EXPERT', label: '전문가', desc: '운동 선수급의 지식과 경험을 갖고 있어요' },
];

function StepLevel({
  data,
  setData,
}: {
  data: OnboardingData;
  setData: React.Dispatch<React.SetStateAction<OnboardingData>>;
}) {
  return (
    <View>
      <View style={styles.stepIconWrap}>
        <Dumbbell size={28} color={COLORS.decor} strokeWidth={2} />
      </View>
      <Text style={styles.stepTitle}>운동 수준이 어떻게 되시나요?</Text>
      <Text style={styles.stepDesc}>적절한 운동 추천에 필요해요. 외부에 공개되지 않아요.</Text>

      {LEVELS.map((level) => (
        <TouchableOpacity
          accessibilityRole="radio"
          accessibilityState={{ checked: data.workoutLevel === level.key }}
          key={level.key}
          style={[
            styles.optionCard,
            data.workoutLevel === level.key && styles.optionCardActive,
          ]}
          onPress={() => setData({ ...data, workoutLevel: level.key })}
          testID={`onboarding-level-${level.key}`}
          activeOpacity={0.7}
        >
          <Text style={[styles.optionLabel, data.workoutLevel === level.key && styles.optionLabelActive]}>
            {level.label}
          </Text>
          <Text style={styles.optionDesc}>{level.desc}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

// ─── Step 1: 키 ─────────────────────────────
// 백엔드 OnboardingRequestDto.height 와 매핑
function StepHeight({
  data,
  setData,
  children,
}: {
  data: OnboardingData;
  setData: React.Dispatch<React.SetStateAction<OnboardingData>>;
  children?: React.ReactNode;
}) {
  return (
    <View>
      <View style={styles.stepIconWrap}>
        <Ruler size={28} color={COLORS.decor} strokeWidth={2} />
      </View>
      <Text style={styles.stepTitle}>키가 어떻게 되시나요?</Text>
      <Text style={styles.stepDesc}>
        정확한 운동 강도와 칼로리 계산에 사용돼요. 외부에 공개되지 않아요.
      </Text>

      <NumberStepper
        label="키(cm)"
        unit="cm"
        {...HEIGHT_RANGE}
        value={data.height}
        onChange={(height) => setData((d) => ({ ...d, height }))}
        testID="onboarding-height-input"
      />
      {children}
    </View>
  );
}

// 건강정보 동의 — 키·몸무게는 건강에 관한 정보라 일반 가입 동의와 분리해 받는다
function HealthConsent({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.healthConsent}>
      <Checkbox
        checked={checked}
        onToggle={() => onChange(!checked)}
        label="키·몸무게 등 건강정보 수집·이용에 동의합니다"
        testID="onboarding-health-consent"
        tag="필수"
        onView={() => openLegalDocument('privacy')}
      />
      <Text style={styles.healthConsentHint}>
        운동 강도와 칼로리 계산에만 쓰여요. 마이페이지에서 언제든 동의를 거둘 수 있고, 거두거나 탈퇴하면 삭제돼요.
      </Text>
    </View>
  );
}

// ─── Step 2: 몸무게 ─────────────────────────────
// 백엔드 OnboardingRequestDto.weight 와 매핑. 칼로리 계산(CalorieEstimator)이 이 값을 «현재 체중» 으로 쓰므로 목표가 아니라 현재를 묻는다.
function StepWeight({
  data,
  setData,
}: {
  data: OnboardingData;
  setData: React.Dispatch<React.SetStateAction<OnboardingData>>;
}) {
  return (
    <View>
      <View style={styles.stepIconWrap}>
        <Weight size={28} color={COLORS.decor} strokeWidth={2} />
      </View>
      <Text style={styles.stepTitle}>현재 몸무게가 어떻게 되시나요?</Text>

      <Text style={styles.stepDesc}>운동으로 소모한 칼로리를 계산할 때 사용해요. 외부에 공개되지 않아요.</Text>

      <NumberStepper
        label="현재 몸무게(kg)"
        unit="kg"
        {...WEIGHT_RANGE}
        value={data.weight}
        onChange={(weight) => setData((d) => ({ ...d, weight }))}
        testID="onboarding-weight-input"
      />
    </View>
  );
}

// ─── Step 3: 트레이너 페르소나 ───────────────────────
// 백엔드 SelectedPersona: BEGINNER, ADVANCED, DIET, REHAB
const PERSONAS: { key: SelectedPersona; Icon: LucideIcon; label: string; desc: string }[] = [
  { key: 'BEGINNER', Icon: Sprout, label: '헬린이', desc: '친절하고 격려하는 초보 친화 코치' },
  { key: 'ADVANCED', Icon: Crosshair, label: 'FM 교관', desc: '엄격하고 체계적인 군대식 트레이너' },
  { key: 'DIET', Icon: Apple, label: '다이어터', desc: '가볍고 부담 없는 말투로 안내' },
  { key: 'REHAB', Icon: HeartPulse, label: '천천히 코치', desc: '무리하지 않게, 천천히 안내' },
];

function StepPersona({
  data,
  setData,
}: {
  data: OnboardingData;
  setData: React.Dispatch<React.SetStateAction<OnboardingData>>;
}) {
  return (
    <View>
      <View style={styles.stepIconWrap}>
        <UserCog size={28} color={COLORS.decor} strokeWidth={2} />
      </View>
      <Text style={styles.stepTitle}>어떤 트레이너 스타일을 원하시나요?</Text>
      <Text style={styles.stepDesc}>페르소나에 따라 피드백 방식이 달라져요.</Text>

      {PERSONAS.map((p) => {
        const isActive = data.persona === p.key;
        return (
          <TouchableOpacity
            accessibilityRole="radio"
            accessibilityState={{ checked: isActive }}
            key={p.key}
            style={[styles.optionCard, isActive && styles.optionCardActive]}
            onPress={() => setData({ ...data, persona: p.key })}
            testID={`onboarding-persona-${p.key}`}
            activeOpacity={0.7}
          >
            <View style={styles.personaRow}>
              <View style={styles.personaIconWrap}>
                <p.Icon
                  size={28}
                  color={isActive ? COLORS.selected : COLORS.textSecondary}
                  strokeWidth={2}
                />
              </View>
              <View>
                <Text style={[styles.optionLabel, isActive && styles.optionLabelActive]}>
                  {p.label}
                </Text>
                <Text style={styles.optionDesc}>{p.desc}</Text>
              </View>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, paddingHorizontal: SPACING.xxl, paddingBottom: SPACING.xxl },
  flex: { flex: 1 },
  editTitle: { flex: 1, textAlign: 'center', fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  backBtn: { width: 44, minHeight: 44, justifyContent: 'center' },
  progressBar: { flex: 1, flexDirection: 'row', gap: 6, marginHorizontal: SPACING.md },
  progressDot: {
    flex: 1,
    height: 4,
    backgroundColor: COLORS.surfaceLight,
    borderRadius: 2,
  },
  progressDotActive: { backgroundColor: COLORS.progress },
  stepText: { color: COLORS.textSecondary, fontSize: FONT_SIZE.sm, width: 32, textAlign: 'right' },

  // Step common
  stepIcon: { fontSize: 28, marginTop: SPACING.xl, marginBottom: SPACING.md },
  stepIconWrap: { marginTop: SPACING.xl, marginBottom: SPACING.md },
  stepTitle: {
    fontSize: FONT_SIZE.xl,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: SPACING.sm,
  },
  stepDesc: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
    marginBottom: SPACING.xxl,
  },

  // Option cards
  optionCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
  },
  optionCardActive: {
    borderColor: COLORS.selected,
    backgroundColor: COLORS.selectedSurface,
  },
  optionLabel: {
    fontSize: FONT_SIZE.md,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: 2,
  },
  optionLabelActive: { color: COLORS.selected },
  optionDesc: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary },

  // Persona
  personaRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  personaIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.surfaceLight,
    justifyContent: 'center',
    alignItems: 'center',
  },

  healthConsent: {
    marginTop: SPACING.xxl,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.surface,
  },
  healthConsentHint: {
    marginTop: SPACING.xs,
    fontSize: FONT_SIZE.xs,
    color: COLORS.textMuted,
  },

  // Footer
  blockedReason: { textAlign: 'center', fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, marginBottom: SPACING.sm },
  footer: {
    paddingHorizontal: SPACING.xxl,
    paddingTop: SPACING.lg,
    backgroundColor: COLORS.background,
  },
});
