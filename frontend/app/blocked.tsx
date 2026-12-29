import { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ChevronLeft } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import CommunityRoute from '@/components/ui/CommunityRoute';
import LoadError from '@/components/ui/LoadError';
import { errorText } from '@/components/group/screen/groupText';
import { queryClient, queryKeys, STALE } from '@/lib/queryClient';
import { useFocusQuery } from '@/lib/useFocusQuery';
import { moderationService } from '@/services/moderationService';
import { Alert } from '@/utils/alert';
import { devWarn } from '@/utils/devLog';
import type { BlockedMember } from '@/types/moderation';
import { errorShape } from '@/utils/apiError';

/** 차단한 사용자 — 마이페이지에서 들어온다. 목록과 해제(문서 40 §5). */
export default function BlockedScreenRoute() {
  return (
    <CommunityRoute>
      <BlockedScreen />
    </CommunityRoute>
  );
}

function BlockedScreen() {
  const router = useRouter();
  const [busy, setBusy] = useState<Set<number>>(new Set());

  // 차단은 이 앱에서만 바뀐다 — 바꾸는 곳(여기·ModerationSheet)에서 캐시를 고치므로 그동안은 다시 안 받는다.
  const { data: items, failed, reload } = useFocusQuery({
    queryKey: queryKeys.blocked,
    staleTime: STALE.profile,
    queryFn: async () => {
      try {
        return (await moderationService.listBlocked()).data;
      } catch (caught) {
        const e = errorShape(caught);
        devWarn('[blocks] status=', e?.response?.status);
        throw caught;
      }
    },
  });

  const unblock = async (m: BlockedMember) => {
    setBusy((prev) => new Set(prev).add(m.memberId));
    try {
      await moderationService.unblock(m.memberId);
      // 받고 있던 옛 목록이 뒤늦게 와서 푼 사람을 되살리지 않게 먼저 취소한다.
      await queryClient.cancelQueries({ queryKey: queryKeys.blocked });
      queryClient.setQueryData<BlockedMember[]>(queryKeys.blocked, (prev) => prev?.filter((x) => x.memberId !== m.memberId));
      queryClient.removeQueries({ queryKey: queryKeys.notifications });
    } catch (caught) {
      const e = errorShape(caught);
      Alert.alert('차단을 풀지 못했어요', errorText(e, '차단을 풀지 못했어요. 잠시 후 다시 시도해주세요.'));
    } finally {
      setBusy((prev) => {
        const next = new Set(prev);
        next.delete(m.memberId);
        return next;
      });
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <ChevronLeft size={24} color={COLORS.text} strokeWidth={2} />
        </TouchableOpacity>
        <Text style={styles.title}>차단한 사용자</Text>
        <View style={{ width: 24 }} />
      </View>

      {failed && !items ? (
        <LoadError message="차단한 사용자를 불러오지 못했어요." onRetry={reload} />
      ) : !items ? (
        <ActivityIndicator color={COLORS.progress} style={{ marginTop: SPACING.xxxl }} />
      ) : items.length === 0 ? (
        <Text style={styles.empty}>차단한 사용자가 없어요.</Text>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          <Text style={styles.hint}>차단을 풀면 서로의 글과 응원이 다시 보여요.</Text>
          {items.map((m) => {
            const pending = busy.has(m.memberId);
            return (
              <View key={m.memberId} style={styles.row}>
                <View style={styles.avatar}><Text style={styles.avatarText}>{m.username.slice(0, 1)}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name} numberOfLines={1}>{m.username}</Text>
                  <Text style={styles.date}>{m.blockedAt.slice(0, 10).replaceAll('-', '.')} 차단</Text>
                </View>
                <TouchableOpacity
                  style={[styles.btn, pending && { opacity: 0.5 }]}
                  onPress={() => void unblock(m)}
                  disabled={pending}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`${m.username}님 차단 해제`}
                  accessibilityState={{ disabled: pending, busy: pending }}
                >
                  <Text style={styles.btnText}>차단 해제</Text>
                </TouchableOpacity>
              </View>
            );
          })}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md,
  },
  title: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.text },
  list: { paddingHorizontal: SPACING.xxl, paddingBottom: SPACING.xxxl },
  hint: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginBottom: SPACING.md },
  empty: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, textAlign: 'center', marginTop: SPACING.xxxl },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md, padding: SPACING.md, marginBottom: SPACING.sm,
    backgroundColor: COLORS.card, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.cardBorder,
  },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.surfaceLight, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.text },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text },
  date: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted, marginTop: 2 },
  btn: { minHeight: 36, justifyContent: 'center', paddingHorizontal: SPACING.md, borderRadius: RADIUS.full, borderWidth: 1, borderColor: COLORS.cardBorder },
  btnText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.text },
});
