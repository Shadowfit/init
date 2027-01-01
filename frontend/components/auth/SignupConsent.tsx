import { StyleSheet, Text, View } from 'react-native';
import Checkbox from '@/components/ui/Checkbox';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';
import { GA4_ENABLED, GA4_NOTICE } from '@/constants/features';
import { openLegalDocument } from '@/utils/legalLinks';

type Props = {
  terms: boolean;
  privacy: boolean;
  usage: boolean;
  onTerms: (value: boolean) => void;
  onPrivacy: (value: boolean) => void;
  onUsage: (value: boolean) => void;
  error?: string;
};

/** 가입 화면의 약관 동의 — 필수 둘(이용약관·개인정보)과 선택 하나(이용 기록). 이메일 가입과 구글·카카오 가입이 같이 쓴다. */
export default function SignupConsent({ terms, privacy, usage, onTerms, onPrivacy, onUsage, error }: Props) {
  return (
    <View style={styles.consentBox}>
      <Checkbox
        checked={terms && privacy}
        onToggle={() => {
          const next = !(terms && privacy);
          onTerms(next);
          onPrivacy(next);
        }}
        label="필수 항목에 모두 동의합니다"
        testID="signup-consent-all"
      />
      <View style={styles.consentDivider} />
      <Checkbox
        checked={terms}
        onToggle={() => onTerms(!terms)}
        label="이용약관에 동의합니다"
        tag="필수"
        onView={() => openLegalDocument('terms')}
        error={!!error}
      />
      <Checkbox
        checked={privacy}
        onToggle={() => onPrivacy(!privacy)}
        label="개인정보 수집·이용에 동의합니다"
        tag="필수"
        onView={() => openLegalDocument('privacy')}
        error={!!error}
      />
      {error ? <Text style={styles.consentError}>{error}</Text> : null}
      <View style={styles.consentDivider} />
      <Checkbox
        checked={usage}
        onToggle={() => onUsage(!usage)}
        label="이용 기록 수집에 동의합니다"
        tag="선택"
        onView={() => openLegalDocument('privacy')}
        testID="signup-consent-usage"
      />
      <Text style={styles.consentHint}>
        운동 화면에서 어느 단계까지 했는지 기록해, 시작 과정의 불편한 곳을 고치는 데만 써요. 90일 뒤 지워요. 동의하지 않아도 운동은 똑같이 할 수 있고, 마이페이지에서 언제든 끌 수 있어요.{GA4_ENABLED ? GA4_NOTICE : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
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
});
