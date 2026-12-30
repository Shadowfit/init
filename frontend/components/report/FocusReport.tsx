import { StyleSheet, Text, View } from 'react-native';
import Card from '@/components/ui/Card';
import PoseSnapshot from '@/components/report/PoseSnapshot';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import type { FocusReportContent } from './buildFocusReport';

/** 리포트 첫 화면의 새 안(#1498) — 요약 하나, 다음에 할 것 하나, 근거 장면 하나. 점수와 그래프는 «자세히 보기» 로 보낸다. */
export default function FocusReport({ content }: { content: FocusReportContent }) {
  const { summary, next, evidence, caution, kind } = content;
  return (
    <View style={styles.wrap}>
      <Text style={styles.summary} accessibilityRole="header">{summary}</Text>
      {caution && <Text style={styles.caution}>{caution}</Text>}
      <Card style={[styles.next, { borderColor: kind === 'good' ? COLORS.success : COLORS.highlight }]}>
        <Text style={styles.kicker}>다음 운동에서</Text>
        <Text style={styles.title}>{next.title}</Text>
        <Text style={styles.how}>{next.how}</Text>
      </Card>
      {evidence && (
        <Card style={styles.next}>
          <Text style={styles.kicker}>이렇게 말한 이유</Text>
          <Text style={styles.how}>{evidence.text}</Text>
          {evidence.joints && <PoseSnapshot jointCoordinates={evidence.joints} />}
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACING.lg },
  summary: { fontSize: FONT_SIZE.xxl, fontWeight: '700', color: COLORS.text },
  caution: { fontSize: FONT_SIZE.md, lineHeight: 22, color: COLORS.textSecondary },
  next: { gap: SPACING.sm },
  kicker: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary },
  title: { fontSize: FONT_SIZE.xl, fontWeight: '700', color: COLORS.text },
  how: { fontSize: FONT_SIZE.md, lineHeight: 22, color: COLORS.text },
});
