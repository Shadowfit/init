// 홈 화면(app/(tabs)/index.tsx)의 작은 섹션들 — 헤더(알림 배지), 통계 카드, 모임 친구 현황, 촬영 가이드.
// 화면 파일이 700줄을 넘어 나눴다(2026-12-09). 알림 수·친구 현황은 각 섹션이 직접 불러온다.
import { View, Text, TouchableOpacity } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  CircleUser,
  Camera,
  Ruler,
  PersonStanding,
  Lightbulb,
  Ban,
  ChevronRight,
  Bell,
  type LucideIcon,
} from '@/components/ui/icons';
import { COLORS } from '@/constants/Colors';
import Card from '@/components/ui/Card';
import EmptyState from '@/components/ui/EmptyState';
import LoadError from '@/components/ui/LoadError';
import Loading from '@/components/ui/Loading';
import { queryKeys } from '@/lib/queryClient';
import { useFocusQuery } from '@/lib/useFocusQuery';
import FriendStatusList from '@/components/social/FriendStatusList';
import { friendService } from '@/services/friendService';
import { notificationService } from '@/services/notificationService';
import { styles } from './styles';
import { COMMUNITY_ENABLED } from '@/constants/features';

/** 앱 이름 + 알림 종(안 읽은 수 배지) + 마이페이지 */
export function HomeHeader() {
  const router = useRouter();
  // 종 아이콘 배지 — 안 읽은 알림 수. 홈에 있는 동안 30초마다, 알림함에서 돌아올 때 바로 다시 센다
  // (푸시·소켓이 아직 없어서 새 재촉·응원을 알아챌 길이 이것뿐이다).
  const [unread, setUnread] = useState(0);
  useFocusEffect(
    useCallback(() => {
      if (!COMMUNITY_ENABLED) return undefined; // 종을 안 그리면 셀 일도 없다
      const refresh = () =>
        notificationService
          .unreadCount()
          .then((res) => setUnread(res.data.count))
          .catch(() => {});
      refresh();
      const timer = setInterval(refresh, 30000);
      return () => clearInterval(timer);
    }, []),
  );

  return (
    <View style={styles.header}>
      <View>
        <Text style={styles.appTitle}>Shadowpose</Text>
        <Text style={styles.appSubtitle}>AI 자세 교정 트레이너</Text>
      </View>
      <View style={styles.headerIcons}>
        {/* 알림은 응원·재촉(커뮤니티)뿐이라 커뮤니티를 끄면 종도 뺀다 */}
        {COMMUNITY_ENABLED && (
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={unread > 0 ? `알림, 읽지 않은 알림 ${unread}개` : '알림'} onPress={() => router.push('/notifications')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Bell size={24} color={unread > 0 ? COLORS.text : COLORS.textSecondary} strokeWidth={1.75} />
          {unread > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
            </View>
          )}
        </TouchableOpacity>
        )}
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="마이페이지" onPress={() => router.push('/(tabs)/mypage')}>
          <CircleUser size={28} color={COLORS.textSecondary} strokeWidth={1.75} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

export function StatCard({ Icon, value, label, highlight }: {
  Icon: LucideIcon;
  value: string;
  label: string;
  highlight?: boolean;
}) {
  return (
    <Card style={[styles.statCard, highlight && styles.statCardHighlight]} accessible accessibilityLabel={`${label} ${value === '-' ? '기록 없음' : value}`}>
      <Icon
        size={20}
        color={highlight ? COLORS.emphasis : COLORS.textSecondary}
        strokeWidth={2}
      />
      <Text style={[styles.statValue, highlight && styles.statValueHighlight]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </Card>
  );
}

/** 내 모임 친구 운동 현황 — GET /friends (오늘 완료 → 진행 중 → 기록 없음 순) */
export function FriendsSection() {
  const router = useRouter();
  // 화면 포커스마다 재조회 (재촉·응원 뒤 돌아오면 최신 상태)
  const { data: friends, loading, failed, reload } = useFocusQuery({
    queryKey: queryKeys.friendStatuses,
    queryFn: () => friendService.getStatuses().then((res) => res.data),
  });

  return (
    <View style={styles.friendsSection}>
      <View style={styles.friendsHeader}>
        <View>
          <Text style={styles.friendsTitle}>최신 모임 운동 현황</Text>
          <Text style={styles.friendsSub}>내 친구의 운동을 응원해봐요</Text>
        </View>
        <TouchableOpacity accessibilityRole="button" onPress={() => router.push('/(tabs)/groups')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={styles.friendsMore}>모임 보기</Text>
        </TouchableOpacity>
      </View>
      {failed && (
        <LoadError
          message={friends ? '새로 불러오지 못해 전에 받은 현황을 보여드려요.' : '친구들의 운동 현황을 불러오지 못했어요.'}
          onRetry={reload}
        />
      )}
      {loading && <Loading />}
      {friends?.length === 0 && (
        <EmptyState
          title="아직 모임 친구가 없어요"
          message="모임에 참여하면 친구들의 운동 현황이 여기 보여요"
          action={{ label: '모임 만들기·참여하기', onPress: () => router.push('/(tabs)/groups') }}
        />
      )}
      {!!friends?.length && <FriendStatusList statuses={friends} limit={3} />}
      {friends && friends.length > 3 && (
        <TouchableOpacity accessibilityRole="button" style={styles.friendsAll} onPress={() => router.push('/(tabs)/groups')}>
          <Text style={styles.friendsAllText}>친구 {friends.length}명 전체 보기</Text>
          <ChevronRight size={14} color={COLORS.action} strokeWidth={2} />
        </TouchableOpacity>
      )}
    </View>
  );
}

function GuideItem({ Icon, text }: { Icon: LucideIcon; text: string }) {
  return (
    <View style={styles.guideItem}>
      <Icon size={16} color={COLORS.decor} strokeWidth={2} />
      <Text style={styles.guideText}>{text}</Text>
    </View>
  );
}

export function ShootingGuide() {
  return (
    <Card style={styles.guideBox}>
      <View style={styles.guideHeaderRow}>
        <Camera size={16} color={COLORS.text} strokeWidth={2} />
        <Text style={styles.guideHeader}>운동 촬영 가이드</Text>
      </View>
      <GuideItem Icon={Ruler} text="스쿼트는 정면 기준 45° · 런지는 측면에 카메라 고정" />
      <GuideItem Icon={PersonStanding} text="머리부터 발목까지 담고 시작·종료 자세를 2초 유지" />
      <GuideItem Icon={Lightbulb} text="밝은 조명에서 관절이 선명하게 보이도록 촬영" />
      <GuideItem Icon={Ban} text="거울 반사, 무릎을 가리는 기구, 여러 사람이 보이는 환경은 피해주세요" />
    </Card>
  );
}
