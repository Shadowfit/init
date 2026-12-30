import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import LoadError from '@/components/ui/LoadError';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import { consentService } from '@/services/consentService';
import { useAuthStore } from '@/stores/authStore';
import { Alert } from '@/utils/alert';
import { devWarn } from '@/utils/devLog';
import { openLegalDocument } from '@/utils/legalLinks';
import { errorShape } from '@/utils/apiError';

// Claude 선택(사용자 미확정) — 문구. 문서 40 R6 의 «무관용·24시간 내 검토» 와 이미 있는 기능(신고·차단·정지)만 적었다.
// «24시간» 은 운영자가 지켜야 하는 약속이라 약관 문구와 함께 법률 검토 때 확정한다(docs/legal/terms-of-service.md 제6조).
const RULES = [
  '욕설·혐오·성적인 내용, 괴롭힘, 스팸은 허용하지 않아요.',
  '다른 사람의 얼굴이나 개인정보가 담긴 사진은 허락 없이 올리지 않아요.',
  '불쾌한 글은 바로 신고하고, 불편한 사람은 차단할 수 있어요.',
  '신고는 24시간 안에 검토해요. 규칙을 어기면 글이 지워지고 이용이 정지될 수 있어요.',
];

/**
 * 모임 기능의 문 — 커뮤니티 이용 규칙에 동의한 회원만 안쪽 화면을 본다(문서 40 R6).
 *
 * 가입 필수가 아니다. 거절하면 모임만 못 쓰고 운동 기능은 그대로다. 라우트를 감싸는 `CommunityRoute` 안에 있어서
 * 모임 탭·모임 화면·알림함·딥링크 어디로 들어와도 처음 한 번만 받는다. 서버도 같은 동의를 확인한다(U010).
 */
export default function CommunityConsentGate({ children }: { children: ReactNode }) {
  const agreed = useAuthStore((s) => s.communityAgreed);
  const refresh = useAuthStore((s) => s.refreshConsentStatus);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    // 조회가 실패하면 refresh 는 던지지 않고 값을 null 로 남긴다 — 그때만 «다시 시도» 를 보여 준다
    void refresh().then(() => setFailed(useAuthStore.getState().communityAgreed == null));
  }, [refresh]);

  // 로그인·세션 복원 때 이미 읽었으면 다시 묻지 않는다
  useEffect(() => {
    if (agreed == null) load();
  }, [agreed, load]);

  if (agreed) return <>{children}</>;
  if (agreed === false) return <CommunityConsent onAgreed={refresh} />;
  return (
    <SafeAreaView style={styles.container}>
      {failed
        ? (
          // 제목이 없는 화면이라 맨 위에 붙이면 «인터넷에 연결되어 있지 않아요» 띠가 문구를 가린다
          <View style={styles.loading}>
            <LoadError message="동의 정보를 불러오지 못했어요." onRetry={() => { setFailed(false); load(); }} />
          </View>
        )
        : <ActivityIndicator color={COLORS.progress} style={styles.loading} accessibilityLabel="불러오는 중" />}
    </SafeAreaView>
  );
}

function CommunityConsent({ onAgreed }: { onAgreed: () => Promise<void> }) {
  const router = useRouter();
  const [checked, setChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const agree = async () => {
    setSubmitting(true);
    try {
      // 버전은 앱 상수가 아니라 서버의 현재 값 — 재동의 화면(app/consent.tsx)과 같은 규칙
      const { data } = await consentService.getStatus();
      await consentService.record([{ type: 'COMMUNITY', version: data.current.COMMUNITY }]);
      await onAgreed();
    } catch (caught) {
      const e = errorShape(caught);
      devWarn('[consent] 커뮤니티 동의 기록 실패', e?.response?.status);
      Alert.alert('동의를 저장하지 못했어요', e?.response?.data?.message ?? '잠시 후 다시 시도해주세요');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.title} accessibilityRole="header">모임을 시작하기 전에</Text>
        <Text style={styles.desc}>모두가 편하게 운동할 수 있도록 이용 규칙을 확인해 주세요. 처음 한 번만 받아요.</Text>
        <View style={styles.box}>
          {RULES.map((rule) => (
            <View key={rule} style={styles.rule}>
              <View style={styles.dot} />
              <Text style={styles.ruleText}>{rule}</Text>
            </View>
          ))}
        </View>
        <Checkbox
          checked={checked}
          onToggle={() => setChecked((v) => !v)}
          label="커뮤니티 이용 규칙에 동의합니다"
          onView={() => openLegalDocument('terms')}
          testID="community-consent"
        />
      </ScrollView>
      <View style={styles.footer}>
        <Button title="동의하고 시작" onPress={agree} disabled={!checked || submitting} loading={submitting} />
        <Text style={styles.decline} onPress={() => router.replace('/(tabs)')} accessibilityRole="button">
          나중에 할게요
        </Text>
        <Text style={styles.note}>동의하지 않아도 운동과 기록은 그대로 쓸 수 있어요.</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  loading: { marginTop: SPACING.xxxl },
  content: { padding: SPACING.xxl, paddingTop: SPACING.xxxl },
  title: { fontSize: FONT_SIZE.xxl, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.md },
  desc: { fontSize: FONT_SIZE.md, color: COLORS.textSecondary, lineHeight: 22, marginBottom: SPACING.lg },
  box: {
    gap: SPACING.md, marginBottom: SPACING.lg, padding: SPACING.lg, borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.cardBorder, backgroundColor: COLORS.surface,
  },
  rule: { flexDirection: 'row', gap: SPACING.sm },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 9, backgroundColor: COLORS.decor },
  ruleText: { flex: 1, fontSize: FONT_SIZE.md, lineHeight: 22, color: COLORS.text },
  footer: { padding: SPACING.xxl, gap: SPACING.md },
  decline: {
    textAlign: 'center', fontSize: FONT_SIZE.sm, color: COLORS.textSecondary,
    textDecorationLine: 'underline', paddingVertical: SPACING.sm,
  },
  note: { textAlign: 'center', fontSize: FONT_SIZE.xs, color: COLORS.textMuted },
});
