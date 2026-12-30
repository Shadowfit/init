import { useState } from 'react';
import {
  Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { ChevronRight, X } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';
import Button from '@/components/ui/Button';
import { errorText } from '@/components/group/screen/groupText';
import { queryClient, queryKeys } from '@/lib/queryClient';
import { useFocusQuery } from '@/lib/useFocusQuery';
import { reportService } from '@/services/reportService';
import { isCounted, type RepSyncRate, type VerdictReason, type VerdictReport as Sent } from '@/types/report';
import { errorShape } from '@/utils/apiError';

// 서버 enum(VerdictReason) 이름이 그대로 저장된다. 항목과 문구는 Claude 선택(사용자 미확정).
// 세지 않은 시도에는 «세지 않았다» 하나만 고를 수 있다 — 서버도 같은 규칙으로 거절한다(VR003).
const COUNTED_REASONS: { key: VerdictReason; label: string }[] = [
  { key: 'SCORE_TOO_LOW', label: '자세가 괜찮았는데 점수가 낮아요' },
  { key: 'SCORE_TOO_HIGH', label: '자세가 틀렸는데 점수가 높아요' },
  { key: 'WRONG_FEEDBACK', label: '하지 않은 실수를 알려 줬어요' },
  { key: 'NOT_A_REP', label: '한 회가 아닌데 셌어요' },
];
const REJECTED_REASONS: typeof COUNTED_REASONS = [
  { key: 'SHOULD_COUNT', label: '한 회를 했는데 세지 않았어요' },
];

const repNoOf = (r: RepSyncRate) => (isCounted(r) ? r.repNumber : r.attemptNumber);
const nameOf = (r: RepSyncRate) => (isCounted(r) ? `${r.repNumber}회차` : `횟수 제외 ${r.attemptNumber}`);

/**
 * «이 판정이 틀렸어요» — 회차별 싱크로율 아래에 붙는다 (docs/decisions/verdict-report.md).
 *
 * 보낸 목록을 받아야 버튼이 나온다. 이 기능이 없는 옛 서버(404)에서는 버튼이 보이지 않는다.
 */
export default function VerdictReport({ sessionId, reps }: { sessionId: number; reps: RepSyncRate[] }) {
  const [open, setOpen] = useState(false);
  const { data: sent } = useFocusQuery({
    queryKey: queryKeys.verdictReports(sessionId),
    queryFn: () => reportService.getVerdictReports(sessionId).then((res) => res.data),
  });
  if (!sent) return null;

  return (
    <>
      <TouchableOpacity style={styles.entry} onPress={() => setOpen(true)} activeOpacity={0.7} accessibilityRole="button">
        <Text style={styles.entryText}>이 판정이 틀렸어요{sent.length > 0 ? ` · ${sent.length}개 알림` : ''}</Text>
        <ChevronRight size={14} color={COLORS.textMuted} strokeWidth={2} />
      </TouchableOpacity>
      {open && <Sheet sessionId={sessionId} reps={reps} sent={sent} onClose={() => setOpen(false)} />}
    </>
  );
}

function Sheet({ sessionId, reps, sent, onClose }: {
  sessionId: number; reps: RepSyncRate[]; sent: Sent[]; onClose: () => void;
}) {
  const [rep, setRep] = useState<RepSyncRate | null>(null);
  const [reason, setReason] = useState<VerdictReason | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const sentFor = (r: RepSyncRate) => sent.find((s) => s.counted === isCounted(r) && s.repNo === repNoOf(r));
  const locked = !!rep && !!sentFor(rep)?.reviewed;
  // 보내는 중에는 닫지 않는다 — 결과를 못 보고 지나간다.
  const close = () => { if (!busy) onClose(); };

  const pick = (r: RepSyncRate) => {
    if (busy) return;
    setRep(r);
    // 고를 이유가 하나뿐이면 골라 둔다.
    setReason(sentFor(r)?.reason ?? (isCounted(r) ? null : 'SHOULD_COUNT'));
    setError(null);
  };

  const submit = async () => {
    const repNo = rep && repNoOf(rep);
    if (busy || !rep || !reason || repNo == null) return;
    setBusy(true);
    setError(null);
    try {
      const { data } = await reportService.reportVerdict(sessionId, { counted: isCounted(rep), repNo, reason });
      queryClient.setQueryData<Sent[]>(queryKeys.verdictReports(sessionId), (old = []) => [
        ...old.filter((s) => s.counted !== data.counted || s.repNo !== data.repNo), data,
      ]);
      setDone(true);
    } catch (caught) {
      const e = errorShape(caught);
      setError(errorText(e, '보내지 못했어요. 잠시 후 다시 시도해주세요.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">{done ? '알려 주셔서 고마워요' : '어느 회차가 틀렸나요?'}</Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="닫기"
              accessibilityState={{ disabled: busy }}
              onPress={close}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <X size={22} color={COLORS.textSecondary} strokeWidth={2} />
            </TouchableOpacity>
          </View>

          {done ? (
            <Text style={styles.body} accessibilityLiveRegion="polite">
              사람이 확인한 뒤 판정을 고치는 데 써요. 이 리포트의 점수와 횟수는 바뀌지 않아요.
            </Text>
          ) : (
            <ScrollView style={styles.scroll}>
              <Text style={styles.body}>회차의 점수와 판정, 고른 이유만 저장해요. 자세 좌표는 함께 저장하지 않아요.</Text>
              <View style={styles.chips}>
                {reps.map((r) => {
                  const on = r === rep;
                  const already = !!sentFor(r);
                  return (
                    <TouchableOpacity
                      key={`${isCounted(r)}-${repNoOf(r)}`}
                      style={[styles.chip, on && styles.on]}
                      onPress={() => pick(r)}
                      activeOpacity={0.8}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={`${nameOf(r)}, ${Math.round(r.syncRate)}%${already ? ', 이미 알림' : ''}`}
                    >
                      <Text style={styles.chipText}>{nameOf(r)}</Text>
                      <Text style={styles.chipSub}>{already ? '알림' : `${Math.round(r.syncRate)}%`}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {rep && !locked && (isCounted(rep) ? COUNTED_REASONS : REJECTED_REASONS).map((x) => {
                const on = reason === x.key;
                return (
                  <TouchableOpacity
                    key={x.key}
                    style={[styles.reason, on && styles.on]}
                    onPress={() => setReason(x.key)}
                    activeOpacity={0.8}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                  >
                    <View style={[styles.radio, on && styles.radioOn]} />
                    <Text style={styles.reasonText}>{x.label}</Text>
                  </TouchableOpacity>
                );
              })}
              {locked && <Text style={styles.body}>이미 확인한 회차예요.</Text>}
            </ScrollView>
          )}

          {error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
          <Button
            title={done ? '닫기' : '보내기'}
            size="md"
            loading={busy}
            disabled={!done && (!rep || !reason || locked)}
            onPress={done ? onClose : submit}
            style={styles.action}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  entry: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: SPACING.xs, minHeight: 44 },
  entryText: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, textDecorationLine: 'underline' },
  backdrop: { flex: 1, backgroundColor: COLORS.overlay, justifyContent: 'center', paddingHorizontal: SPACING.xl },
  sheet: {
    maxHeight: '85%', backgroundColor: COLORS.surface, borderRadius: RADIUS.xl,
    borderWidth: 1, borderColor: COLORS.cardBorder, padding: SPACING.xl,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.md },
  title: { flex: 1, fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text },
  body: { fontSize: FONT_SIZE.sm, lineHeight: 20, color: COLORS.textSecondary, marginTop: SPACING.sm, marginBottom: SPACING.md },
  scroll: { flexGrow: 0, flexShrink: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs, marginBottom: SPACING.md },
  chip: {
    minWidth: 64, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.cardBorder, backgroundColor: COLORS.card,
  },
  chipText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.text },
  chipSub: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  on: { borderColor: COLORS.selected },
  reason: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 44,
    paddingHorizontal: SPACING.md, marginBottom: SPACING.xs,
    borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.cardBorder, backgroundColor: COLORS.card,
  },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: COLORS.textMuted },
  radioOn: { borderWidth: 5, borderColor: COLORS.selected },
  reasonText: { flex: 1, fontSize: FONT_SIZE.sm, color: COLORS.text },
  error: { fontSize: FONT_SIZE.sm, color: COLORS.error, marginTop: SPACING.sm },
  action: { marginTop: SPACING.lg },
});
