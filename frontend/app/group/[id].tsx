import { devWarn } from '@/utils/devLog';
import { useCallback, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Share,
} from 'react-native';
import { Alert } from '@/utils/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { ChevronLeft, LogOut } from '@/components/ui/icons';
import { COLORS, SPACING } from '@/constants/Colors';
import FriendStatusList from '@/components/social/FriendStatusList';
import CheerModal from '@/components/social/CheerModal';
import ModerationSheet, { type ModerationTarget } from '@/components/social/ModerationSheet';
import { moderationService } from '@/services/moderationService';
import { groupService } from '@/services/groupService';
import LoadError from '@/components/ui/LoadError';
import Loading from '@/components/ui/Loading';
import { useReloadOnReconnect } from '@/utils/network';
import { useAuthStore } from '@/stores/authStore';
import { queryClient, queryKeys, STALE } from '@/lib/queryClient';
import {
  parseFeedPayload,
  type GroupAttendanceCalendar,
  type GroupDetail,
  type MemberAttendanceStatus,
} from '@/types/social';
import type { BlockedMember } from '@/types/moderation';
import { styles } from '@/components/group/screen/styles';
import { errorText } from '@/components/group/screen/groupText';
import { useGroupFeed } from '@/components/group/screen/useGroupFeed';
import { FeedEmpty, FeedFooter, FeedRow } from '@/components/group/screen/GroupFeedSection';
import { REACTION_KINDS } from '@/utils/reactions';
import { AttendanceCalendar, GroupInfoCard, MemberRow } from '@/components/group/screen/sections';
import CommunityRoute from '@/components/ui/CommunityRoute';
import { errorShape } from '@/utils/apiError';

/**
 * 모임 상세 — 모임 카드(초대 코드), 멤버, 출석 캘린더, 구성원 운동 현황, 모임 피드.
 *
 * 2026-12-09 에 600줄이 넘던 이 파일을 나눴다. 동작은 그대로다. 이 파일에는 상세 불러오기와
 * 그룹장·탈퇴 동작, 화면 조립만 남는다.
 * - components/group/screen/useGroupFeed.ts       — 피드 페이지, 응원 보내기·지우기, 리액션, 응원 펼치기
 * - components/group/screen/GroupFeedSection.tsx  — 피드 글 한 줄, 빈 목록, 목록 끝
 * - components/group/screen/sections.tsx          — 모임 카드, 멤버 줄, 출석 캘린더
 * - components/group/screen/groupText.ts          — 출석 칸 색, 피드 시각, 서버 오류 문구
 * - components/group/screen/styles.ts             — 스타일
 */
// 커뮤니티 스위치가 꺼져 있으면 홈으로 — 딥링크·옛 푸시로도 못 연다(components/ui/CommunityRoute.tsx).
export default function GroupDetailScreenRoute() {
  return (
    <CommunityRoute>
      <GroupDetailScreen />
    </CommunityRoute>
  );
}

function GroupDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const groupId = Number(id);
  const me = useAuthStore((s) => s.user);

  // 전에 본 모임이면 캐시의 값으로 바로 그리고, 포커스 조회가 새 값으로 바꾼다(#1564).
  const [detail, setDetail] = useState<GroupDetail | null>(
    () => queryClient.getQueryData<GroupDetail>(queryKeys.groupDetail(groupId)) ?? null);
  const [statuses, setStatuses] = useState<MemberAttendanceStatus[]>(
    () => queryClient.getQueryData<MemberAttendanceStatus[]>(queryKeys.groupStatuses(groupId)) ?? []);
  const [attendance, setAttendance] = useState<GroupAttendanceCalendar | null>(null);
  const [loading, setLoading] = useState(detail === null);
  // 상세 로딩이 접근 오류(403·404)가 아닌 이유로 실패했다 — 이게 없으면 detail 이 null 인 채 스피너가 영원히 돈다.
  const [detailError, setDetailError] = useState(false);
  const feedState = useGroupFeed(groupId);
  const { loadFeed } = feedState;

  // 신고·차단 시트가 열린 대상. 내가 차단한 사람 목록은 멤버 줄의 «차단함» 표시와 «차단 해제» 메뉴에만 쓴다 —
  // 글·응원·현황은 서버가 걸러서 준다(문서 40 R3).
  const [moderating, setModerating] = useState<ModerationTarget | null>(null);
  const [blockedIds, setBlockedIds] = useState<Set<number>>(
    () => new Set(queryClient.getQueryData<BlockedMember[]>(queryKeys.blocked)?.map((b) => b.memberId)));

  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth() + 1);
  // loadAll 이 «지금 보고 있는 달» 을 읽는 자리. state 를 의존성에 넣으면 달을 넘길 때마다 loadAll 이 새로 만들어져
  // 포커스 조회가 다시 돌고, 출석을 두 번 받는 데다 피드가 첫 페이지로 돌아간다(«더 보기» 로 펼친 글이 사라진다).
  const viewRef = useRef({ year: viewYear, month: viewMonth });

  // 출석 캘린더 조회 실패 — 예전에는 로그만 남겨 빈 달력(«아무도 운동 안 함»)과 구분이 안 됐다(문서 38 F2).
  const [attendanceError, setAttendanceError] = useState(false);
  // 달을 빠르게 넘기면 늦게 온 앞 달 응답이 뒤 달 결과·오류를 덮어쓴다 — 마지막 요청의 응답만 반영한다.
  const attendanceSeq = useRef(0);
  const loadAttendance = useCallback((year: number, month: number) => {
    const seq = ++attendanceSeq.current;
    setAttendanceError(false);
    const queryKey = queryKeys.groupAttendance(groupId, year, month);
    // 본 적 있는 달은 바로 그린다.
    const cached = queryClient.getQueryData<GroupAttendanceCalendar>(queryKey);
    if (cached) setAttendance(cached);
    const today = new Date();
    const past = year * 12 + month < today.getFullYear() * 12 + today.getMonth() + 1;
    queryClient
      // 이번 달은 포커스마다 새로 받는다. 지난 달은 60초(멤버가 드나들거나 기록을 지울 때만 바뀐다).
      .fetchQuery({
        queryKey,
        queryFn: () => groupService.getAttendance(groupId, year, month).then((res) => res.data),
        staleTime: past ? STALE.group : 0,
      })
      .then((data) => {
        if (seq === attendanceSeq.current) setAttendance(data);
      })
      .catch((e) => {
        devWarn('[attendance] status=', e?.response?.status);
        if (seq !== attendanceSeq.current) return;
        // 남아 있는 값(다른 달이거나 이전 조회)을 이 달의 출석으로 읽지 않게 비운다.
        setAttendance(null);
        setAttendanceError(true);
      });
  }, [groupId]);

  const loadAll = useCallback(() => {
    if (!groupId) return;
    setDetailError(false);
    // 상세(이름·멤버·초대 코드)는 60초, 차단 목록은 5분 동안 다시 받지 않는다. 멤버 현황·이번 달 출석·피드는 포커스마다 새로 받는다 —
    // 재촉·응원 뒤 돌아오면 최신이어야 하는 값들이다. 상세를 고치는 곳(코드 재발급·그룹장 넘기기·탈퇴)이
    // 캐시를 갱신·무효화한다.
    Promise.all([
      queryClient.fetchQuery({
        queryKey: queryKeys.groupDetail(groupId),
        queryFn: () => groupService.getDetail(groupId).then((res) => res.data),
        staleTime: STALE.group,
      }),
      queryClient.fetchQuery({
        queryKey: queryKeys.groupStatuses(groupId),
        queryFn: () => groupService.getMemberStatuses(groupId).then((res) => res.data),
      }),
    ])
      .then(([d, s]) => {
        setDetail(d);
        setStatuses(s);
      })
      .catch((e) => {
        devWarn('[group] status=', e?.response?.status, 'data=', JSON.stringify(e?.response?.data));
        if (e?.response?.status === 403 || e?.response?.status === 404) {
          // 내보내졌거나 없어진 모임 — 다음에 들어올 때 옛 글이 잠깐이라도 보이지 않게 지운다.
          queryClient.removeQueries({ queryKey: [...queryKeys.groupAll, groupId] });
          void queryClient.invalidateQueries({ queryKey: queryKeys.myGroups });
          Alert.alert('모임', '이 모임에 접근할 수 없어요.', [{ text: '돌아가기', onPress: () => router.back() }]);
        } else {
          setDetailError(true);
        }
      })
      .finally(() => setLoading(false));
    // 못 받아도 화면은 그대로 쓴다 — 표시만 빠지고, 다시 차단해도 서버가 멱등으로 받는다.
    queryClient.fetchQuery({
      queryKey: queryKeys.blocked,
      queryFn: () => moderationService.listBlocked().then((res) => res.data),
      staleTime: STALE.profile,
    })
      .then((list) => setBlockedIds(new Set(list.map((b) => b.memberId))))
      .catch((e) => devWarn('[blocks] status=', e?.response?.status));
    loadAttendance(viewRef.current.year, viewRef.current.month);
    loadFeed(null, true);
  }, [groupId, loadAttendance, loadFeed, router]);

  useFocusEffect(useCallback(() => { loadAll(); }, [loadAll]));

  useReloadOnReconnect(detailError && !detail, loadAll);
  // 출석만 실패한 경우(상세는 받음) — 연결이 돌아오면 지금 보고 있는 달을 다시 받는다.
  useReloadOnReconnect(attendanceError, () => loadAttendance(viewYear, viewMonth));

  const activeMembers = detail?.members.filter((m) => m.status === 'ACTIVE') ?? [];
  const myRole = activeMembers.find((m) => m.memberId === me?.memberId)?.role;
  const isOwner = myRole === 'OWNER';

  const shareCode = () => {
    if (!detail) return;
    Share.share({ message: `Shadowpose 모임 «${detail.name}» 초대 코드: ${detail.inviteCode}` });
  };

  const regenerateCode = () => {
    Alert.alert('초대 코드 재발급', '이전 코드는 바로 쓸 수 없게 돼요. 재발급할까요?', [
      { text: '취소', style: 'cancel' },
      {
        text: '재발급',
        onPress: async () => {
          try {
            const res = await groupService.regenerateInviteCode(groupId);
            setDetail((d) => (d ? { ...d, inviteCode: res.data.inviteCode } : d));
            // 캐시의 옛 코드가 다음 진입에 보이지 않게 같이 고친다.
            queryClient.setQueryData<GroupDetail>(queryKeys.groupDetail(groupId), (d) =>
              d ? { ...d, inviteCode: res.data.inviteCode } : d,
            );
          } catch (caught) {
            const e = errorShape(caught);
            Alert.alert('초대 코드를 다시 만들지 못했어요', errorText(e, '초대 코드를 재발급하지 못했어요.'));
          }
        },
      },
    ]);
  };

  // 탈퇴 — 서버 규칙을 미리 알려준다. 혼자 남은 그룹장이 나가면 모임 자체가 지워져 초대 코드도 사라진다
  // (그 코드로 다시 들어오려 하면 «유효하지 않은 초대 코드»). 일반 멤버는 같은 코드로 다시 들어올 수 있다.
  const leave = () => {
    const others = activeMembers.filter((m) => m.memberId !== me?.memberId);
    if (isOwner && others.length > 0) {
      Alert.alert('그룹장은 바로 탈퇴할 수 없어요', '멤버 사진을 눌러 «그룹장 넘기기» 로 다른 멤버에게 넘긴 뒤 탈퇴해주세요.');
      return;
    }
    const message = isOwner
      ? '혼자 남은 그룹장이 탈퇴하면 모임이 삭제되고 초대 코드도 사라져요. 다시 들어올 수 없어요. 탈퇴할까요?'
      : '탈퇴해도 같은 초대 코드로 다시 들어올 수 있어요. 남긴 글과 응원은 남아요. 탈퇴할까요?';
    Alert.alert(isOwner ? '모임 삭제' : '모임 탈퇴', message, [
      { text: '취소', style: 'cancel' },
      {
        text: isOwner ? '삭제' : '탈퇴',
        style: 'destructive',
        onPress: async () => {
          try {
            await groupService.leave(groupId);
            // 나간 모임의 상세가 캐시에 남아 있으면 다시 들어왔을 때 «멤버» 로 보인다.
            queryClient.removeQueries({ queryKey: [...queryKeys.groupAll, groupId] });
            void queryClient.invalidateQueries({ queryKey: queryKeys.myGroups });
            router.back();
          } catch (caught) {
            const e = errorShape(caught);
            Alert.alert('모임에서 나가지 못했어요', errorText(e, '탈퇴하지 못했어요.'));
          }
        },
      },
    ]);
  };

  const handleReported = (t: ModerationTarget) => {
    if (t.type === 'FEED_POST') feedState.removePost(t.targetId);
    else if (t.type === 'CHEER') feedState.removeCheer(t.targetId);
  };
  const handleBlocked = (t: ModerationTarget) => {
    setBlockedIds((prev) => new Set(prev).add(t.memberId));
    setStatuses((prev) => prev.filter((s) => s.memberId !== t.memberId));
    feedState.removeMember(t.memberId);
  };
  // 풀면 가려졌던 글이 돌아와야 한다 — 앱에는 없으니 다시 받는다.
  const handleUnblocked = (t: ModerationTarget) => {
    setBlockedIds((prev) => { const next = new Set(prev); next.delete(t.memberId); return next; });
    loadAll();
  };

  // 그룹장 넘기기 — 그룹장만, 다른 멤버의 사진을 눌러 나오는 메뉴에서. 확인과 실패 안내는 시트가 한다.
  const transferTo = async (memberId: number) => {
    await groupService.transferOwnership(groupId, memberId);
    // 역할이 바뀌었다 — 캐시를 버려야 loadAll 이 새로 받는다(안 버리면 60초간 옛 그룹장이 보인다).
    queryClient.invalidateQueries({ queryKey: queryKeys.groupDetail(groupId) });
    loadAll();
  };

  if (loading || !detail) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <ChevronLeft size={24} color={COLORS.text} strokeWidth={2} />
          </TouchableOpacity>
        </View>
        {detailError && !detail && !loading ? (
          <LoadError message="모임을 불러오지 못했어요. 네트워크를 확인해주세요." onRetry={loadAll} />
        ) : (
          <Loading style={{ marginTop: SPACING.lg }} />
        )}
      </SafeAreaView>
    );
  }

  const header = (
    <>
      {/* 모임 카드 */}
      <GroupInfoCard
        detail={detail}
        memberCount={activeMembers.length}
        isOwner={isOwner}
        onShare={shareCode}
        onRegenerate={regenerateCode}
      />

      {/* 모임 멤버 */}
      <Text style={styles.sectionTitle}>모임 멤버</Text>
      <MemberRow members={activeMembers} meId={me?.memberId} blockedIds={blockedIds}
        onPressMember={(memberId, username) => setModerating({ type: 'MEMBER', targetId: memberId, memberId, username })}
        onInvite={shareCode} />

      {/* 출석 캘린더 */}
      <Text style={styles.sectionTitle}>출석 캘린더</Text>
      {attendanceError && (
        <LoadError
          message="출석 기록을 불러오지 못했어요. 네트워크를 확인해주세요."
          onRetry={() => loadAttendance(viewYear, viewMonth)}
        />
      )}
      <AttendanceCalendar
        attendance={attendance}
        viewYear={viewYear}
        viewMonth={viewMonth}
        fallbackMemberCount={activeMembers.length}
        onMonthChange={(year, month) => {
          viewRef.current = { year, month };
          setViewYear(year);
          setViewMonth(month);
          loadAttendance(year, month);
        }}
      />

      {/* 구성원 운동 현황 */}
      <Text style={styles.sectionTitle}>구성원 운동 현황</Text>
      <Text style={styles.sectionSub}>오늘 아직 운동 안 한 친구를 재촉해봐요</Text>
      <View style={styles.sectionBody}>
        {detailError && statuses.length === 0 ? (
          <LoadError message="구성원 운동 현황을 불러오지 못했어요." onRetry={loadAll} />
        ) : (
          <FriendStatusList
            statuses={statuses}
            meId={me?.memberId}
            emptyText="아직 멤버가 없어요. 초대 코드를 공유해보세요"
          />
        )}
      </View>

      {/* 모임 피드 */}
      <Text style={styles.sectionTitle}>모임 피드</Text>
    </>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <ChevronLeft size={24} color={COLORS.text} strokeWidth={2} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>{detail.name}</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="모임 나가기" onPress={leave} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <LogOut size={20} color={COLORS.textMuted} strokeWidth={2} />
        </TouchableOpacity>
      </View>

      {/* 화면 전체가 피드 목록 하나다. 글이 쌓여도 보이는 근처만 그린다(#1419). 위쪽 내용은 목록의 머리로 넣는다 —
          ScrollView 안에 FlatList 를 넣으면 전부 그려져 소용이 없다. */}
      <FlatList
        testID="group-scroll"
        data={feedState.feed}
        keyExtractor={(item) => String(item.seq)}
        extraData={feedState}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
        ListHeaderComponent={header}
        ListEmptyComponent={<FeedEmpty state={feedState} />}
        ListFooterComponent={<FeedFooter state={feedState} />}
        renderItem={({ item }) => (
          <View style={styles.feedRow}>
            <FeedRow
              item={item}
              meId={me?.memberId}
              open={feedState.expanded.has(item.seq)}
              busyKinds={REACTION_KINDS.filter((k) => feedState.reactionBusy.has(`${item.seq}:${k}`)).join()}
              onCheer={feedState.setCheerTarget}
              onRemoveCheer={feedState.removeMyCheer}
              onReact={feedState.toggleReaction}
              onToggleExpanded={feedState.toggleExpanded}
              onModerate={setModerating}
            />
          </View>
        )}
      />

      <CheerModal
        visible={!!feedState.cheerTarget}
        targetName={feedState.cheerTarget ? (parseFeedPayload(feedState.cheerTarget) as { data?: { username?: string } }).data?.username ?? '' : ''}
        sending={feedState.cheerSending}
        onClose={() => feedState.setCheerTarget(null)}
        onSend={feedState.sendCheer}
      />
      <ModerationSheet
        target={moderating}
        isBlocked={!!moderating && blockedIds.has(moderating.memberId)}
        onTransfer={moderating?.type === 'MEMBER' && isOwner
          ? () => transferTo(moderating.memberId)
          : undefined}
        onClose={() => setModerating(null)}
        onReported={handleReported}
        onBlocked={handleBlocked}
        onUnblocked={handleUnblocked}
      />
    </SafeAreaView>
  );
}
