/**
 * 모임 상세 화면 — 화면을 나눈 뒤에도(2026-12-09) 섹션이 그대로 그려지고 피드 동작이 같은지.
 *
 * - 모임 카드·멤버·구성원 현황·피드(한 줄 소식, 공유 카드, 응원)가 보인다
 * - 리액션을 누르면 바로 숫자가 오르고, 서버가 실패하면 누르기 전으로 돌아간다
 * - 피드 조회가 실패하면 «아직 소식이 없어요» 가 아니라 다시 시도를 보이고, 누르면 다시 받는다
 * - 응원 펼치기: 응원이 3개 이상이면 2개만 보이다가 «더 보기» 로 펼친다
 * - 출석 캘린더에서 달을 넘기면 출석만 한 번 받는다 — 피드를 다시 받지 않아 «더 보기» 로 불러온 글이 남는다
 * - 본 적 있는 달은 바로 그린다. 지난 달은 60초 안에 다시 안 받고, 이번 달은 들어올 때마다 받는다
 *
 * 라우터·서버는 가짜로 대체한다. 파일 위치가 app/ 밖인 이유는 exerciseBack.test.tsx 참고.
 */
import React from 'react';
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react-native';

const mockGetFeed = jest.fn();
const mockAddReaction = jest.fn();
const mockAlert = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  // 실제 라우터처럼 렌더마다 같은 객체 — 화면의 loadAll 이 router 에 의존해서, 매번 새 객체면 포커스 효과가 끝없이 다시 돈다.
  const router = { back: jest.fn(), replace: jest.fn(), push: jest.fn() };
  return {
    useRouter: () => router,
    useLocalSearchParams: () => ({ id: '3' }),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
// 모임 화면은 커뮤니티를 켰을 때만 열린다(components/ui/CommunityRoute.tsx) — 켠 채로 그린다.
jest.mock('@/constants/features', () => ({ COMMUNITY_ENABLED: true }));
jest.mock('react-native-calendars', () => {
  const { Text, View } = require('react-native');
  return {
    Calendar: ({ onMonthChange, markedDates }: { onMonthChange: (d: { year: number; month: number }) => void; markedDates?: object }) => (
      <View>
        <Text onPress={() => onMonthChange({ year: 2025, month: 3 })}>달 넘기기</Text>
        <Text onPress={() => onMonthChange({ year: 2025, month: 4 })}>4월로</Text>
        <Text>{`표시:${Object.keys(markedDates ?? {}).join(',')}`}</Text>
      </View>
    ),
  };
});
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));
jest.mock('@/utils/network', () => ({ useReloadOnReconnect: jest.fn() }));
jest.mock('@/stores/authStore', () => ({
  useAuthStore: (sel: (s: { user: { memberId: number }; communityAgreed: boolean }) => unknown) => sel({ user: { memberId: 1 }, communityAgreed: true }),
}));
jest.mock('@/components/social/CheerModal', () => () => null);
jest.mock('@/components/social/FriendStatusList', () => {
  const { Text } = require('react-native');
  return ({ statuses }: { statuses: { nickname: string }[] }) => <Text>{`현황:${statuses.map((s) => s.nickname).join(',')}`}</Text>;
});
jest.mock('@/services/moderationService', () => ({
  moderationService: { listBlocked: jest.fn(() => Promise.resolve({ data: [] })) },
}));
jest.mock('@/services/groupService', () => ({
  groupService: {
    getDetail: jest.fn(() => Promise.resolve({
      data: {
        name: '아침 스쿼트', description: '매일 10분', inviteCode: 'ABC123',
        members: [
          { memberId: 1, username: '나나', role: 'OWNER', status: 'ACTIVE' },
          { memberId: 2, username: '두리', role: 'MEMBER', status: 'ACTIVE' },
        ],
      },
    })),
    getMemberStatuses: jest.fn(() => Promise.resolve({ data: [{ nickname: '두리' }] })),
    getAttendance: jest.fn(() => Promise.resolve({ data: { activeMemberCount: 2, days: [] } })),
    getFeed: (...a: unknown[]) => mockGetFeed(...a),
    addReaction: (...a: unknown[]) => mockAddReaction(...a),
    removeReaction: jest.fn(),
    cheerEvent: jest.fn(),
    uncheerEvent: jest.fn(),
  },
}));

import GroupDetailScreen from '@/app/group/[id]';
import { queryClient, queryKeys } from '@/lib/queryClient';
import { bumpSessionVersion } from '@/services/sessionVersion';
import { groupService } from '@/services/groupService';

const cheer = (memberId: number, username: string) => ({ memberId, username, message: `${username} 화이팅` });
const FEED = {
  items: [
    {
      seq: 11, type: 'SESSION_SHARED', occurredAt: '2026-12-09T08:00:00',
      payload: JSON.stringify({ memberId: 2, username: '두리', exerciseName: '스쿼트', totalReps: 12, workoutMinutes: 5, caption: '오늘도 완료' }),
      cheers: [cheer(1, '나나'), cheer(3, '세찬'), cheer(4, '네모')],
      reactionSummary: { reactions: { HEART: 2 }, myReactions: [] },
    },
    {
      seq: 10, type: 'MEMBER_JOINED', occurredAt: '2026-12-08T08:00:00',
      payload: JSON.stringify({ username: '두리' }),
      cheers: [], reactionSummary: { reactions: {}, myReactions: [] },
    },
  ],
  nextBeforeSeq: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  queryClient.clear();
  mockGetFeed.mockResolvedValue({ data: FEED });
});
afterEach(() => queryClient.clear());

it('모임 카드·멤버·현황·피드를 그린다', async () => {
  await render(<GroupDetailScreen />);

  await waitFor(() => expect(screen.getByText('ABC123')).toBeTruthy());
  expect(screen.getByText('멤버 2명')).toBeTruthy();
  expect(screen.getByText('그룹장')).toBeTruthy();
  expect(screen.getByText('나나 (나)')).toBeTruthy();
  expect(screen.getByText('현황:두리')).toBeTruthy();
  await waitFor(() => expect(screen.getByText('오늘도 완료')).toBeTruthy());
  expect(screen.getByText('스쿼트 · 12회 · 5분')).toBeTruthy();
  expect(screen.getByText('응원 바꾸기')).toBeTruthy(); // 내가 이미 응원한 글
  expect(screen.getByText(/님이 모임에 들어왔어요/)).toBeTruthy();
});

it('응원이 3개 이상이면 2개만 보이다가 펼친다', async () => {
  await render(<GroupDetailScreen />);

  await waitFor(() => expect(screen.getByText('응원 1개 더 보기')).toBeTruthy());
  expect(screen.queryByText('네모 화이팅')).toBeNull();
  fireEvent.press(screen.getByText('응원 1개 더 보기'));
  await waitFor(() => expect(screen.getByText('네모 화이팅')).toBeTruthy());
});

it('리액션은 바로 오르고, 실패하면 되돌린다', async () => {
  let reject: (e: unknown) => void = () => {};
  mockAddReaction.mockReturnValue(new Promise((_, r) => { reject = r; }));
  await render(<GroupDetailScreen />);

  await waitFor(() => expect(screen.getByLabelText('하트 2개')).toBeTruthy());
  fireEvent.press(screen.getByLabelText('하트 2개'));
  await waitFor(() => expect(screen.getByLabelText('하트 3개, 내가 누름')).toBeTruthy());
  reject({ response: { status: 500 } });
  await waitFor(() => expect(screen.getByLabelText('하트 2개')).toBeTruthy());
  expect(mockAlert).toHaveBeenCalledWith('리액션을 남기지 못했어요', expect.any(String));
});

it('피드를 못 불러오면 다시 시도를 보이고, 누르면 다시 받는다', async () => {
  mockGetFeed.mockRejectedValueOnce({ response: { status: 500 } });
  await render(<GroupDetailScreen />);

  await waitFor(() => expect(screen.getByText('모임 피드를 불러오지 못했어요.')).toBeTruthy());
  expect(screen.queryByText(/아직 소식이 없어요/)).toBeNull();
  fireEvent.press(screen.getByText('다시 시도'));
  await waitFor(() => expect(screen.getByText('오늘도 완료')).toBeTruthy());
  expect(mockGetFeed).toHaveBeenCalledTimes(2);
});

it('달을 넘기면 그 달 출석만 한 번 받고, 더 불러온 피드는 그대로 둔다', async () => {
  const older = { ...FEED.items[1], seq: 5, payload: JSON.stringify({ username: '다온' }) };
  mockGetFeed
    .mockResolvedValueOnce({ data: { ...FEED, nextBeforeSeq: 10 } })
    .mockResolvedValueOnce({ data: { items: [older], nextBeforeSeq: null } });
  await render(<GroupDetailScreen />);

  await waitFor(() => expect(screen.getByText('더 보기')).toBeTruthy());
  fireEvent.press(screen.getByText('더 보기'));
  await waitFor(() => expect(screen.getByText('다온')).toBeTruthy());
  const attendance = groupService.getAttendance as jest.Mock;
  const before = attendance.mock.calls.length;

  fireEvent.press(screen.getByText('달 넘기기'));
  await waitFor(() => expect(attendance).toHaveBeenLastCalledWith(3, 2025, 3));
  // 다시 도는 조회가 있다면 여기서 드러나게 한 박자 기다린다.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

  expect(attendance).toHaveBeenCalledTimes(before + 1);
  expect(groupService.getMemberStatuses).toHaveBeenCalledTimes(1);
  expect(mockGetFeed).toHaveBeenCalledTimes(2);
  expect(screen.getByText('다온')).toBeTruthy();
});

describe('다시 들어올 때 (#1564)', () => {
  const visit = async () => {
    const view = await render(<GroupDetailScreen />);
    await waitFor(() => expect(screen.getByText('오늘도 완료')).toBeTruthy());
    await view.unmount();
  };

  it('새로 받는 동안에도 전에 본 모임과 글을 바로 보이고, 받으면 바꾼다', async () => {
    await visit();
    let resolve: (v: unknown) => void = () => {};
    mockGetFeed.mockReturnValue(new Promise((r) => { resolve = r; }));

    await render(<GroupDetailScreen />);
    expect(screen.getByText('오늘도 완료')).toBeTruthy();
    expect(screen.getByText('현황:두리')).toBeTruthy();
    expect(mockGetFeed).toHaveBeenLastCalledWith(3, null, 20);

    await act(async () => resolve({ data: { items: [], nextBeforeSeq: null } }));
    expect(screen.queryByText('오늘도 완료')).toBeNull();
  });

  it('글이 보이는 채로 첫 페이지가 실패하면, 다시 시도는 첫 페이지를 받는다', async () => {
    mockGetFeed.mockResolvedValue({ data: { ...FEED, nextBeforeSeq: 10 } });
    await visit();
    mockGetFeed.mockRejectedValueOnce({ response: { status: 500 } });

    await render(<GroupDetailScreen />);
    await waitFor(() => expect(screen.getByText('다시 시도')).toBeTruthy());
    expect(screen.getByText('오늘도 완료')).toBeTruthy();
    mockGetFeed.mockClear();
    await act(async () => { fireEvent.press(screen.getByText('다시 시도')); });
    expect(mockGetFeed).toHaveBeenCalledWith(3, null, 20);
  });

  it('받는 사이 계정이 바뀌면 앞 사람의 글을 캐시에 남기지 않는다', async () => {
    let resolve: (v: unknown) => void = () => {};
    mockGetFeed.mockReturnValue(new Promise((r) => { resolve = r; }));
    await render(<GroupDetailScreen />);
    await act(async () => bumpSessionVersion());
    await act(async () => resolve({ data: FEED }));
    expect(queryClient.getQueryData(queryKeys.groupFeed(3))).toBeUndefined();
  });

  it('더는 볼 수 없는 모임이면 남은 글을 지운다', async () => {
    await visit();
    (groupService.getMemberStatuses as jest.Mock).mockRejectedValueOnce({ response: { status: 403 } });
    mockGetFeed.mockRejectedValueOnce({ response: { status: 403 } });
    await render(<GroupDetailScreen />);
    await waitFor(() => expect(mockAlert).toHaveBeenCalled());
    expect(queryClient.getQueryData(queryKeys.groupFeed(3))).toBeUndefined();
  });
});

describe('출석 달력 캐시', () => {
  const attendance = groupService.getAttendance as jest.Mock;
  const month = (date: string) => ({ data: { activeMemberCount: 2, days: [{ date, attendedCount: 1 }] } });
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;

  beforeEach(() => {
    attendance.mockImplementation((_id: number, year: number, m: number) =>
      Promise.resolve(month(year === 2025 ? `2025-0${m}-05` : today)));
  });
  afterEach(() => attendance.mockImplementation(() => Promise.resolve({ data: { activeMemberCount: 2, days: [] } })));

  const callsFor = (year: number, m: number) => attendance.mock.calls.filter((c) => c[1] === year && c[2] === m).length;

  it('지난 달로 돌아가면 다시 받지 않고 그린다', async () => {
    await render(<GroupDetailScreen />);
    await waitFor(() => expect(screen.getByText(`표시:${today}`)).toBeTruthy());

    await fireEvent.press(screen.getByText('달 넘기기'));
    await waitFor(() => expect(screen.getByText('표시:2025-03-05')).toBeTruthy());
    await fireEvent.press(screen.getByText('4월로'));
    await waitFor(() => expect(screen.getByText('표시:2025-04-05')).toBeTruthy());
    await fireEvent.press(screen.getByText('달 넘기기'));
    await waitFor(() => expect(screen.getByText('표시:2025-03-05')).toBeTruthy());

    expect(callsFor(2025, 3)).toBe(1);
  });

  it('이번 달은 전에 본 값을 바로 그리고, 다시 들어올 때마다 새로 받는다', async () => {
    const view = await render(<GroupDetailScreen />);
    await waitFor(() => expect(screen.getByText(`표시:${today}`)).toBeTruthy());
    await view.unmount();
    attendance.mockReturnValue(new Promise(() => {}));
    attendance.mockClear();

    await render(<GroupDetailScreen />);
    await waitFor(() => expect(screen.getByText(`표시:${today}`)).toBeTruthy());
    expect(attendance).toHaveBeenCalledTimes(1);
  });
});
