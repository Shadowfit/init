import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import AppleButton from '@/components/auth/AppleButton';
import Button from '@/components/ui/Button';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import { availableSocialProviders, socialSignIn } from '@/lib/socialSdk';
import { suspendedMessage } from '@/services/accountSuspended';
import { useAuthStore } from '@/stores/authStore';
import { useSocialPendingStore } from '@/stores/socialPendingStore';
import type { SocialProvider } from '@/types/auth';
import { Alert } from '@/utils/alert';
import { errorShape } from '@/utils/apiError';
import { devError } from '@/utils/devLog';
import { SOCIAL_NAME } from '@/utils/socialName';

/** 로그인 화면의 간편 로그인 — 안드로이드는 카카오·구글, iOS 는 Apple. 키가 없는 빌드와 웹에서는 아무것도 안 그린다. */
export default function SocialLoginButtons() {
  const providers = availableSocialProviders();
  const [busy, setBusy] = useState<SocialProvider | null>(null);
  const socialLogin = useAuthStore((s) => s.socialLogin);
  const setPending = useSocialPendingStore((s) => s.setPending);
  const router = useRouter();

  if (providers.length === 0) return null;

  const start = async (provider: SocialProvider) => {
    setBusy(provider);
    try {
      const token = await socialSignIn(provider);
      if (!token) return; // 사용자가 계정 고르기를 닫았다
      const res = await socialLogin({ provider, token });
      if (res.status === 'LOGGED_IN') return; // 루트 가드가 옮긴다
      if (res.status === 'LINK_REQUIRED' && !res.hasPassword) {
        const others = (res.linkedProviders ?? []).map((p) => SOCIAL_NAME[p]).join('·');
        Alert.alert('이미 가입한 이메일이에요', `${res.email} 계정은 ${others} 로그인으로 들어와 주세요.`);
        return;
      }
      setPending({ provider, token, email: res.email });
      router.push(res.status === 'SIGNUP_REQUIRED' ? '/(auth)/social-signup' : '/(auth)/social-link');
    } catch (caught) {
      const e = errorShape(caught);
      devError('[social] 로그인 실패', e.response?.status, e.response?.data ?? e.message);
      Alert.alert(
        suspendedMessage(e) ? '이용이 정지된 계정이에요' : '로그인하지 못했어요',
        e.response?.data?.message || '잠시 후 다시 시도해주세요.',
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.area}>
      <Text style={styles.divider}>또는</Text>
      {providers.map((provider) => (provider === 'APPLE' ? (
        <AppleButton key={provider} onPress={() => { if (busy === null) void start(provider); }} />
      ) : (
        <Button
          key={provider}
          title={`${SOCIAL_NAME[provider]}로 계속하기`}
          onPress={() => { void start(provider); }}
          variant="outline"
          size="md"
          loading={busy === provider}
          disabled={busy !== null}
          style={provider === 'KAKAO' ? styles.kakao : undefined}
          textStyle={provider === 'KAKAO' ? styles.kakaoText : undefined}
          testID={`social-${provider.toLowerCase()}`}
        />
      )))}
    </View>
  );
}

const styles = StyleSheet.create({
  area: {
    marginTop: SPACING.xl,
    gap: SPACING.md,
  },
  divider: {
    textAlign: 'center',
    fontSize: FONT_SIZE.sm,
    color: COLORS.textMuted,
  },
  kakao: {
    backgroundColor: COLORS.kakao,
    borderColor: COLORS.kakao,
  },
  kakaoText: {
    color: COLORS.onKakao,
  },
});
