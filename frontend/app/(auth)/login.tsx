import { suspendedMessage } from '@/services/accountSuspended';
import { devError } from '@/utils/devLog';
import { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  type TextInput,
} from 'react-native';
import { Alert } from '@/utils/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { openSupportEmail, SUPPORT_EMAIL } from '@/utils/support';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import TabSwitch from '@/components/ui/TabSwitch';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import SexPicker, { type SexOption } from '@/components/auth/SexPicker';
import SignupConsent from '@/components/auth/SignupConsent';
import SocialLoginButtons from '@/components/auth/SocialLoginButtons';
import { CONSENT_VERSION } from '@/constants/consent';
import { parseBirthDate } from '@/utils/birthDate';
import { PASSWORD_HINT, passwordError } from '@/utils/passwordRule';
import { SignedUpButLoginFailed, signupFieldErrors, type SignupField } from '@/utils/signupError';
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
  // 가입은 됐는데 로그인이 실패하면 로그인 탭에 이메일을 채워 넘긴다
  const [signedUpEmail, setSignedUpEmail] = useState('');
  const scrollRef = useRef<ScrollView>(null);
  const formY = useRef(0);

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollRef}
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

          <View style={styles.formArea} onLayout={(e) => { formY.current = e.nativeEvent.layout.y; }}>
            {activeTab === 0 ? (
              <LoginForm initialEmail={signedUpEmail} />
            ) : (
              <SignupForm
                scrollTo={(y) => scrollRef.current?.scrollTo({ y: formY.current + y - SPACING.lg, animated: true })}
                onSignedUp={(email) => { setSignedUpEmail(email); setActiveTab(0); }}
              />
            )}
          </View>

          <SocialLoginButtons />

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
function LoginForm({ initialEmail }: { initialEmail: string }) {
  const [email, setEmail] = useState(initialEmail);
  const passwordRef = useRef<TextInput>(null);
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
      {initialEmail !== '' && (
        <Text style={styles.signedUp} accessibilityRole="alert" accessibilityLiveRegion="polite">
          가입은 됐어요. 방금 만든 비밀번호로 로그인해주세요.
        </Text>
      )}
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
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        containerStyle={styles.inputGap}
        testID="login-email"
      />
      <Input
        label="비밀번호"
        icon={Lock}
        placeholder="비밀번호 입력"
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        isPassword
        autoComplete="password"
        inputRef={passwordRef}
        returnKeyType="go"
        onSubmitEditing={() => { if (!loading) void handleLogin(); }}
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
const SIGNUP_ORDER = ['username', 'email', 'password', 'passwordConfirm', 'birthDate', 'consent'] as const;

function SignupForm({ scrollTo, onSignedUp }: { scrollTo: (y: number) => void; onSignedUp: (email: string) => void }) {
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
  const fieldY = useRef<Partial<Record<(typeof SIGNUP_ORDER)[number], number>>>({});
  const measure = (field: (typeof SIGNUP_ORDER)[number]) => ({
    onLayout: (e: { nativeEvent: { layout: { y: number } } }) => { fieldY.current[field] = e.nativeEvent.layout.y; },
  });

  /** 오류를 칸 아래에 보이고, 맨 위의 틀린 칸이 화면에 오게 옮긴다 */
  const showErrors = (next: typeof errors) => {
    setErrors(next);
    const first = SIGNUP_ORDER.find((field) => next[field]);
    const y = first && fieldY.current[first];
    if (y !== undefined) scrollTo(y);
  };

  const validate = () => {
    const newErrors: typeof errors = {};
    if (!username.trim()) newErrors.username = '아이디를 입력해주세요';
    else if (username.trim().length < 3) newErrors.username = '3자 이상 입력해주세요';
    if (!email.trim()) newErrors.email = '이메일을 입력해주세요';
    else if (!/\S+@\S+\.\S+/.test(email)) newErrors.email = '올바른 이메일 형식이 아니에요';
    const wrongPassword = passwordError(password);
    if (wrongPassword) newErrors.password = wrongPassword;
    if (password !== passwordConfirm)
      newErrors.passwordConfirm = '비밀번호가 서로 달라요';
    if (!parseBirthDate(birthDate)) newErrors.birthDate = '생년월일 8자리를 입력해주세요 (예: 20000131)';
    if (!agreeTerms || !agreePrivacy)
      newErrors.consent = '필수 약관에 모두 동의해야 가입할 수 있어요';
    showErrors(newErrors);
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
      if (caught instanceof SignedUpButLoginFailed) {
        onSignedUp(email.trim());
        return;
      }
      const fields: Partial<Record<SignupField, string>> = signupFieldErrors(e.response?.data?.code, e.response?.data?.message);
      if (Object.keys(fields).length > 0) {
        showErrors(fields);
        return;
      }
      Alert.alert('회원가입하지 못했어요', e.response?.data?.message || '잠시 후 다시 시도해주세요.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <View {...measure('username')}>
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
      </View>
      <View {...measure('email')}>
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
      </View>
      <View {...measure('password')}>
        <Input
          label="비밀번호"
          icon={Lock}
          placeholder="비밀번호 입력"
          hint={PASSWORD_HINT}
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          isPassword
          autoComplete="new-password"
          containerStyle={styles.inputGap}
          testID="signup-password"
        />
      </View>
      <View {...measure('passwordConfirm')}>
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
      </View>

      <View {...measure('birthDate')}>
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
      </View>

      <SexPicker value={sex} onChange={setSex} />

      <View {...measure('consent')}>
        <SignupConsent
          terms={agreeTerms}
          privacy={agreePrivacy}
          usage={agreeUsage}
          onTerms={setAgreeTerms}
          onPrivacy={setAgreePrivacy}
          onUsage={setAgreeUsage}
          error={errors.consent}
        />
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
  signedUp: {
    marginBottom: SPACING.lg,
    fontSize: FONT_SIZE.sm,
    color: COLORS.text,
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
