import { View, Text, TouchableOpacity, ActivityIndicator, Image } from 'react-native';
import { ChevronUp, Dumbbell, Ellipsis, UserPlus } from '@/components/ui/icons';
import { COLORS, SPACING } from '@/constants/Colors';
import ReactionBar from '@/components/social/ReactionBar';
import LoadError from '@/components/ui/LoadError';
import { REACTION_KINDS } from '@/utils/reactions';
import { API_BASE_URL } from '@/services/api';
import { parseFeedPayload } from '@/types/social';
import { formatFeedTime } from './groupText';
import type { GroupFeedState } from './useGroupFeed';
import type { ModerationTarget } from '@/components/social/ModerationSheet';
import { styles } from './styles';

/**
 * 모임 피드 목록 — 한 줄 소식(운동 완료·새 멤버)과 직접 공유한 운동 카드(사진·한마디·리액션·응원), 더 보기.
 * 모임 상세 화면(app/group/[id].tsx)에서 떼어 냈다(2026-12-09). 상태는 useGroupFeed 가 든다.
 */
export default function GroupFeedSection({ state, meId, onModerate }: {
  state: GroupFeedState; meId: number | undefined;
  /** 남의 글·응원에서 신고·차단 메뉴를 연다 */
  onModerate: (target: ModerationTarget) => void;
}) {
  const {
    feed, nextBeforeSeq, feedLoading, feedError, loadFeed, retryFeed,
    setCheerTarget, removeMyCheer, reactionBusy, toggleReaction, expanded, toggleExpanded,
  } = state;

  return (
    <View style={styles.sectionBody}>
      {feed.length === 0 && !feedLoading && feedError ? (
        <LoadError message="모임 피드를 불러오지 못했어요." onRetry={retryFeed} />
      ) : feed.length === 0 && !feedLoading ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>아직 소식이 없어요. 운동을 마치고 보고서에서 «모임 피드에 공유하기» 를 눌러보세요</Text>
        </View>
      ) : (
        feed.map((item) => {
          const p = parseFeedPayload(item);
          if (p.type === 'UNKNOWN') return null;

          // 운동 완료 자동 기록 · 새 멤버 — 한 줄 소식으로 작게
          if (p.type !== 'SESSION_SHARED') {
            return (
              <View key={item.seq} style={styles.activityRow}>
                {p.type === 'SESSION_COMPLETED' ? (
                  <Dumbbell size={14} color={COLORS.primary} strokeWidth={2} />
                ) : (
                  <UserPlus size={14} color={COLORS.textSecondary} strokeWidth={2} />
                )}
                <Text style={styles.activityText} numberOfLines={1}>
                  <Text style={styles.activityName}>{p.data.username}</Text>
                  {p.type === 'SESSION_COMPLETED' ? `님이 ${p.data.exerciseName} 운동을 마쳤어요` : '님이 모임에 들어왔어요 👋'}
                </Text>
                <Text style={styles.activityTime}>{formatFeedTime(item.occurredAt).slice(5)}</Text>
              </View>
            );
          }

          // 직접 공유한 운동 — 사진 · 한마디 · 응원
          const d = p.data;
          const isMine = d.memberId === meId;
          const myCheer = item.cheers.find((c) => c.memberId === meId);
          const open = expanded.has(item.seq);
          const cheers = open ? item.cheers : item.cheers.slice(0, 2);
          return (
            <View key={item.seq} style={styles.feedCard}>
              <View style={styles.feedTop}>
                <View style={styles.feedAvatar}>
                  <Text style={styles.feedAvatarText}>{d.username.slice(0, 1)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.feedName}>{d.username}{isMine ? ' (나)' : ''}</Text>
                  <Text style={styles.feedTime}>{formatFeedTime(item.occurredAt)}</Text>
                </View>
                {!isMine && (
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${d.username}님 ${myCheer ? '응원 바꾸기' : '응원보내기'}`} style={styles.cheerBtn} onPress={() => setCheerTarget(item)} activeOpacity={0.8}>
                    <Text style={styles.cheerBtnText}>{myCheer ? '응원 바꾸기' : '응원보내기'}</Text>
                  </TouchableOpacity>
                )}
                {!isMine && (
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`${d.username}님 글 신고·차단`}
                    onPress={() => onModerate({ type: 'FEED_POST', targetId: item.id, memberId: d.memberId, username: d.username })}
                    hitSlop={{ top: 12, bottom: 12, left: 4, right: 12 }}
                  >
                    <Ellipsis size={20} color={COLORS.textMuted} strokeWidth={2} />
                  </TouchableOpacity>
                )}
              </View>
              {!!d.photoUrl && (
                <Image source={{ uri: `${API_BASE_URL}${d.photoUrl}` }} style={styles.feedPhoto} resizeMode="cover" />
              )}
              <Text style={styles.feedText}>{d.caption || `오늘 ${d.exerciseName} ${d.totalReps}회 완료! 💪`}</Text>
              <Text style={styles.feedStats}>{d.exerciseName} · {d.totalReps}회 · {d.workoutMinutes}분</Text>
              <ReactionBar
                summary={item.reactionSummary}
                onToggle={(kind) => toggleReaction(item, kind)}
                pending={new Set(REACTION_KINDS.filter((k) => reactionBusy.has(`${item.seq}:${k}`)))}
              />
              {item.cheers.length > 0 && (
                <View style={styles.cheerChips}>
                  {cheers.map((c) => {
                    const mine = c.memberId === meId;
                    return (
                      <TouchableOpacity
                        // 내 응원만 길게 눌러 지운다. 길게 누르기는 스크린리더에서 찾기 어려워 «동작» 으로도 준다.
                        accessibilityRole="button"
                        accessibilityHint={mine ? '길게 누르면 응원을 지워요' : '누르면 신고하거나 차단할 수 있어요'}
                        accessibilityActions={mine ? [{ name: 'delete', label: '응원 지우기' }] : undefined}
                        onAccessibilityAction={mine ? (e) => { if (e.nativeEvent.actionName === 'delete') removeMyCheer(item); } : undefined}
                        key={c.memberId}
                        style={[styles.cheerChip, mine && styles.cheerChipMine]}
                        onLongPress={mine ? () => removeMyCheer(item) : undefined}
                        onPress={mine ? undefined : () => onModerate({ type: 'CHEER', targetId: c.id, memberId: c.memberId, username: c.username })}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.cheerChipName}>{c.username}</Text>
                        <Text style={styles.cheerChipMsg}>{c.message}</Text>
                        {!mine && <Ellipsis size={14} color={COLORS.textMuted} strokeWidth={2} />}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
              {item.cheers.length > 2 && (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={open ? '응원 접기' : `응원 ${item.cheers.length - 2}개 더 보기`}
                  accessibilityState={{ expanded: open }}
                  style={styles.expand}
                  onPress={() => toggleExpanded(item.seq)}
                >
                  {open ? (
                    <ChevronUp size={18} color={COLORS.textMuted} strokeWidth={2} />
                  ) : (
                    <Text style={styles.expandText}>응원 {item.cheers.length - 2}개 더 보기</Text>
                  )}
                </TouchableOpacity>
              )}
            </View>
          );
        })
      )}
      {feedLoading && <ActivityIndicator color={COLORS.primary} style={{ marginVertical: SPACING.md }} />}
      {feedError && !feedLoading && feed.length > 0 && (
        <LoadError message="피드를 더 불러오지 못했어요." onRetry={retryFeed} />
      )}
      {nextBeforeSeq != null && !feedLoading && (
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="피드 더 보기" style={styles.moreBtn} onPress={() => loadFeed(nextBeforeSeq, false)}>
          <Text style={styles.moreText}>더 보기</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}
