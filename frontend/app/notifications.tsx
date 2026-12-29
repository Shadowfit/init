import { devWarn } from '@/utils/devLog';
import { useCallback, useState } from 'react';
import { useInfiniteQuery, type InfiniteData } from '@tanstack/react-query';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { ChevronLeft, BellRing, Heart } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, SPACING, RADIUS } from '@/constants/Colors';
import { queryClient, queryKeys } from '@/lib/queryClient';
import { notificationService } from '@/services/notificationService';
import LoadError from '@/components/ui/LoadError';
import { useReloadOnReconnect } from '@/utils/network';
import type { Notification, PageResponse } from '@/types/social';
import CommunityRoute from '@/components/ui/CommunityRoute';
import { errorShape } from '@/utils/apiError';

const PAGE_SIZE = 20;
type Pages = InfiniteData<PageResponse<Notification>, number>;

// 새로 받을 때는 첫 페이지만 — 그대로 두면 useInfiniteQuery 가 내려 본 페이지를 전부 다시 받는다.
function refreshFirstPage() {
  queryClient.setQueryData<Pages>(queryKeys.notifications, (prev) =>
    prev && prev.pages.length > 1 ? { pages: prev.pages.slice(0, 1), pageParams: prev.pageParams.slice(0, 1) } : prev);
  return queryClient.refetchQueries({ queryKey: queryKeys.notifications, exact: true }, { cancelRefetch: false });
}

// "2026-09-17T08:05:00" → "9.17 08:05" (오늘이면 "08:05")
function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const now = new Date();
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return sameDay ? `${hh}:${mm}` : `${d.getMonth() + 1}.${d.getDate()} ${hh}:${mm}`;
}

// 보낸 사람이 탈퇴하면 sender* 가 전부 null — 화면은 «탈퇴한 회원»
function senderName(n: Notification): string {
  return n.senderUsername ?? '탈퇴한 회원';
}

function bodyText(n: Notification): string {
  if (n.type === 'CHEER') return n.message ?? '';
  return '오늘 운동을 재촉했어요 👊';
}

// 커뮤니티 스위치가 꺼져 있으면 홈으로 — 딥링크·옛 푸시로도 못 연다(components/ui/CommunityRoute.tsx).
export default function NotificationsScreenRoute() {
  return (
    <CommunityRoute>
      <NotificationsScreen />
    </CommunityRoute>
  );
}

function NotificationsScreen() {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const { data, hasNextPage, isFetching, isFetchingNextPage, isFetchNextPageError, isError, fetchNextPage } = useInfiniteQuery({
    queryKey: queryKeys.notifications,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      try {
        return (await notificationService.list(pageParam, PAGE_SIZE)).data;
      } catch (caught) {
        const e = errorShape(caught);
        devWarn('[notifications] status=', e?.response?.status, 'data=', JSON.stringify(e?.response?.data));
        throw caught;
      }
    },
    getNextPageParam: (last, _pages, page) => (page + 1 < last.totalPages ? page + 1 : undefined),
    // 캐시가 있으면 먼저 보여 주고, 새로 받기는 아래 포커스에서 첫 페이지만 한다.
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    networkMode: 'always',
  }, queryClient);
  const items = data?.pages.flatMap((p) => p.content) ?? [];
  // 실패를 «알림 없음» 과 구분한다 — 안 그러면 네트워크가 끊긴 사용자가 «아직 받은 알림이 없어요» 를 본다.
  const loadError = isError && !isFetching;

  // 다음 페이지를 못 가져왔으면 그 페이지부터, 아니면 처음부터 다시.
  const retry = useCallback(() => {
    if (isFetchNextPageError) void fetchNextPage();
    else void refreshFirstPage();
  }, [isFetchNextPageError, fetchNextPage]);
  useReloadOnReconnect(loadError, retry);

  useFocusEffect(useCallback(() => { void refreshFirstPage(); }, []));

  // 읽음은 낙관적으로 — 실패하면 되돌린다. 누른 표시를 목록과 따로 두어, 누르기 전에 떠난 조회가 늦게 와도 안 풀린다.
  const [pressed, setPressed] = useState<ReadonlySet<number>>(new Set());
  const isRead = (n: Notification) => n.read || pressed.has(n.id);
  const handlePress = async (n: Notification) => {
    if (isRead(n)) return;
    setPressed((prev) => new Set(prev).add(n.id));
    try {
      await notificationService.markRead(n.id);
      queryClient.setQueryData<Pages>(queryKeys.notifications, (prev) => prev && {
        ...prev,
        pages: prev.pages.map((p) => ({ ...p, content: p.content.map((x) => (x.id === n.id ? { ...x, read: true } : x)) })),
      });
    } catch {
      setPressed((prev) => {
        const next = new Set(prev);
        next.delete(n.id);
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
        <Text style={styles.title}>알림</Text>
        <View style={{ width: 24 }} />
      </View>

      <FlatList
        data={items}
        keyExtractor={(n) => String(n.id)}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); void refreshFirstPage().finally(() => setRefreshing(false)); }}
            tintColor={COLORS.progress}
          />
        }
        onEndReachedThreshold={0.4}
        // 실패한 뒤에는 자동으로 다음 페이지를 또 부르지 않는다 — 끊긴 채로 스크롤 끝에 닿을 때마다 요청이 쏟아진다.
        onEndReached={() => { if (hasNextPage && !isFetching && !loadError) void fetchNextPage(); }}
        ListEmptyComponent={
          isFetching ? (
            <ActivityIndicator color={COLORS.progress} style={{ marginTop: SPACING.xxxl }} />
          ) : loadError ? (
            <LoadError message="알림을 불러오지 못했어요. 네트워크를 확인해주세요." onRetry={retry} />
          ) : (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>아직 받은 알림이 없어요</Text>
              <Text style={styles.emptySub}>모임 친구가 재촉하거나 응원하면 여기에 쌓여요</Text>
            </View>
          )
        }
        ListFooterComponent={
          isFetchingNextPage ? (
            <ActivityIndicator color={COLORS.progress} style={{ marginVertical: SPACING.lg }} />
          ) : loadError && items.length > 0 ? (
            <LoadError message="알림을 더 불러오지 못했어요." onRetry={retry} />
          ) : null
        }
        renderItem={({ item: n }) => {
          const isCheer = n.type === 'CHEER';
          return (
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.card, !isRead(n) && styles.cardUnread]}
              onPress={() => handlePress(n)}
              activeOpacity={0.8}
            >
              <View style={[styles.icon, isCheer ? styles.iconCheer : styles.iconNudge]}>
                {isCheer ? (
                  <Heart size={18} color={COLORS.decor} strokeWidth={2.25} />
                ) : (
                  <BellRing size={18} color={COLORS.onHighlight} strokeWidth={2.25} />
                )}
              </View>
              <View style={styles.body}>
                <View style={styles.bodyTop}>
                  <Text style={styles.sender} numberOfLines={1}>
                    {senderName(n)}
                    <Text style={styles.senderSuffix}>{isCheer ? '님의 응원' : '님의 재촉'}</Text>
                  </Text>
                  <Text style={styles.time}>{formatTime(n.createdAt)}</Text>
                </View>
                <Text style={[styles.message, isCheer && styles.messageCheer]}>{bodyText(n)}</Text>
              </View>
              {!isRead(n) && <View style={styles.dot} accessibilityLabel="읽지 않음" />}
            </TouchableOpacity>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
  },
  title: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.text },
  list: { paddingHorizontal: SPACING.xl, paddingBottom: SPACING.xxxl, gap: SPACING.sm },
  empty: { alignItems: 'center', marginTop: SPACING.xxxl * 2, gap: SPACING.xs },
  emptyText: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textSecondary },
  emptySub: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    padding: SPACING.lg,
  },
  cardUnread: { borderColor: COLORS.highlight },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  iconNudge: { backgroundColor: COLORS.highlight },
  iconCheer: { backgroundColor: COLORS.decorSurface },
  body: { flex: 1 },
  bodyTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.sm },
  sender: { flex: 1, fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.text },
  senderSuffix: { fontWeight: '400', color: COLORS.textSecondary },
  time: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted },
  message: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, marginTop: 4 },
  messageCheer: { color: COLORS.text, fontSize: FONT_SIZE.md },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.highlight },
});
