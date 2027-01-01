import { useCallback, useRef, useState } from 'react';
import { skipToken, useQuery } from '@tanstack/react-query';
import { queryClient, queryKeys } from '@/lib/queryClient';
import { currentSessionVersion } from '@/services/sessionVersion';
import { devWarn } from '@/utils/devLog';
import { Alert } from '@/utils/alert';
import { useReloadOnReconnect } from '@/utils/network';
import { groupService } from '@/services/groupService';
import { hasReacted, normalizeSummary, withToggled } from '@/utils/reactions';
import type { GroupFeedItem, ReactionKind } from '@/types/social';
import { errorText } from './groupText';
import { errorShape } from '@/utils/apiError';

const FEED_PAGE = 20;

type FeedCache = { items: GroupFeedItem[]; nextBeforeSeq: number | null };
const EMPTY: FeedCache = { items: [], nextBeforeSeq: null };

/**
 * 모임 피드 — 페이지 불러오기, 응원 한마디(보내기·지우기), 리액션 💗🔥, 응원 펼치기.
 * 모임 상세 화면(app/group/[id].tsx)에서 떼어 냈다(2026-12-09). 첫 페이지는 화면의 loadAll 이 부른다.
 *
 * 글은 조회 캐시에 둔다(#1564) — 나갔다 다시 들어오면 마지막으로 본 글이 바로 보이고, 들어올 때마다 첫 페이지를 새로 받는다.
 */
export function useGroupFeed(groupId: number) {
  const { data } = useQuery<FeedCache>({ queryKey: queryKeys.groupFeed(groupId), queryFn: skipToken }, queryClient);
  const { items: feed, nextBeforeSeq } = data ?? EMPTY;
  // 캐시가 비워졌으면(로그아웃·모임 탈퇴) 되살리지 않는다.
  const setFeed = useCallback((fn: (prev: GroupFeedItem[]) => GroupFeedItem[]) => {
    queryClient.setQueryData<FeedCache>(queryKeys.groupFeed(groupId), (prev) => prev && { ...prev, items: fn(prev.items) });
  }, [groupId]);
  const [feedLoading, setFeedLoading] = useState(false);
  // 피드 로딩 실패 — 없으면 «아직 소식이 없어요» 와 똑같이 보여 모임 기록이 사라진 것처럼 오해한다.
  // 어느 쪽을 못 받았는지 남긴다 — 캐시의 글이 보이는 채로 첫 페이지가 실패하면 «더 보기» 가 아니라 첫 페이지를 다시 받아야 한다.
  const [failedPage, setFailedPage] = useState<{ beforeSeq: number | null; replace: boolean } | null>(null);
  const feedError = failedPage !== null;

  const loadFeed = useCallback(async (beforeSeq: number | null, replace: boolean) => {
    setFeedLoading(true);
    setFailedPage(null);
    const session = currentSessionVersion();
    try {
      const res = await groupService.getFeed(groupId, beforeSeq, FEED_PAGE);
      // 받는 사이 계정이 바뀌었으면 버린다 — 앞 사람의 모임이 새 계정의 캐시에 남는다.
      if (session !== currentSessionVersion()) return;
      queryClient.setQueryData<FeedCache>(queryKeys.groupFeed(groupId), (prev) => ({
        items: replace ? res.data.items : [...(prev?.items ?? []), ...res.data.items],
        nextBeforeSeq: res.data.nextBeforeSeq,
      }));
    } catch (caught) {
      const e = errorShape(caught);
      devWarn('[feed] status=', e?.response?.status, 'data=', JSON.stringify(e?.response?.data));
      setFailedPage({ beforeSeq, replace });
    } finally {
      setFeedLoading(false);
    }
  }, [groupId]);

  // 못 불러온 쪽만 다시 부른다. 연결이 돌아왔을 때 저절로 다시 받는 것은 첫 페이지뿐이다.
  const retryFeed = useCallback(() => {
    if (failedPage) loadFeed(failedPage.beforeSeq, failedPage.replace);
  }, [failedPage, loadFeed]);
  useReloadOnReconnect(!!failedPage?.replace, retryFeed);

  // 응원 한마디 — 공유 글 하나에 회원당 한 줄. 응답(그 글의 응원 전부)으로 그 글만 갈아끼운다
  const [cheerTarget, setCheerTarget] = useState<GroupFeedItem | null>(null);
  const [cheerSending, setCheerSending] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const sendCheer = async (message: string) => {
    if (!cheerTarget) return;
    setCheerSending(true);
    try {
      const res = await groupService.cheerEvent(groupId, cheerTarget.seq, message);
      setFeed((prev) => prev.map((f) => (f.seq === cheerTarget.seq ? { ...f, cheers: res.data } : f)));
      setCheerTarget(null);
    } catch (caught) {
      const e = errorShape(caught);
      Alert.alert('응원을 보내지 못했어요', errorText(e, '응원을 보내지 못했어요.'));
    } finally {
      setCheerSending(false);
    }
  };

  // 리액션 💗🔥 — 누르는 즉시 화면에 반영하고(낙관적) 서버 응답(갱신된 요약)으로 덮어쓴다.
  // 실패하면 이 종류만 다시 뒤집어 누르기 전으로 돌린다 — 같은 글의 다른 종류 요청은 건드리지 않는다.
  // 같은 (글, 종류) 요청이 가는 중에는 다시 못 누르게 잠근다(연타로 PUT/DELETE 가 엇갈리는 것을 막는다).
  const [reactionBusy, setReactionBusy] = useState<Set<string>>(new Set());
  // 잠금은 ref 로 본다 — state 를 읽으면 누를 때마다 함수가 새로 만들어져 모든 글이 다시 그려진다(#1419).
  const busyRef = useRef(new Set<string>());

  const toggleReaction = useCallback(async (item: GroupFeedItem, kind: ReactionKind) => {
    const key = `${item.seq}:${kind}`;
    if (busyRef.current.has(key)) return;
    busyRef.current.add(key);
    const wasOn = hasReacted(normalizeSummary(item.reactionSummary), kind);
    const patch = (fn: (s: GroupFeedItem['reactionSummary']) => GroupFeedItem['reactionSummary']) =>
      setFeed((prev) => prev.map((f) => (f.seq === item.seq ? { ...f, reactionSummary: fn(f.reactionSummary) } : f)));

    setReactionBusy((prev) => new Set(prev).add(key));
    patch((s) => withToggled(s, kind));
    try {
      const res = wasOn
        ? await groupService.removeReaction(groupId, item.seq, kind)
        : await groupService.addReaction(groupId, item.seq, kind);
      patch(() => normalizeSummary(res.data));
    } catch (caught) {
      const e = errorShape(caught);
      patch((s) => withToggled(s, kind));
      Alert.alert('리액션을 남기지 못했어요', errorText(e, '리액션을 남기지 못했어요. 잠시 후 다시 시도해주세요.'));
    } finally {
      busyRef.current.delete(key);
      setReactionBusy((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }, [groupId, setFeed]);

  const removeMyCheer = useCallback((item: GroupFeedItem) => {
    Alert.alert('응원 지우기', '내 응원을 지울까요?', [
      { text: '취소', style: 'cancel' },
      {
        text: '지우기',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await groupService.uncheerEvent(groupId, item.seq);
            setFeed((prev) => prev.map((f) => (f.seq === item.seq ? { ...f, cheers: res.data } : f)));
          } catch (caught) {
            const e = errorShape(caught);
            Alert.alert('지우지 못했어요', errorText(e, '응원을 지우지 못했어요.'));
          }
        },
      },
    ]);
  }, [groupId, setFeed]);

  // 신고·차단 뒤 화면에서 바로 뺀다. 서버도 다음 조회부터 같은 것을 빼 준다(문서 40 R2·R3) — 첫 페이지로 다시 받으면
  // «더 보기» 로 펼친 글이 사라져서 여기서 거른다.
  const removePost = (id: number) => setFeed((prev) => prev.filter((f) => f.id !== id));
  const removeCheer = (id: number) =>
    setFeed((prev) => prev.map((f) => ({ ...f, cheers: f.cheers.filter((c) => c.id !== id) })));
  const removeMember = (memberId: number) =>
    setFeed((prev) => prev
      .filter((f) => f.senderId !== memberId)
      .map((f) => ({ ...f, cheers: f.cheers.filter((c) => c.memberId !== memberId) })));

  const toggleExpanded = useCallback((seq: number) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(seq)) next.delete(seq); else next.add(seq);
    return next;
  }), []);

  return {
    feed, nextBeforeSeq, feedLoading, feedError, loadFeed, retryFeed,
    cheerTarget, setCheerTarget, cheerSending, sendCheer, removeMyCheer,
    reactionBusy, toggleReaction,
    removePost, removeCheer, removeMember,
    expanded, toggleExpanded,
  };
}

export type GroupFeedState = ReturnType<typeof useGroupFeed>;
