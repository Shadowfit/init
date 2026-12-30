import { useSyncExternalStore } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import ReportScreen from '@/app/report/[id]';
import FocusReport from '@/components/report/FocusReport';
import { buildFocusReport } from '@/components/report/buildFocusReport';
import { useSessionReport } from '@/components/report/screen/useSessionReport';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import { queryClient, queryKeys } from '@/lib/queryClient';
import { SAMPLE_REPORTS } from '@/testing/sampleReports';

const DAY_MS = 24 * 60 * 60 * 1000;

const subscribeNever = () => () => {};

/** 지어낸 기록을 «방금 받은 값» 으로 넣는다. 시각을 하루 뒤로 두어 화면이 서버에 다시 묻지 않는다. */
function seedSamples() {
  const updatedAt = Date.now() + DAY_MS;
  for (const { report, feedback } of SAMPLE_REPORTS) {
    queryClient.setQueryData(queryKeys.sessionReport(report.sessionId), report, { updatedAt });
    queryClient.setQueryData(queryKeys.sessionFeedback(report.sessionId), feedback, { updatedAt });
  }
}

/**
 * 리포트 두 안을 같은 기록으로 비교하는 개발용 화면(#1498). `/dev/report` 에서 고른다. 출시 빌드에서는 홈으로 보낸다.
 * 내 기록으로 보려면 `/dev/report?v=b&id=<세션 번호>`. 진행 방법은 docs/37-ux-observation-kit.md.
 */
export default function ReportCompareRoute() {
  // 웹에서 미리 만든 HTML 에는 주소의 ?id= 가 없다. 브라우저에서만 그려야 오류 창이 화면을 덮지 않는다.
  const inBrowser = useSyncExternalStore(subscribeNever, () => true, () => false);
  if (!__DEV__) return <Redirect href="/" />;
  return inBrowser ? <ReportCompare /> : null;
}

function ReportCompare() {
  const { id, v } = useLocalSearchParams<{ id?: string; v?: string }>();
  // 그리기 전에 넣어야 화면이 처음부터 받은 값으로 뜬다.
  if (!queryClient.getQueryData(queryKeys.sessionReport(SAMPLE_REPORTS[0].report.sessionId))) seedSamples();
  if (!id) return <Menu />;
  // 지금 화면도 같은 id 를 주소에서 읽는다.
  return v === 'b' ? <VariantB sessionId={Number(id)} /> : <ReportScreen />;
}

function Menu() {
  const router = useRouter();
  const open = (id: number, v: 'a' | 'b') => router.push({ pathname: '/dev/report', params: { id: String(id), v } });
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.h1} accessibilityRole="header">리포트 두 안 비교</Text>
        <Text style={styles.text}>가 = 지금 화면, 나 = 새 안. 참가자에게는 이 목록을 보여 주지 마세요.</Text>
        {SAMPLE_REPORTS.map((s) => (
          <Card key={s.report.sessionId} style={styles.row}>
            <Text style={styles.title}>{s.title}</Text>
            <Text style={styles.text}>맞는 답: {s.answer}</Text>
            <View style={styles.buttons}>
              <Button title="가" size="md" variant="outline" onPress={() => open(s.report.sessionId, 'a')} />
              <Button title="나" size="md" variant="outline" onPress={() => open(s.report.sessionId, 'b')} />
            </View>
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function VariantB({ sessionId }: { sessionId: number }) {
  const router = useRouter();
  const { report, error, feedbackSummary } = useSessionReport(sessionId);
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.h2} accessibilityRole="header">운동 보고서</Text>
        {report ? (
          <>
            <FocusReport content={buildFocusReport(report, feedbackSummary)} />
            <Button title="자세히 보기" variant="outline" onPress={() => router.push({ pathname: '/dev/report', params: { id: String(sessionId), v: 'a' } })} />
          </>
        ) : error ? <Text style={styles.text}>{error}</Text> : <ActivityIndicator color={COLORS.progress} />}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: SPACING.lg, gap: SPACING.lg },
  h1: { fontSize: FONT_SIZE.xxl, fontWeight: '700', color: COLORS.text },
  h2: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text, textAlign: 'center' },
  title: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text },
  text: { fontSize: FONT_SIZE.md, lineHeight: 22, color: COLORS.textSecondary },
  row: { gap: SPACING.sm },
  buttons: { flexDirection: 'row', gap: SPACING.sm },
});
