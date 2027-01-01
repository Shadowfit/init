import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Card from '@/components/ui/Card';
import { ChevronLeft } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import { LEGAL_DRAFTS } from '@/constants/legalDocs';

const TITLE = { terms: '이용약관', privacy: '개인정보 처리방침' } as const;

/** 약관·처리방침 초안 보기. 게시 주소(LEGAL_URL)가 생기기 전까지 동의 화면의 «보기» 가 여기로 온다. 로그인 전에도 열린다. */
export default function LegalScreen() {
  const router = useRouter();
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const key = doc === 'privacy' ? 'privacy' : 'terms';

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <ChevronLeft size={24} color={COLORS.text} strokeWidth={2} />
        </TouchableOpacity>
        <Text style={styles.title} accessibilityRole="header">{TITLE[key]}</Text>
        <View style={{ width: 24 }} />
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Card>
          <Text style={styles.draftText}>
            초안 — 법률 검토를 받기 전의 문서예요. 내용이 바뀔 수 있고, [확인 필요]·[미정] 은 아직 정하지 않은 부분이에요.
          </Text>
        </Card>
        {LEGAL_DRAFTS[key].map((b, i) => (
          <Text key={i} style={[styles.text, styles[b.type]]} accessibilityRole={b.type === 'heading' ? 'header' : undefined}>
            {b.type === 'item' ? `• ${b.text}` : b.text}
          </Text>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md,
  },
  title: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text },
  body: { paddingHorizontal: SPACING.xxl, paddingBottom: SPACING.xxxl, gap: SPACING.sm },
  draftText: { fontSize: FONT_SIZE.sm, color: COLORS.emphasis, fontWeight: '700' },
  text: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, lineHeight: 20 },
  heading: { fontSize: FONT_SIZE.md, color: COLORS.text, fontWeight: '700', marginTop: SPACING.md },
  item: { paddingLeft: SPACING.sm },
  row: { borderBottomWidth: 1, borderBottomColor: COLORS.cardBorder, paddingBottom: SPACING.sm },
});
