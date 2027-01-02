import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { ChevronLeft, Lock, Mail } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import { authService } from '@/services/authService';
import { Alert } from '@/utils/alert';
import { devWarn } from '@/utils/devLog';
import { errorShape } from '@/utils/apiError';
import { PASSWORD_HINT, passwordError } from '@/utils/passwordRule';

/** 서버의 PasswordResetLimiter.COOLDOWN_SECONDS 와 같은 값 — 다르면 눌러도 429 가 난다. */
const RESEND_SECONDS = 60;

type Errors = { email?: string; code?: string; password?: string; confirm?: string };

/**
 * 비밀번호 재설정(문서 41) — 이메일로 코드를 받고, 그 코드로 새 비밀번호를 정한다.
 * 가입하지 않은 이메일이어도 서버의 답이 같으므로 «보냈어요» 라고 단정하지 않는다.
 */
export default function ResetPasswordScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const goLogin = () => (router.canGoBack() ? router.back() : router.replace('/(auth)/login'));

  const requestCode = async () => {
    if (!/\S+@\S+\.\S+/.test(email.trim())) {
      setErrors({ email: '올바른 이메일을 입력해주세요' });
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      await authService.requestPasswordReset(email.trim());
      setSent(true);
      setCode('');
      setWait(RESEND_SECONDS);
    } catch (caught) {
      const e = errorShape(caught);
      devWarn('[reset] status=', e?.response?.status);
      Alert.alert('코드를 받지 못했어요', e?.response?.data?.message ?? '잠시 후 다시 시도해주세요.');
    } finally {
      setLoading(false);
    }
  };

  const submit = async () => {
    const next: Errors = {};
    if (!/^\d{6}$/.test(code)) next.code = '메일로 받은 숫자 6자리를 입력해주세요';
    const wrongPassword = passwordError(password);
    if (wrongPassword) next.password = wrongPassword;
    if (password !== confirm) next.confirm = '비밀번호가 서로 달라요';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setLoading(true);
    try {
      await authService.resetPassword({ email: email.trim(), code, newPassword: password });
      Alert.alert('비밀번호를 바꿨어요', '새 비밀번호로 로그인해주세요.');
      goLogin();
    } catch (caught) {
      const e = errorShape(caught);
      devWarn('[reset] status=', e?.response?.status);
      const message = e?.response?.data?.message ?? '잠시 후 다시 시도해주세요.';
      if (e?.response?.data?.code === 'A010') setErrors({ code: message });
      else Alert.alert('비밀번호를 바꾸지 못했어요', message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="로그인으로 돌아가기"
            onPress={goLogin}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <ChevronLeft size={26} color={COLORS.text} strokeWidth={2} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.title} accessibilityRole="header">비밀번호 재설정</Text>
          {!sent ? (
            <>
              <Text style={styles.lead}>가입한 이메일로 확인 코드를 보내 드려요.</Text>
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
                testID="reset-email"
              />
              <Button title="코드 받기" onPress={requestCode} loading={loading} style={styles.submit} testID="reset-request" />
            </>
          ) : (
            <>
              <Text style={styles.lead} accessibilityLiveRegion="polite">
                {email.trim()}으로 가입했다면 코드가 도착해요. 10분 안에 입력해주세요. 안 보이면 스팸함도 확인해주세요.
              </Text>
              <Input
                label="확인 코드"
                placeholder="숫자 6자리"
                value={code}
                onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
                error={errors.code}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                containerStyle={styles.resend}
                testID="reset-code"
              />
              <Button
                title={wait > 0 ? `메일 다시 보내기 (${wait}초)` : '메일 다시 보내기'}
                variant="outline"
                size="md"
                onPress={requestCode}
                disabled={wait > 0 || loading}
                style={styles.gap}
                testID="reset-resend"
              />
              <Input
                label="새 비밀번호"
                icon={Lock}
                placeholder="비밀번호 입력"
                hint={PASSWORD_HINT}
                value={password}
                onChangeText={setPassword}
                error={errors.password}
                isPassword
                autoComplete="new-password"
                containerStyle={styles.gap}
                testID="reset-password"
              />
              <Input
                label="새 비밀번호 확인"
                icon={Lock}
                placeholder="비밀번호를 다시 입력"
                value={confirm}
                onChangeText={setConfirm}
                error={errors.confirm}
                isPassword
                autoComplete="new-password"
                testID="reset-password-confirm"
              />
              <Text style={styles.hint}>바꾸면 모든 기기에서 로그아웃돼요.</Text>
              <Button title="비밀번호 바꾸기" onPress={submit} loading={loading} style={styles.submit} testID="reset-submit" />
              <Button title="이메일 바꾸기" variant="ghost" onPress={() => { setSent(false); setErrors({}); }} disabled={loading} />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  header: { paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md },
  content: { paddingHorizontal: SPACING.xxl, paddingBottom: SPACING.xxxl },
  title: { color: COLORS.text, fontSize: FONT_SIZE.title, fontWeight: '700' },
  lead: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZE.sm,
    lineHeight: 20,
    marginTop: SPACING.sm,
    marginBottom: SPACING.xxl,
  },
  gap: { marginBottom: SPACING.lg },
  resend: { marginBottom: SPACING.sm },
  hint: { color: COLORS.textSecondary, fontSize: FONT_SIZE.xs, marginTop: SPACING.md },
  submit: { marginTop: SPACING.lg },
});
