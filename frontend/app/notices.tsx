import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import LoadError from '@/components/ui/LoadError';
import { ChevronLeft } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';
import { markNoticesSeen } from '@/lib/noticeSeen';
import { queryKeys } from '@/lib/queryClient';
import { useFocusQuery } from '@/lib/useFocusQuery';
import { noticeService } from '@/services/noticeService';

/** 공지사항(문서 43) — 마이페이지에서 들어온다. 읽기만 한다. 쓰는 곳은 관리자 웹이다. */
export default function NoticesScreen() {
  const router = useRouter();
  const { data, loading, failed, reload } = useFocusQuery({ queryKey: queryKeys.notices, queryFn: noticeService.list });
  const [openId, setOpenId] = useState<number | null>(null);

  useEffect(() => {
    if (data) void markNoticesSeen(data);
  }, [data]);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <ChevronLeft size={24} color={COLORS.text} strokeWidth={2} />
        </TouchableOpacity>
        <Text style={styles.title} accessibilityRole="header">공지사항</Text>
        <View style={{ width: 24 }} />
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.progress} style={{ marginTop: SPACING.xxxl }} />
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {failed && <LoadError message="공지사항을 불러오지 못했어요." onRetry={reload} />}
          {data?.length === 0 && <Text style={styles.empty}>공지사항이 없어요.</Text>}
          {data?.map((n) => {
            const open = openId === n.id;
            return (
              <View key={n.id} style={styles.card}>
                <TouchableOpacity
                  style={styles.cardHead}
                  onPress={() => setOpenId(open ? null : n.id)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`${n.pinned ? '고정된 공지, ' : ''}${n.title}`}
                  accessibilityState={{ expanded: open }}
                >
                  <Text style={styles.cardTitle}>{n.title}</Text>
                  <Text style={styles.meta}>
                    {n.pinned && <Text style={styles.pinned}>고정 · </Text>}
                    {n.publishedAt.slice(0, 10).replaceAll('-', '.')}
                  </Text>
                </TouchableOpacity>
                {open && <Text style={styles.body} selectable>{n.content}</Text>}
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
  title: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.text },
  list: { paddingHorizontal: SPACING.xxl, paddingTop: SPACING.sm, paddingBottom: SPACING.xxxl },
  empty: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, textAlign: 'center', marginTop: SPACING.xxxl },
  card: {
    marginBottom: SPACING.md, backgroundColor: COLORS.card,
    borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.cardBorder,
  },
  cardHead: { padding: SPACING.lg, gap: SPACING.xs },
  cardTitle: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.text },
  meta: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  pinned: { color: COLORS.highlight, fontWeight: '700' },
  body: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.lg, fontSize: FONT_SIZE.sm, lineHeight: 21, color: COLORS.text },
});
