import { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { Ban, ChevronRight, Crown, ShieldAlert, X } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import Button from '@/components/ui/Button';
import { queryClient, queryKeys } from '@/lib/queryClient';
import { moderationService } from '@/services/moderationService';
import { errorText } from '@/components/group/screen/groupText';
import type { ReportReason, ReportTargetType } from '@/types/moderation';
import { errorShape } from '@/utils/apiError';

/** 무엇을 신고하나 — 글·응원·사용자. targetId 는 서버가 준 id 다(글의 seq 가 아니다). */
export interface ModerationTarget {
  type: ReportTargetType;
  targetId: number;
  /** 그 글·응원을 쓴 사람(사용자 신고면 그 사람) — 차단할 상대 */
  memberId: number;
  username: string;
}

// 서버 enum(ReportReason) 이름이 그대로 저장된다. 문구만 앱이 정한다 — Claude 선택(사용자 미확정).
const REASONS: { key: ReportReason; label: string }[] = [
  { key: 'SPAM', label: '스팸·광고' },
  { key: 'ABUSE', label: '욕설·괴롭힘' },
  { key: 'SEXUAL', label: '음란하거나 선정적인 내용' },
  { key: 'HATE', label: '혐오·차별' },
  { key: 'PRIVACY', label: '개인정보 노출' },
  { key: 'OTHER', label: '기타' },
];
const DETAIL_MAX = 300; // 서버 ReportRequestDto.detail @Size(max = 300)

const REPORT_LABEL: Record<ReportTargetType, string> = {
  FEED_POST: '이 글 신고하기',
  CHEER: '이 응원 신고하기',
  MEMBER: '이 사용자 신고하기',
};

type Step = 'menu' | 'transfer' | 'report' | 'block' | 'reported' | 'blocked';

interface Props {
  target: ModerationTarget | null;
  /** 이미 내가 차단한 사람인가 — 메뉴가 «차단 해제» 로 바뀐다 */
  isBlocked?: boolean;
  /** 있으면 «그룹장 넘기기» 가 메뉴에 붙는다(모임 멤버 줄, 그룹장만). 실패하면 던진다 — 이유를 창 안에 보인다 */
  onTransfer?: () => Promise<void>;
  onClose: () => void;
  onReported: (target: ModerationTarget) => void;
  onBlocked: (target: ModerationTarget) => void;
  onUnblocked: (target: ModerationTarget) => void;
}

/**
 * 신고·차단 시트 (문서 40 §5). 메뉴 → 신고 사유 또는 차단 확인 → 끝남 안내를 한 창 안에서 넘긴다.
 *
 * 확인·실패를 Alert 로 띄우지 않는 이유: iOS 는 닫히는 중인 Modal 위에 Alert 를 띄우면 사라지고, 웹은 confirm 이라
 * 선택지가 둘뿐이다(utils/alert.ts).
 */
export default function ModerationSheet({
  target, isBlocked = false, onTransfer, onClose, onReported, onBlocked, onUnblocked,
}: Props) {
  const [step, setStep] = useState<Step>('menu');
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 열 때마다 처음부터 — 지난번에 고른 사유로 다른 글을 신고하지 않게.
  useEffect(() => {
    if (!target) return;
    setStep('menu');
    setReason(null);
    setDetail('');
    setError(null);
  }, [target]);

  if (!target) return null;

  const go = (next: Step) => { setError(null); setStep(next); };
  // 보내는 중에는 닫지 않는다 — 닫고 다른 글을 열면 앞 요청의 결과가 그 창에 뜬다.
  const close = () => { if (!busy) onClose(); };

  const run = async (request: () => Promise<unknown>, fallback: string, done: () => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await request();
      done();
    } catch (caught) {
      const e = errorShape(caught);
      setError(errorText(e, fallback));
    } finally {
      setBusy(false);
    }
  };

  const submitReport = () => {
    if (!reason) return;
    const text = detail.trim();
    void run(
      () => moderationService.report({
        targetType: target.type, targetId: target.targetId, reason, ...(text ? { detail: text } : {}),
      }),
      '신고하지 못했어요. 잠시 후 다시 시도해주세요.',
      () => { onReported(target); setStep('reported'); },
    );
  };
  // 차단하면 그 사람의 알림도 안 보여야 한다 — 캐시에 남은 목록이 잠깐이라도 뜨지 않게 지운다.
  const forgetBlockCaches = () => {
    queryClient.removeQueries({ queryKey: queryKeys.blocked });
    queryClient.removeQueries({ queryKey: queryKeys.notifications });
  };
  const submitBlock = () => void run(
    () => moderationService.block(target.memberId),
    '차단하지 못했어요. 잠시 후 다시 시도해주세요.',
    () => { forgetBlockCaches(); onBlocked(target); setStep('blocked'); },
  );
  const submitUnblock = () => void run(
    () => moderationService.unblock(target.memberId),
    '차단을 풀지 못했어요. 잠시 후 다시 시도해주세요.',
    () => { forgetBlockCaches(); onUnblocked(target); onClose(); },
  );

  const submitTransfer = () => {
    if (onTransfer) void run(onTransfer, '그룹장을 넘기지 못했어요.', onClose);
  };

  const title = step === 'transfer' ? '그룹장 넘기기' : step === 'report' ? '신고하기'
    : step === 'block' ? `${target.username}님을 차단할까요?`
      : step === 'reported' ? '신고했어요'
        : step === 'blocked' ? '차단했어요'
          : `${target.username}님`;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">{title}</Text>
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

          {step === 'menu' && (
            <View style={styles.menu}>
              {onTransfer && (
                <MenuRow Icon={Crown} label="그룹장 넘기기" onPress={() => go('transfer')} />
              )}
              <MenuRow Icon={ShieldAlert} label={REPORT_LABEL[target.type]} onPress={() => go('report')} />
              {isBlocked ? (
                <MenuRow Icon={Ban} label={busy ? '차단 푸는 중...' : '차단 해제'} disabled={busy} onPress={submitUnblock} />
              ) : (
                <MenuRow Icon={Ban} label="이 사용자 차단하기" onPress={() => go('block')} />
              )}
            </View>
          )}

          {step === 'report' && (
            <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll}>
              <Text style={styles.body}>이유를 골라주세요. 누가 신고했는지는 상대에게 알리지 않아요.</Text>
              {REASONS.map((r) => {
                const on = reason === r.key;
                return (
                  <TouchableOpacity
                    key={r.key}
                    style={[styles.reason, on && styles.reasonOn]}
                    onPress={() => setReason(r.key)}
                    activeOpacity={0.8}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                  >
                    <View style={[styles.radio, on && styles.radioOn]} />
                    <Text style={styles.reasonText}>{r.label}</Text>
                  </TouchableOpacity>
                );
              })}
              <TextInput
                accessibilityLabel="자세한 내용(선택)"
                style={styles.input}
                placeholder="자세한 내용(선택)"
                placeholderTextColor={COLORS.textPlaceholder}
                selectionColor={COLORS.primary}
                value={detail}
                onChangeText={setDetail}
                maxLength={DETAIL_MAX}
                multiline
                textAlignVertical="top"
              />
            </ScrollView>
          )}

          {step === 'transfer' && (
            <Text style={styles.body}>{target.username}님에게 그룹장을 넘길까요? 나는 일반 멤버가 돼요.</Text>
          )}
          {step === 'block' && (
            <Text style={styles.body}>
              서로의 글과 응원이 안 보이고 재촉·응원 알림도 오가지 않아요. 모임에는 둘 다 그대로 남아요.
              {'\n'}마이페이지 «차단한 사용자» 에서 언제든 풀 수 있어요.
            </Text>
          )}
          {step === 'reported' && (
            <Text style={styles.body} accessibilityLiveRegion="polite">
              {target.type === 'MEMBER'
                ? '검토 후 조치할게요. 이 사용자의 글을 보고 싶지 않다면 차단할 수 있어요.'
                : '검토 후 조치할게요. 신고한 내용은 이제 나에게 보이지 않아요.'}
            </Text>
          )}
          {step === 'blocked' && (
            <Text style={styles.body} accessibilityLiveRegion="polite">이제 {target.username}님의 글과 응원이 보이지 않아요.</Text>
          )}

          {error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}

          {step === 'transfer' && (
            <View style={styles.actions}>
              <Button title="뒤로" variant="ghost" size="md" disabled={busy} onPress={() => go('menu')} style={styles.sub} />
              <Button title="넘기기" size="md" loading={busy} onPress={submitTransfer} style={styles.main} />
            </View>
          )}
          {step === 'report' && (
            <View style={styles.actions}>
              <Button title="뒤로" variant="ghost" size="md" disabled={busy} onPress={() => go('menu')} style={styles.sub} />
              <Button title="신고 보내기" size="md" loading={busy} disabled={!reason} onPress={submitReport} style={styles.main} />
            </View>
          )}
          {step === 'block' && (
            <View style={styles.actions}>
              <Button title="뒤로" variant="ghost" size="md" disabled={busy} onPress={() => go('menu')} style={styles.sub} />
              <Button title="차단하기" size="md" loading={busy} onPress={submitBlock} style={styles.main} />
            </View>
          )}
          {step === 'reported' && (
            <View style={styles.actions}>
              {!isBlocked && (
                <Button title="차단도 하기" variant="ghost" size="md" onPress={() => go('block')} style={styles.sub} />
              )}
              <Button title="확인" size="md" onPress={onClose} style={styles.main} />
            </View>
          )}
          {step === 'blocked' && (
            <View style={styles.actions}>
              <Button title="확인" size="md" onPress={onClose} style={styles.main} />
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function MenuRow({ Icon, label, disabled, onPress }: {
  Icon: typeof Ban; label: string; disabled?: boolean; onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={styles.row}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
    >
      <Icon size={18} color={COLORS.primary} strokeWidth={2} />
      <Text style={styles.rowText}>{label}</Text>
      <ChevronRight size={14} color={COLORS.textMuted} strokeWidth={2} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: COLORS.overlay, justifyContent: 'center', paddingHorizontal: SPACING.xl },
  sheet: {
    maxHeight: '85%',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.xl,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.md },
  title: { flex: 1, fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.text },
  body: { fontSize: FONT_SIZE.sm, lineHeight: 20, color: COLORS.textSecondary, marginTop: SPACING.sm, marginBottom: SPACING.md },
  menu: { marginTop: SPACING.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 48 },
  rowText: { flex: 1, fontSize: FONT_SIZE.md, color: COLORS.text },
  scroll: { flexGrow: 0, flexShrink: 1 },
  reason: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 44,
    paddingHorizontal: SPACING.md, marginBottom: SPACING.xs,
    borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.cardBorder, backgroundColor: COLORS.card,
  },
  reasonOn: { borderColor: COLORS.primary },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: COLORS.textMuted },
  radioOn: { borderWidth: 5, borderColor: COLORS.primary },
  reasonText: { flex: 1, fontSize: FONT_SIZE.sm, color: COLORS.text },
  input: {
    minHeight: 72, marginTop: SPACING.sm, padding: SPACING.md,
    backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.cardBorder, borderRadius: RADIUS.md,
    color: COLORS.text, fontSize: FONT_SIZE.sm,
  },
  error: { fontSize: FONT_SIZE.sm, color: COLORS.error, marginTop: SPACING.sm },
  actions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.lg },
  sub: { flex: 1 },
  main: { flex: 2 },
});
