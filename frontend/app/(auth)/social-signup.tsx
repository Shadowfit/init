import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useRouter } from 'expo-router';
import SexPicker, { type SexOption } from '@/components/auth/SexPicker';
import SignupConsent from '@/components/auth/SignupConsent';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { CalendarDays, ChevronLeft, User as UserIcon } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import { CONSENT_VERSION } from '@/constants/consent';
import { useAuthStore } from '@/stores/authStore';
import { useSocialPendingStore } from '@/stores/socialPendingStore';
import { Alert } from '@/utils/alert';
import { errorShape } from '@/utils/apiError';
import { parseBirthDate } from '@/utils/birthDate';
import { signupFieldErrors } from '@/utils/signupError';
import { devError } from '@/utils/devLog';
import { SOCIAL_NAME } from '@/utils/socialName';

type Errors = { username?: string; birthDate?: string; consent?: string };

/** 구글·카카오로 처음 온 사람의 가입. 이메일은 서버가 토큰에서 읽으므로 여기서는 보여 주기만 한다. */
export default function SocialSignupScreen() {
  const router = useRouter();
  const pending = useSocialPendingStore((s) => s.pending);
  const setPending = useSocialPendingStore((s) => s.setPending);
  const socialSignup = useAuthStore((s) => s.socialSignup);
  const setUsageConsent = useAuthStore((s) => s.setUsageConsent);
  const [username, setUsername] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [sex, setSex] = useState<SexOption>('NONE');
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [agreePrivacy, setAgreePrivacy] = useState(false);
  const [agreeUsage, setAgreeUsage] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);

  // 앱을 다시 켰거나 주소로 바로 들어온 경우 — 토큰이 없으니 처음부터
  if (!pending) return <Redirect href="/(auth)/login" />;

  const goLogin = () => (router.canGoBack() ? router.back() : router.replace('/(auth)/login'));

  const validate = () => {
    const next: Errors = {};
    if (!username.trim()) next.username = '아이디를 입력해주세요';
    else if (username.trim().length < 3) next.username = '3자 이상 입력해주세요';
    if (!parseBirthDate(birthDate)) next.birthDate = '생년월일 8자리를 입력해주세요 (예: 20000131)';
    if (!agreeTerms || !agreePrivacy) next.consent = '필수 약관에 모두 동의해야 가입할 수 있어요';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async () => {
    if (!validate()) return;
    setLoading(true);
    try {
      await socialSignup({
        provider: pending.provider,
        token: pending.token,
        username: username.trim(),
        sex,
        birthDate: parseBirthDate(birthDate)!, // validate 를 지나야 여기 온다
        consents: [
          { type: 'TERMS', version: CONSENT_VERSION.TERMS },
          { type: 'PRIVACY', version: CONSENT_VERSION.PRIVACY },
        ],
      });
      setPending(null);
      // 선택 동의는 가입과 따로 보낸다 — 실패해도 가입은 되고 마이페이지에서 켤 수 있다
      if (agreeUsage) await setUsageConsent(true).catch(() => {});
    } catch (caught) {
      const e = errorShape(caught);
      devError('[social signup] status=', e.response?.status, 'data=', e.response?.data);
      const { code, message } = e.response?.data ?? {};
      // 이 화면에 있는 칸은 셋이다. 이메일·비밀번호 오류는 팝업으로 간다.
      const { username: wrongName, birthDate: wrongBirth, consent } = signupFieldErrors(code, message);
      if (wrongName || wrongBirth || consent) return setErrors({ username: wrongName, birthDate: wrongBirth, consent });
      // 토큰이 오래됐다(A012) — 이 화면에서는 새로 받을 수 없으니 로그인 화면으로
      if (code === 'A012') goLogin();
      Alert.alert('회원가입하지 못했어요', message || '잠시 후 다시 시도해주세요.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로" style={styles.back} onPress={goLogin}>
            <ChevronLeft size={24} color={COLORS.text} />
          </TouchableOpacity>
          <Text style={styles.title}>거의 다 됐어요</Text>
          <Text style={styles.subtitle}>{`${SOCIAL_NAME[pending.provider]} 계정 ${pending.email} 로 가입해요.`}</Text>

          <Input
            label="아이디"
            icon={UserIcon}
            placeholder="3자 이상"
            value={username}
            onChangeText={setUsername}
            error={errors.username}
            autoCapitalize="none"
            containerStyle={styles.inputGap}
            testID="social-signup-username"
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
            testID="social-signup-birth-date"
          />
          <Text style={styles.hint}>만 14세 이상인지 확인하는 데만 쓰고 저장하지 않아요.</Text>

          <SexPicker value={sex} onChange={setSex} />
          <SignupConsent
            terms={agreeTerms}
            privacy={agreePrivacy}
            usage={agreeUsage}
            onTerms={setAgreeTerms}
            onPrivacy={setAgreePrivacy}
            onUsage={setAgreeUsage}
            error={errors.consent}
          />
          <Button title="가입하기" onPress={() => { void submit(); }} loading={loading} style={styles.submit} testID="social-signup-submit" />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: SPACING.xxl, paddingBottom: SPACING.xxxl },
  back: { width: 44, minHeight: 44, justifyContent: 'center', marginTop: SPACING.md },
  title: { fontSize: FONT_SIZE.title, fontWeight: '700', color: COLORS.text, marginTop: SPACING.lg },
  subtitle: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, marginTop: SPACING.xs, marginBottom: SPACING.xxl },
  inputGap: { marginBottom: SPACING.lg },
  birthDateInput: { marginBottom: SPACING.xs },
  hint: { marginBottom: SPACING.lg, fontSize: FONT_SIZE.xs, color: COLORS.textMuted },
  submit: { marginTop: SPACING.lg },
});
