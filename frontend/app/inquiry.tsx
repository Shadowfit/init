import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Button from '@/components/ui/Button';
import LoadError from '@/components/ui/LoadError';
import Loading from '@/components/ui/Loading';
import { Check, ChevronLeft } from '@/components/ui/icons';
import { errorText, formatFeedTime } from '@/components/group/screen/groupText';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';
import Card from '@/components/ui/Card';
import { collectDiagnostics, diagnosticLines } from '@/lib/diagnostics';
import { queryClient, queryKeys } from '@/lib/queryClient';
import { useFocusQuery } from '@/lib/useFocusQuery';
import { inquiryService } from '@/services/inquiryService';
import type { Inquiry, InquiryCategory, InquiryDiagnostics } from '@/types/inquiry';
import { Alert } from '@/utils/alert';
import { devWarn } from '@/utils/devLog';
import { openSupportEmail, SUPPORT_EMAIL } from '@/utils/support';
import { errorShape } from '@/utils/apiError';

// 서버 enum(InquiryCategory) 이름이 그대로 저장된다. 문구는 앱이 정한다 — Claude 선택(사용자 미확정).
const CATEGORIES: { key: InquiryCategory; label: string }[] = [
  { key: 'ACCOUNT', label: '계정' },
  { key: 'WORKOUT', label: '운동·자세 분석' },
  { key: 'BUG', label: '오류 신고' },
  { key: 'SUGGESTION', label: '제안' },
  { key: 'OTHER', label: '기타' },
];
const LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label])) as Record<InquiryCategory, string>;
// 보내기 전에 스스로 풀 수 있는 것(#1472). 찍는 방향은 운동 화면의 카메라 확인(CameraCheckOverlay)과 같다.
const WORKOUT_TIPS = [
  '머리부터 발끝까지 화면에 들어오게 휴대폰을 멀리 세워 주세요.',
  '스쿼트는 몸의 정면에서, 런지는 완전한 옆에서 찍어 주세요.',
];
const CONTENT_MAX = 1000; // 서버 InquiryCreateRequestDto.content @Size(max = 1000)

/** 1:1 문의(문서 42) — 마이페이지에서 들어온다. 쓰기와 내 문의·답변 보기. 본인과 관리자만 본다. */
export default function InquiryScreen() {
  const router = useRouter();
  const [writing, setWriting] = useState(false);
  const [category, setCategory] = useState<InquiryCategory | null>(null);
  const [content, setContent] = useState('');
  const [sending, setSending] = useState(false);
  const [diagnostics, setDiagnostics] = useState<InquiryDiagnostics | null>(null);
  const [attach, setAttach] = useState(true);

  // 답변은 서버에서 온다 — 들어올 때마다 새로 받되, 받는 동안 지난 목록을 보여 준다.
  const { data: items, failed, reload } = useFocusQuery({
    queryKey: queryKeys.inquiries,
    queryFn: async () => {
      try {
        const { data } = await inquiryService.list();
        // 받은 답변까지만 읽음으로. 이번에 보는 동안은 «새 답변» 표시를 그대로 둔다. 실패하면 다음에 다시 보낸다.
        // 화면이 아니라 여기서 보낸다 — 캐시에 있던 목록을 다시 보여 줄 때는 보내지 않는다.
        const seen = data.filter((i) => i.unread && i.answeredAt).map((i) => i.answeredAt as string).sort().at(-1);
        if (seen) inquiryService.markRead(seen).catch((e) => devWarn('[inquiry] read status=', e?.response?.status));
        return data;
      } catch (caught) {
        const e = errorShape(caught);
        devWarn('[inquiry] status=', e?.response?.status);
        throw caught;
      }
    },
  });

  const showForm = writing || items?.length === 0;

  // 쓰기 화면을 열 때 모은다. 보여 준 값을 그대로 보낸다 — 보내는 순간 다시 모으면 회원이 못 본 값이 나갈 수 있다.
  useEffect(() => {
    if (!showForm) return undefined;
    let alive = true;
    collectDiagnostics()
      .then((d) => { if (alive) setDiagnostics(d); })
      .catch((e) => devWarn('[inquiry] diagnostics', (e as Error)?.message)); // 못 모아도 문의는 보낸다
    return () => { alive = false; };
  }, [showForm]);

  const canSend = category !== null && content.trim().length > 0 && !sending;

  const send = async () => {
    if (!category || !canSend) return;
    setSending(true);
    try {
      const { data } = await inquiryService.create({
        category,
        content: content.trim(),
        ...(attach && diagnostics ? { diagnostics } : {}),
      });
      // 받고 있던 옛 목록이 뒤늦게 와서 방금 보낸 문의를 지우지 않게 먼저 취소한다.
      await queryClient.cancelQueries({ queryKey: queryKeys.inquiries });
      queryClient.setQueryData<Inquiry[]>(queryKeys.inquiries, (prev) => [data, ...(prev ?? [])]);
      setCategory(null);
      setContent('');
      setWriting(false);
      Alert.alert('문의를 보냈어요', '답변이 오면 마이페이지에 표시돼요.');
    } catch (caught) {
      const e = errorShape(caught);
      // 쓴 내용은 그대로 둔다 — 다시 누르면 된다
      Alert.alert('문의를 보내지 못했어요', errorText(e, '네트워크를 확인하고 다시 시도해주세요.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <ChevronLeft size={24} color={COLORS.text} strokeWidth={2} />
          </TouchableOpacity>
          <Text style={styles.title} accessibilityRole="header">문의하기</Text>
          <View style={{ width: 24 }} />
        </View>

        {failed && !items ? (
          <LoadError message="문의 내역을 불러오지 못했어요." onRetry={reload} />
        ) : !items ? (
          <Loading style={{ marginTop: SPACING.lg }} />
        ) : (
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {showForm ? (
              <View>
                <Text style={styles.label}>어떤 문의인가요?</Text>
                <View style={styles.chips} accessibilityRole="radiogroup">
                  {CATEGORIES.map(({ key, label }) => {
                    const on = category === key;
                    return (
                      <TouchableOpacity
                        key={key}
                        style={[styles.chip, on && styles.chipOn]}
                        onPress={() => setCategory(key)}
                        activeOpacity={0.8}
                        accessibilityRole="radio"
                        accessibilityLabel={label}
                        accessibilityState={{ checked: on }}
                      >
                        <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {category === 'WORKOUT' && (
                  <Card style={styles.tips} testID="inquiry-tips">
                    <Text style={styles.label}>횟수가 안 세지나요?</Text>
                    {WORKOUT_TIPS.map((tip) => <Text key={tip} style={styles.body}>• {tip}</Text>)}
                    <Text style={styles.hint}>그래도 안 되면 아래에 적어 보내 주세요.</Text>
                  </Card>
                )}
                <TextInput
                  style={styles.input}
                  accessibilityLabel="문의 내용"
                  placeholder="언제, 어떤 화면에서, 무슨 일이 있었는지 적어주세요."
                  placeholderTextColor={COLORS.textPlaceholder}
                  value={content}
                  onChangeText={setContent}
                  maxLength={CONTENT_MAX}
                  multiline
                  textAlignVertical="top"
                  testID="inquiry-content"
                />
                <View style={styles.hintRow}>
                  <Text style={styles.hint}>비밀번호는 적지 마세요.</Text>
                  <Text style={styles.hint}>{content.length}/{CONTENT_MAX}</Text>
                </View>
                {diagnostics && (
                  <TouchableOpacity
                    style={styles.attach}
                    onPress={() => setAttach((v) => !v)}
                    activeOpacity={0.8}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: attach }}
                    accessibilityLabel={`기기 정보 함께 보내기. ${diagnosticLines(diagnostics).join(', ')}`}
                    testID="inquiry-attach"
                  >
                    <View style={[styles.box, attach && styles.boxOn]}>
                      {attach && <Check size={14} color={COLORS.onSelected} strokeWidth={3} />}
                    </View>
                    <View style={styles.flex}>
                      <Text style={styles.attachTitle}>기기 정보 함께 보내기</Text>
                      <Text style={styles.hint}>원인을 찾는 데만 써요. 체크를 풀면 보내지 않아요.</Text>
                      {diagnosticLines(diagnostics).map((line) => <Text key={line} style={styles.hint}>{line}</Text>)}
                    </View>
                  </TouchableOpacity>
                )}
                <Button title="보내기" onPress={send} loading={sending} disabled={!canSend} testID="inquiry-send" />
                {items.length > 0 && (
                  <Button title="취소" variant="ghost" onPress={() => setWriting(false)} disabled={sending} />
                )}
              </View>
            ) : (
              <Button title="문의 쓰기" onPress={() => setWriting(true)} testID="inquiry-write" />
            )}

            {items.length > 0 && <Text style={styles.section} accessibilityRole="header">내 문의</Text>}
            {items.map((i) => (
              <Card key={i.id} style={styles.card}>
                <View style={styles.cardHead}>
                  <Text style={styles.meta}>{LABEL[i.category] ?? '기타'} · {formatFeedTime(i.createdAt)}</Text>
                  <Text style={[styles.state, i.answer && (i.unread ? styles.stateNew : styles.stateOn)]}>
                    {i.unread ? '새 답변' : i.answer ? '답변 완료' : '답변 대기'}
                  </Text>
                </View>
                <Text style={styles.body}>{i.content}</Text>
                {i.answer && (
                  <View style={styles.answer}>
                    <Text style={styles.meta}>Shadowpose 답변 · {formatFeedTime(i.answeredAt ?? '')}</Text>
                    <Text style={styles.body}>{i.answer}</Text>
                  </View>
                )}
              </Card>
            ))}

            {SUPPORT_EMAIL && (
              <Button title="메일로 문의하기" variant="ghost" onPress={() => { void openSupportEmail(); }} />
            )}
          </ScrollView>
        )}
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
  label: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginBottom: SPACING.lg },
  chip: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: SPACING.lg, borderRadius: RADIUS.full,
    borderWidth: 1, borderColor: COLORS.cardBorder, backgroundColor: COLORS.card,
  },
  chipOn: { borderColor: COLORS.selected, backgroundColor: COLORS.selectedSurface },
  chipText: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, fontWeight: '600' },
  chipTextOn: { color: COLORS.selected },
  tips: { marginBottom: SPACING.lg, gap: SPACING.xs },
  input: {
    minHeight: 160, padding: SPACING.lg, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card, color: COLORS.text, fontSize: FONT_SIZE.md, lineHeight: 22,
  },
  hintRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: SPACING.sm, marginBottom: SPACING.lg },
  hint: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  attach: { flexDirection: 'row', gap: SPACING.md, marginBottom: SPACING.lg },
  attachTitle: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.text, marginBottom: 2 },
  box: {
    width: 22, height: 22, borderRadius: RADIUS.sm, borderWidth: 2, borderColor: COLORS.cardBorder,
    alignItems: 'center', justifyContent: 'center',
  },
  boxOn: { borderColor: COLORS.selected, backgroundColor: COLORS.selected },
  section: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text, marginTop: SPACING.xxl, marginBottom: SPACING.md },
  card: { marginBottom: SPACING.md },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', gap: SPACING.sm, marginBottom: SPACING.sm },
  meta: { flexShrink: 1, fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  state: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textSecondary },
  stateOn: { color: COLORS.good },
  stateNew: { color: COLORS.highlight },
  body: { fontSize: FONT_SIZE.sm, lineHeight: 21, color: COLORS.text },
  answer: { marginTop: SPACING.md, paddingTop: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.cardBorder, gap: SPACING.xs },
});
