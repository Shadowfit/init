import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { ChevronLeft } from '@/components/ui/icons';
import { errorText } from '@/components/group/screen/groupText';
import { COLORS, FONT_SIZE, SPACING } from '@/constants/Colors';
import { recordQuestionService } from '@/services/recordQuestionService';

const QUESTION_MAX = 200; // 서버 RecordQuestionRequestDto.question @Size(max = 200)
// 서버가 답할 수 있는 것(QuestionTool) — Claude 선택(사용자 미확정).
const EXAMPLES = ['이번 주에 몇 번 운동했어?', '지난달보다 나아졌어?', '몇 번째 회차에서 자주 흔들려?'];

type Result = { question: string; text: string; failed: boolean };

/** 내 기록에 묻기(#1684) — 기록 탭에서 들어온다. 질문 하나에 답 하나이고, 앞의 질문을 이어받지 않는다. */
export default function AskScreen() {
  const router = useRouter();
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const ask = async (text: string) => {
    const asked = text.trim();
    if (!asked || asking) return;
    setAsking(true);
    setResult(null);
    try {
      const { data } = await recordQuestionService.ask(asked);
      setResult({ question: asked, text: data.answer, failed: false });
      setQuestion('');
    } catch (caught) {
      // 쓴 질문은 그대로 둔다 — 다시 누르면 된다
      setResult({ question: asked, text: errorText(caught, '답을 받지 못했어요. 네트워크를 확인하고 다시 시도해주세요.'), failed: true });
    } finally {
      setAsking(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <ChevronLeft size={24} color={COLORS.text} strokeWidth={2} />
          </TouchableOpacity>
          <Text style={styles.title} accessibilityRole="header">내 기록에 묻기</Text>
          <View style={{ width: 24 }} />
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Input
            label="질문"
            placeholder="운동한 횟수나 싱크로율을 물어보세요"
            value={question}
            onChangeText={setQuestion}
            maxLength={QUESTION_MAX}
            returnKeyType="send"
            onSubmitEditing={() => { void ask(question); }}
            testID="ask-question"
          />
          <Text style={styles.hint}>
            쓴 질문은 AI 가 읽어요. 이름이나 건강 이야기는 적지 마세요. 운동 기록은 AI 에 보내지 않아요.
          </Text>
          <Button title="물어보기" onPress={() => { void ask(question); }} loading={asking} disabled={!question.trim()} testID="ask-send" />

          <View accessibilityLiveRegion="polite">
            {result && (
              <Card style={styles.result} testID="ask-result">
                <Text style={styles.meta}>{result.question}</Text>
                <Text style={[styles.answer, result.failed && styles.failed]}>{result.text}</Text>
              </Card>
            )}
          </View>

          <Text style={styles.label}>이렇게 물어보세요</Text>
          {EXAMPLES.map((example) => (
            <Button key={example} title={example} variant="ghost" size="sm" disabled={asking} onPress={() => { void ask(example); }} />
          ))}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md,
  },
  title: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text },
  content: { paddingHorizontal: SPACING.xxl, paddingTop: SPACING.sm, paddingBottom: SPACING.xxxl },
  hint: { fontSize: FONT_SIZE.xs, lineHeight: 18, color: COLORS.textSecondary, marginTop: SPACING.sm, marginBottom: SPACING.lg },
  result: { marginTop: SPACING.lg, gap: SPACING.sm },
  meta: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary },
  answer: { fontSize: FONT_SIZE.md, lineHeight: 24, color: COLORS.text },
  failed: { color: COLORS.textSecondary },
  label: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.text, marginTop: SPACING.xxl, marginBottom: SPACING.sm },
});
