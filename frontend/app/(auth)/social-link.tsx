import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useRouter } from 'expo-router';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { ChevronLeft, Lock } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import { suspendedMessage } from '@/services/accountSuspended';
import { useAuthStore } from '@/stores/authStore';
import { useSocialPendingStore } from '@/stores/socialPendingStore';
import { Alert } from '@/utils/alert';
import { errorShape } from '@/utils/apiError';
import { devError } from '@/utils/devLog';
import { SOCIAL_NAME } from '@/utils/socialName';

/**
 * 같은 이메일로 이미 비밀번호 계정이 있을 때 — 비밀번호를 한 번 확인하고 연결한다.
 * 자동으로 합치지 않는다: 이메일 가입은 주소의 주인인지 확인하지 않아서, 남이 먼저 만든 계정일 수 있다.
 */
export default function SocialLinkScreen() {
  const router = useRouter();
  const pending = useSocialPendingStore((s) => s.pending);
  const setPending = useSocialPendingStore((s) => s.setPending);
  const socialLink = useAuthStore((s) => s.socialLink);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);

  if (!pending) return <Redirect href="/(auth)/login" />;

  const name = SOCIAL_NAME[pending.provider];
  const goLogin = () => (router.canGoBack() ? router.back() : router.replace('/(auth)/login'));

  const submit = async () => {
    if (!password) return setError('비밀번호를 입력해주세요');
    setError(undefined);
    setLoading(true);
    try {
      await socialLink({ provider: pending.provider, token: pending.token, password });
      setPending(null);
    } catch (caught) {
      const e = errorShape(caught);
      devError('[social link] status=', e.response?.status, 'data=', e.response?.data);
      const { code, message } = e.response?.data ?? {};
      if (code === 'A005') return setError(message); // 비밀번호가 다르다
      if (code === 'A012') goLogin(); // 토큰이 오래됐다 — 처음부터
      Alert.alert(suspendedMessage(e) ? '이용이 정지된 계정이에요' : '계정을 연결하지 못했어요', message || '잠시 후 다시 시도해주세요.');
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
          <Text style={styles.title}>이미 가입한 이메일이에요</Text>
          <Text style={styles.subtitle}>
            {`${pending.email} 계정의 비밀번호를 입력하면 ${name} 로그인을 연결해요. 한 번만 하면 돼요.`}
          </Text>
          <Input
            label="비밀번호"
            icon={Lock}
            placeholder="가입할 때 정한 비밀번호"
            value={password}
            onChangeText={setPassword}
            error={error}
            isPassword
            autoComplete="password"
            testID="social-link-password"
          />
          <Button title="연결하고 로그인" onPress={() => { void submit(); }} loading={loading} style={styles.submit} testID="social-link-submit" />
          <TouchableOpacity accessibilityRole="link" style={styles.reset} onPress={() => router.push('/(auth)/reset-password')}>
            <Text style={styles.resetText}>비밀번호를 잊으셨나요?</Text>
          </TouchableOpacity>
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
  submit: { marginTop: SPACING.xl },
  reset: { alignSelf: 'center', justifyContent: 'center', minHeight: 44, marginTop: SPACING.md },
  resetText: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, textDecorationLine: 'underline' },
});
