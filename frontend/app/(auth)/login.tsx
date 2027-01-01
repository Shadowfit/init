import { suspendedMessage } from '@/services/accountSuspended';
import { devError } from '@/utils/devLog';
import { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
} from 'react-native';
import { Alert } from '@/utils/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { openSupportEmail, SUPPORT_EMAIL } from '@/utils/support';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import { GA4_ENABLED, GA4_NOTICE } from '@/constants/features';
import TabSwitch from '@/components/ui/TabSwitch';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import { CONSENT_VERSION } from '@/constants/consent';
import { parseBirthDate } from '@/utils/birthDate';
import { openLegalDocument } from '@/utils/legalLinks';
import { useAuthStore } from '@/stores/authStore';
import {
  Mail,
  Lock,
  User as UserIcon,
  Dumbbell,
  Home,
  BarChart3,
  Film,
  UserCircle2,
  Rocket,
  ClipboardList,
  Megaphone,
  CalendarDays,
  type LucideIcon,
} from '@/components/ui/icons';
import { errorShape } from '@/utils/apiError';
import type { Href } from 'expo-router';

const DEV_ROUTES: { label: string; Icon: LucideIcon; path: Href }[] = [
  { label: '홈', Icon: Home, path: '/(tabs)' },
  { label: '활동', Icon: BarChart3, path: '/(tabs)/activity' },
  { label: '운동', Icon: Film, path: '/(tabs)/exercise' },
  { label: '마이페이지', Icon: UserCircle2, path: '/(tabs)/mypage' },
  { label: '온보딩', Icon: Rocket, path: '/(onboarding)?edit=1' },
  { label: '운동 보고서', Icon: ClipboardList, path: '/report/1' },
  { label: '공지사항', Icon: Megaphone, path: '/notices' },
];

export default function LoginScreen() {
  const [activeTab, setActiveTab] = useState(0);
  const router = useRouter();

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* 로고 */}
          <View style={styles.logoArea}>
            <View style={styles.logoIconWrap}>
              <Dumbbell size={42} color={COLORS.brand} strokeWidth={2.2} />
            </View>
            <Text style={styles.logoTitle}>Shadowpose</Text>
            <Text style={styles.logoSubtitle}>AI 자세 교정 트레이너</Text>
          </View>

          {/* 탭 전환 */}
          <TabSwitch
            tabs={['로그인', '회원가입']}
            activeIndex={activeTab}
            onTabChange={setActiveTab}
          />

          <View style={styles.formArea}>
            {activeTab === 0 ? <LoginForm /> : <SignupForm />}
          </View>

          {/* 개발용 바로가기 */}
          {__DEV__ && (
            <View style={styles.devSection}>
              <Text style={styles.devTitle}>DEV 바로가기</Text>
              <View style={styles.devGrid}>
                {DEV_ROUTES.map(({ label, Icon, path }) => (
                  <TouchableOpacity
                    accessibilityRole="button"
                    key={label}
                    style={styles.devBtn}
                    onPress={() => router.push(path)}
                    activeOpacity={0.7}
                  >
                    <Icon size={18} color={COLORS.textSecondary} strokeWidth={2} />
                    <Text style={styles.devBtnLabel}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ─── 로그인 폼 ───────────────────────────────────
function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [loading, setLoading] = useState(false);
  const login = useAuthStore((s) => s.login);
  const router = useRouter();

  const validate = () => {
    const newErrors: typeof errors = {};
    if (!email.trim()) newErrors.email = '이메일을 입력해주세요';
    else if (!/\S+@\S+\.\S+/.test(email)) newErrors.email = '올바른 이메일 형식이 아니에요';
    if (!password) newErrors.password = '비밀번호를 입력해주세요';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleLogin = async () => {
    if (!validate()) return;
    setLoading(true);
    try {
      await login({ email: email.trim(), password });
    } catch (caught) {
      const e = errorShape(caught);
      const msg = e.response?.data?.message || '로그인하지 못했어요. 잠시 후 다시 시도해주세요.';
      Alert.alert(suspendedMessage(e) ? '이용이 정지된 계정이에요' : '로그인하지 못했어요', msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Input
        label="이메일"
        icon={Mail}
        placeholder="example@email.com"
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        containerStyle={styles.inputGap}
        testID="login-email"
      />
      <Input
        label="비밀번호"
        icon={Lock}
        placeholder="6자 이상 입력"
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        isPassword
        autoComplete="password"
        containerStyle={styles.inputGap}
        testID="login-password"
      />
      <Button
        title="로그인"
        onPress={handleLogin}
        testID="login-submit"
        loading={loading}
        style={styles.submitBtn}
      />
      <TouchableOpacity
        accessibilityRole="link"
        style={styles.resetLink}
        onPress={() => router.push('/(auth)/reset-password')}
        testID="login-reset"
      >
        <Text style={styles.resetLinkText}>비밀번호를 잊으셨나요?</Text>
      </TouchableOpacity>
      {/* 정지됐거나 이메일을 잊은 사람은 앱 안의 문의를 못 쓴다. 주소가 없는 빌드에서는 안 보인다. */}
      {SUPPORT_EMAIL && (
        <TouchableOpacity accessibilityRole="link" style={styles.resetLink} onPress={() => { void openSupportEmail(); }}>
          <Text style={styles.resetLinkText}>로그인할 수 없나요? 메일로 문의하기</Text>
        </TouchableOpacity>
      )}
    </>
  );
}

// ─── 회원가입 폼 ──────────────────────────────────
type SexOption = 'MALE' | 'FEMALE' | 'NONE';

const SEX_OPTIONS: { key: SexOption; label: string }[] = [
  { key: 'MALE', label: '남성' },
  { key: 'FEMALE', label: '여성' },
  { key: 'NONE', label: '선택안함' },
];

function SignupForm() {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [sex, setSex] = useState<SexOption>('NONE');
  const [errors, setErrors] = useState<{
    username?: string;
    email?: string;
    password?: string;
    passwordConfirm?: string;
    birthDate?: string;
    consent?: string;
  }>({});
  const [loading, setLoading] = useState(false);
  // 필수 동의 둘 — 이용약관·개인정보. 건강정보(키·몸무게) 동의는 가입이 아니라 온보딩에서 따로 받는다.
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [agreePrivacy, setAgreePrivacy] = useState(false);
  const [agreeUsage, setAgreeUsage] = useState(false);
  const signup = useAuthStore((s) => s.signup);
  const setUsageConsent = useAuthStore((s) => s.setUsageConsent);

  const validate = () => {
    const newErrors: typeof errors = {};
    if (!username.trim()) newErrors.username = '아이디를 입력해주세요';
    else if (username.trim().length < 3) newErrors.username = '3자 이상 입력해주세요';
    if (!email.trim()) newErrors.email = '이메일을 입력해주세요';
    else if (!/\S+@\S+\.\S+/.test(email)) newErrors.email = '올바른 이메일 형식이 아니에요';
    if (!password) newErrors.password = '비밀번호를 입력해주세요';
    else if (password.length < 6) newErrors.password = '6자 이상 입력해주세요';
    if (password !== passwordConfirm)
      newErrors.passwordConfirm = '비밀번호가 서로 달라요';
    if (!parseBirthDate(birthDate)) newErrors.birthDate = '생년월일 8자리를 입력해주세요 (예: 20000131)';
    if (!agreeTerms || !agreePrivacy)
      newErrors.consent = '필수 약관에 모두 동의해야 가입할 수 있어요';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSignup = async () => {
    if (!validate()) return;
    setLoading(true);
    try {
      await signup({
        username: username.trim(),
        email: email.trim(),
        password,
        sex,
        birthDate: parseBirthDate(birthDate)!, // validate 를 지나야 여기 온다
        consents: [
          { type: 'TERMS', version: CONSENT_VERSION.TERMS },
          { type: 'PRIVACY', version: CONSENT_VERSION.PRIVACY },
        ],
      });
      // 선택 동의는 가입 요청과 따로 보낸다 — 이것이 실패해도 가입은 되고, 마이페이지에서 켤 수 있다.
      if (agreeUsage) await setUsageConsent(true).catch(() => {});
    } catch (caught) {
      const e = errorShape(caught);
      devError('[signup] status=', e.response?.status, 'data=', e.response?.data);
      // 금칙어(M001)는 아이디 칸 아래에 보여 준다 — 팝업보다 어느 칸을 고칠지 바로 보인다(문서 40 R5).
      if (e.response?.data?.code === 'M001') {
        const { message } = e.response.data;
        setErrors((prev) => ({ ...prev, username: message }));
        return;
      }
      if (e.response?.data?.code === 'U012') {
        const { message } = e.response.data;
        setErrors((prev) => ({ ...prev, birthDate: message }));
        return;
      }
      const msg =
        e.response?.data?.message ||
        e.response?.data ||
        e.message ||
        '잠시 후 다시 시도해주세요.';
      Alert.alert(
        `회원가입하지 못했어요 (${e.response?.status ?? 'no-response'})`,
        typeof msg === 'string' ? msg : JSON.stringify(msg),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Input
        label="아이디"
        icon={UserIcon}
        placeholder="3자 이상"
        value={username}
        onChangeText={setUsername}
        error={errors.username}
        autoCapitalize="none"
        autoComplete="username"
        containerStyle={styles.inputGap}
        testID="signup-username"
      />
      <Input
        label="이메일"
        icon={Mail}
        placeholder="example@email.com"
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        containerStyle={styles.inputGap}
        testID="signup-email"
      />
      <Input
        label="비밀번호"
        icon={Lock}
        placeholder="6자 이상 입력"
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        isPassword
        autoComplete="new-password"
        containerStyle={styles.inputGap}
        testID="signup-password"
      />
      <Input
        label="비밀번호 확인"
        icon={Lock}
        placeholder="비밀번호를 다시 입력"
        value={passwordConfirm}
        onChangeText={setPasswordConfirm}
        error={errors.passwordConfirm}
        isPassword
        autoComplete="new-password"
        containerStyle={styles.inputGap}
        testID="signup-password-confirm"
      />

      <Input
        label="생년월일"
        icon={CalendarDays}
        placeholder="예: 20000131"
        value={birthDate}
        onChangeText={setBirthDate}
        error={errors.birthDate}
        keyboardType="number-pad"
        maxLength={10}
        containerStyle={styles.birthDateInput}
        testID="signup-birth-date"
      />
      <Text style={styles.birthDateHint}>만 14세 이상인지 확인하는 데만 쓰고 저장하지 않아요.</Text>

      <Text style={styles.fieldLabel}>성별</Text>
      <View style={styles.sexRow}>
        {SEX_OPTIONS.map((opt) => (
          <TouchableOpacity
            accessibilityRole="radio"
            accessibilityLabel={`성별 ${opt.label}`}
            accessibilityState={{ checked: sex === opt.key }}
            key={opt.key}
            style={[styles.sexChip, sex === opt.key && styles.sexChipActive]}
            onPress={() => setSex(opt.key)}
            activeOpacity={0.7}
          >
            <Text
              style={[
                styles.sexChipLabel,
                sex === opt.key && styles.sexChipLabelActive,
              ]}
            >
              {opt.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.consentBox}>
        <Checkbox
          checked={agreeTerms && agreePrivacy}
          onToggle={() => {
            const next = !(agreeTerms && agreePrivacy);
            setAgreeTerms(next);
            setAgreePrivacy(next);
          }}
          label="필수 항목에 모두 동의합니다"
          testID="signup-consent-all"
        />
        <View style={styles.consentDivider} />
        <Checkbox
          checked={agreeTerms}
          onToggle={() => setAgreeTerms((v) => !v)}
          label="이용약관에 동의합니다"
          tag="필수"
          onView={() => openLegalDocument('terms')}
          error={!!errors.consent}
        />
        <Checkbox
          checked={agreePrivacy}
          onToggle={() => setAgreePrivacy((v) => !v)}
          label="개인정보 수집·이용에 동의합니다"
          tag="필수"
          onView={() => openLegalDocument('privacy')}
          error={!!errors.consent}
        />
        {errors.consent ? <Text style={styles.consentError}>{errors.consent}</Text> : null}
        <View style={styles.consentDivider} />
        <Checkbox
          checked={agreeUsage}
          onToggle={() => setAgreeUsage((v) => !v)}
          label="이용 기록 수집에 동의합니다"
          tag="선택"
          onView={() => openLegalDocument('privacy')}
          testID="signup-consent-usage"
        />
        <Text style={styles.consentHint}>
          운동 화면에서 어느 단계까지 했는지 기록해, 시작 과정의 불편한 곳을 고치는 데만 써요. 90일 뒤 지워요. 동의하지 않아도 운동은 똑같이 할 수 있고, 마이페이지에서 언제든 끌 수 있어요.{GA4_ENABLED ? GA4_NOTICE : ''}
        </Text>
      </View>

      <Button
        title="회원가입"
        onPress={handleSignup}
        testID="signup-submit"
        loading={loading}
        style={styles.submitBtn}
      />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: SPACING.xxl,
    paddingBottom: SPACING.xxxl,
  },

  // 로고
  logoArea: {
    alignItems: 'center',
    marginTop: 60,
    marginBottom: 40,
  },
  logoIconWrap: {
    marginBottom: SPACING.md,
  },
  logoTitle: {
    fontSize: FONT_SIZE.title,
    fontWeight: '700',
    color: COLORS.text,
    letterSpacing: 1,
  },
  logoSubtitle: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
    marginTop: SPACING.xs,
  },

  // 폼
  formArea: {
    marginTop: SPACING.xxl,
  },
  inputGap: {
    marginBottom: SPACING.lg,
  },
  birthDateInput: {
    marginBottom: SPACING.xs,
  },
  birthDateHint: {
    marginBottom: SPACING.lg,
    fontSize: FONT_SIZE.xs,
    color: COLORS.textMuted,
  },
  submitBtn: {
    marginTop: SPACING.lg,
  },

  resetLink: {
    alignSelf: 'center',
    justifyContent: 'center',
    minHeight: 44,
    marginTop: SPACING.md,
  },
  resetLinkText: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
    textDecorationLine: 'underline',
  },

  // 약관 동의
  consentBox: {
    marginTop: SPACING.xl,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.surface,
  },
  consentDivider: {
    height: 1,
    backgroundColor: COLORS.cardBorder,
    marginVertical: SPACING.xs,
  },
  consentError: {
    marginTop: SPACING.xs,
    fontSize: FONT_SIZE.xs,
    color: COLORS.error,
  },
  consentHint: {
    marginTop: SPACING.xs,
    fontSize: FONT_SIZE.xs,
    color: COLORS.textMuted,
  },

  // 성별 선택
  fieldLabel: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  sexRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  sexChip: {
    flex: 1,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
  },
  sexChipActive: {
    borderColor: COLORS.selected,
    backgroundColor: COLORS.selectedSurface ?? COLORS.surface,
  },
  sexChipLabel: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  sexChipLabelActive: {
    color: COLORS.selected,
    fontWeight: '700',
  },

  // DEV 바로가기
  devSection: {
    marginTop: 40,
    paddingTop: SPACING.lg,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  devTitle: {
    fontSize: FONT_SIZE.xs,
    color: COLORS.warning,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: SPACING.md,
  },
  devGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  devBtn: {
    width: '31%',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: SPACING.md,
    alignItems: 'center',
    gap: 4,
  },
  devBtnLabel: {
    fontSize: FONT_SIZE.xs,
    color: COLORS.textSecondary,
  },
});
