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
} from 'react-native';
import { X, ChevronRight } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import Button from '@/components/ui/Button';

// 레퍼런스 «응원 보내기» 모달의 정형 문구 — 백엔드는 문구를 모르고 message 문자열만 받는다(≤100자)
const PRESETS = [
  '😄 오늘도 힘내',
  '😊 괜찮아..',
  '👏 칭찬해요!',
  '🔥 응원해요',
  '😅 고생했어',
  '💪 할 수 있다!',
  '😆 다음에 같이 운동하자',
  '😮 대단해!',
  '🔥',
  '💯 100점 드려요',
  '💗',
  '😎 진정한 운동인',
];

export const CHEER_MAX_LENGTH = 100;

interface CheerModalProps {
  visible: boolean;
  targetName: string;
  sending?: boolean;
  onClose: () => void;
  onSend: (message: string) => void;
}

export default function CheerModal({ visible, targetName, sending, onClose, onSend }: CheerModalProps) {
  // 디자인대로 칩은 여러 개 고를 수 있다 — 고른 순서대로 이어 붙이고, 직접 입력은 맨 뒤에 붙는다
  const [selected, setSelected] = useState<string[]>([]);
  const [custom, setCustom] = useState('');

  // 열 때마다 초기화 — 지난번 고른 칩이 남아 있으면 «보냈는데 다른 문구가 갔다» 가 된다
  useEffect(() => {
    if (visible) {
      setSelected([]);
      setCustom('');
    }
  }, [visible]);

  const toggle = (p: string) =>
    setSelected((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));

  const message = [...selected, custom.trim()].filter(Boolean).join(' ');
  const tooLong = message.length > CHEER_MAX_LENGTH;
  const canSend = !!message && !tooLong && !sending;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>응원 보내기</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="닫기" onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <X size={22} color={COLORS.textSecondary} strokeWidth={2} />
            </TouchableOpacity>
          </View>
          <Text style={styles.subtitle}>{targetName}님에게 한마디</Text>

          <View style={styles.chips}>
            {PRESETS.map((p) => {
              const active = selected.includes(p);
              return (
                <TouchableOpacity
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: active }}
                  key={p}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => toggle(p)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{p}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.customRow}>
            <View style={styles.customLabel}>
              <Text style={styles.customToggleText}>직접 입력</Text>
              <ChevronRight size={16} color={COLORS.action} strokeWidth={2} />
            </View>
            <TextInput
              accessibilityLabel="응원 메시지 직접 입력"
              style={styles.input}
              placeholder="내용을 입력해주세요"
              placeholderTextColor={COLORS.textPlaceholder}
              selectionColor={COLORS.action}
              value={custom}
              onChangeText={(t) => setCustom(t.slice(0, CHEER_MAX_LENGTH))}
              maxLength={CHEER_MAX_LENGTH}
            />
          </View>
          {tooLong && (
            <Text style={styles.counter}>너무 길어요 ({message.length}/{CHEER_MAX_LENGTH}) — 칩을 조금 줄여주세요</Text>
          )}

          <View style={styles.actions}>
            <Button title="닫기" variant="ghost" size="md" onPress={onClose} style={styles.actionBtn} />
            <Button
              title="응원 보내기"
              size="md"
              loading={sending}
              disabled={!canSend}
              onPress={() => canSend && onSend(message)}
              style={styles.sendBtn}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.xl,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text },
  subtitle: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2, marginBottom: SPACING.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  chip: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
  },
  chipActive: { backgroundColor: COLORS.selected, borderColor: COLORS.selected },
  chipText: { fontSize: FONT_SIZE.sm, color: COLORS.text },
  chipTextActive: { color: COLORS.onSelected, fontWeight: '700' },
  customToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginTop: SPACING.lg,
    marginBottom: SPACING.sm,
  },
  customRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginTop: SPACING.lg },
  customLabel: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  customToggleText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.action },
  input: {
    flex: 1,
    height: 44,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    color: COLORS.text,
    fontSize: FONT_SIZE.sm,
  },
  counter: { alignSelf: 'flex-end', fontSize: FONT_SIZE.xs, color: COLORS.textMuted, marginTop: 2 },
  actions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.lg },
  actionBtn: { flex: 1 },
  sendBtn: { flex: 2 },
});
