import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { X } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';
import { useReduceMotion } from '@/utils/useReduceMotion';

interface DialogProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  /** 보내는 중 — ✕ 와 뒤로 가기로 닫히지 않는다. 닫으면 결과를 못 보고 지나간다 */
  busy?: boolean;
  /** 늘 보이는 아래쪽(버튼·오류). 내용이 길어지면 내용만 스크롤된다 */
  footer?: ReactNode;
  children?: ReactNode;
}

/**
 * 화면 위에 뜨는 창(#1554). 닫는 길은 어디서나 둘 — ✕ 와 뒤로 가기.
 * 바깥을 눌러서는 닫히지 않는다: 창마다 적거나 고르던 것이 있어 잘못 누르면 사라진다.
 * 짧게 묻고 답만 받는 확인은 `Alert` 를 쓴다(utils/alertUsage.test.cjs).
 */
export default function Dialog({ visible, title, onClose, busy = false, footer, children }: DialogProps) {
  const reduceMotion = useReduceMotion();
  const close = () => { if (!busy) onClose(); };
  return (
    <Modal visible={visible} transparent animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={styles.dialog} accessibilityViewIsModal>
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">{title}</Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="닫기"
              accessibilityState={{ disabled: busy }}
              onPress={close}
              hitSlop={{ top: 11, bottom: 11, left: 11, right: 11 }}
            >
              <X size={22} color={COLORS.textSecondary} strokeWidth={2} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled">{children}</ScrollView>
          {footer && <View style={styles.footer}>{footer}</View>}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: COLORS.overlay, justifyContent: 'center', paddingHorizontal: SPACING.xl },
  dialog: {
    maxHeight: '85%',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.xl,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.md, marginBottom: SPACING.md },
  title: { flex: 1, fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text },
  body: { flexGrow: 0, flexShrink: 1 },
  footer: { marginTop: SPACING.lg, gap: SPACING.sm },
});
