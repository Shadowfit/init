import { View, Text, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Calendar, type DateData } from 'react-native-calendars';
import { useCallback, useState } from 'react';
import { Flame, Target, Trophy, ChevronRight, Play } from '@/components/ui/icons';
import { COLORS } from '@/constants/Colors';
import { SYNC_LEVEL_LABEL } from '@/constants/sync';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import LoadError from '@/components/ui/LoadError';
import Loading from '@/components/ui/Loading';
import { useAuthStore } from '@/stores/authStore';
import NextSessionCard from '@/components/home/NextSessionCard';
import SyncScore from '@/components/ui/SyncScore';
import { styles } from '@/components/home/screen/styles';
import GoalCard from '@/components/home/screen/GoalCard';
import { FriendsSection, HomeHeader, ShootingGuide, StatCard } from '@/components/home/screen/sections';
import CalendarDayCell from '@/components/home/screen/CalendarDayCell';
import { buildMarkedDates, NO_SCORE_SYMBOL, SYNC_LEVEL_SYMBOL, localDateString, useCalendarMonth, useDailyActivity } from '@/components/home/screen/useHomeRecords';
import DailyLogCard from '@/components/home/DailyLogCard';
import DailyLogModal from '@/components/home/DailyLogModal';
import { reportService } from '@/services/reportService';
import { queryClient, queryKeys } from '@/lib/queryClient';
import { buildDailyLogRequest, canWriteLog, type DailyLogDraft } from '@/utils/dailyLog';
import type { DailyActivityResponse } from '@/types/report';
import { COMMUNITY_ENABLED } from '@/constants/features';

/**
 * 홈 — 이번 달 통계, 운동 약속, 다음 운동 추천, 모임 친구 현황, 달력과 그날의 운동 목록.
 *
 * 2026-12-09 에 700줄이 넘던 이 파일을 나눴다. 동작은 그대로다. 이 파일에는 달력·일별 목록 조립만 남는다.
 * - components/home/screen/useHomeRecords.ts — 달력 한 달치·일별 목록 불러오기(캐시·다시 시도·기록 삭제 뒤 다시 받기)
 * - components/home/screen/GoalCard.tsx      — 나의 운동 약속(조회·저장·삭제)
 * - components/home/screen/sections.tsx      — 헤더(알림 배지), 통계 카드, 모임 친구 현황, 촬영 가이드
 * - components/home/screen/styles.ts         — 스타일
 * - components/home/DailyLogCard·DailyLogModal — 그날의 운동 일지(메모·기분) 카드와 입력 모달
 */
export default function HomeScreen() {
  const router = useRouter();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const today = localDateString(new Date());
  const [selectedDate, setSelectedDate] = useState('');

  // 캘린더가 가리키는 연/월 (사용자가 ◀▶ 눌러 바꿈)
  const initialDate = new Date();
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth() + 1);

  const { data, calendarError, reloadCalendar } = useCalendarMonth(viewYear, viewMonth);
  const { daily, dailyLoading, dailyError, reloadDaily } = useDailyActivity(selectedDate, today);

  // 운동 일지(메모·기분) 입력 모달
  const [logOpen, setLogOpen] = useState(false);
  // 운동 일지 저장 — 성공하면 «그 날짜» 의 캐시만 새 값으로 바꾼다(화면은 캐시를 따라간다).
  // 기록 전체 무효화(invalidateRecords)는 쓰지 않는다: 캘린더·다른 날짜까지 다시 받아 깜빡이고, 일지는 세션 기록이 아니다.
  // 지난 날짜는 일별 응답을 30분 캐시하므로(useDailyActivity) 캐시를 안 고치면 방금 쓴 메모가 다음 진입에 옛 값으로 보인다.
  const logDate = selectedDate || today;
  const handleSaveLog = useCallback(
    async (draft: DailyLogDraft) => {
      const body = buildDailyLogRequest(logDate, draft);
      await reportService.saveDailyLog(body);
      const patch = { memo: body.memo, mood: body.mood };
      queryClient.setQueryData<DailyActivityResponse>(queryKeys.daily(logDate), (old) =>
        old ? { ...old, ...patch } : old,
      );
    },
    [logDate],
  );

  const baseMarked = data ? buildMarkedDates(data.records) : {};
  const markedDates = {
    ...baseMarked,
    ...(selectedDate
      ? {
          [selectedDate]: {
            ...baseMarked[selectedDate],
            selected: true,
            selectedColor: COLORS.selected,
            accessibilityLabel: `선택함, ${baseMarked[selectedDate]?.accessibilityLabel ?? '운동 기록 없음'}`,
          },
        }
      : {}),
  };

  // 날짜 클릭 시 selectedDate 만 갱신.
  // 실제 일별 조회는 useDailyActivity 가 날짜별 키로 한다.
  const handleDayPress = useCallback(
    (day: DateData) => setSelectedDate(day.dateString),
    [],
  );

  return (
    <SafeAreaView style={styles.container} testID="home-screen">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <HomeHeader />

        {/* 상단 통계 카드 - 백엔드 CalendarMainResponse 의 monthly* 사용. 받기 전(또는 못 받았을 때)은 0 이 아니라 '-' */}
        <View style={styles.statsRow}>
          <StatCard
            Icon={Flame}
            value={data ? `${data.monthlyExerciseDays ?? 0}일` : '-'}
            label="이번 달"
          />
          <StatCard
            Icon={Target}
            // 서버는 잰 점수가 없으면 0 을 준다 — 못했다는 뜻으로 읽히지 않게 '-' 로 보인다
            value={data?.totalAvgSyncRate ? `${data.totalAvgSyncRate}%` : '-'}
            label="평균 싱크로율"
            highlight
          />
          <StatCard
            Icon={Trophy}
            value={data ? `${data.consecutiveDays ?? 0}일` : '-'}
            label="연속 기록"
          />
        </View>

        {/* 운동 시작 버튼 — 홈에서 가장 먼저 할 일이라 통계 바로 아래 둔다(docs/31 기준 4) */}
        <Button
          title="운동 시작하기"
          icon={<Play size={18} color={COLORS.onAction} strokeWidth={2} />}
          onPress={() => router.push('/(tabs)/exercise')}
          style={styles.startBtn}
        />

        {/* 나의 운동 약속 — 최근 7일 완료 세션 수 목표 */}
        <GoalCard isAuthenticated={isAuthenticated} />

        {/* 다음 스쿼트 추천 — GET /recommendations/next-session (로그인 상태에서만) */}
        <NextSessionCard enabled={isAuthenticated} />

        {/* 내 모임 친구 운동 현황 — 커뮤니티를 끄면 안 그린다(constants/features.ts) */}
        {COMMUNITY_ENABLED && <FriendsSection />}

        {/* 캘린더 */}
        <View style={styles.calendarContainer}>
          {calendarError && (
            <LoadError
              message="달력 기록을 불러오지 못했어요. 네트워크를 확인해주세요."
              onRetry={reloadCalendar}
            />
          )}
          <Calendar
            monthFormat="yyyy년 M월"
            markedDates={markedDates}
            dayComponent={CalendarDayCell}
            onDayPress={handleDayPress}
            onMonthChange={(d: DateData) => {
              setViewYear(d.year);
              setViewMonth(d.month);
              setSelectedDate('');
            }}
            theme={{
              calendarBackground: COLORS.card,
              textSectionTitleColor: COLORS.textSecondary,
              dayTextColor: COLORS.text,
              todayTextColor: COLORS.emphasis,
              selectedDayTextColor: COLORS.onSelected,
              monthTextColor: COLORS.text,
              textDisabledColor: COLORS.textMuted,
              arrowColor: COLORS.action,
              textMonthFontWeight: '700',
              textDayFontSize: 14,
              textMonthFontSize: 16,
            }}
            style={styles.calendar}
          />
          <Text style={styles.calendarLegend}>
            {`${SYNC_LEVEL_SYMBOL.good} ${SYNC_LEVEL_LABEL.good}   ${SYNC_LEVEL_SYMBOL.warn} ${SYNC_LEVEL_LABEL.warn}   ${SYNC_LEVEL_SYMBOL.risk} ${SYNC_LEVEL_LABEL.risk}   ${NO_SCORE_SYMBOL} 점수 없음`}
          </Text>
        </View>

        {/* 선택 날짜 정보 + 일별 운동 목록 */}
        <View style={styles.dateInfo}>
          <Text style={styles.dateInfoText}>
            {selectedDate
              ? `${new Date(selectedDate).getMonth() + 1}월 ${new Date(selectedDate).getDate()}일 ${['일', '월', '화', '수', '목', '금', '토'][new Date(selectedDate).getDay()]}요일`
              : `${new Date().getMonth() + 1}월 ${new Date().getDate()}일 ${['일', '월', '화', '수', '목', '금', '토'][new Date().getDay()]}요일`}
          </Text>
          {dailyLoading ? (
            <Loading style={styles.dailyLoading} />
          ) : dailyError && !daily ? (
            <LoadError message="운동 기록을 불러오지 못했어요." onRetry={reloadDaily} />
          ) : (daily?.totalWorkouts ?? 0) === 0 ? (
            // 다음 행동(운동 시작하기)은 이 화면 아래 버튼이다
            <Text style={styles.noRecordText}>
              운동 기록이 없어요{logDate === today ? '. 운동을 마치면 여기에 보여요' : ''}
            </Text>
          ) : (
            <Text style={styles.dailyCountText}>
              총 {daily?.totalWorkouts ?? 0}개의 운동
            </Text>
          )}
        </View>

        {dailyError && daily && (
          <LoadError message="새로 불러오지 못해 전에 받은 기록을 보여드려요." onRetry={reloadDaily} />
        )}
        {(daily?.sessions ?? []).map((s) => (
          <Card
            key={s.sessionId}
            style={styles.dailyCard}
            activeOpacity={0.7}
            onPress={() => router.push(`/report/${s.sessionId}`)}
          >
            <View style={styles.dailyCardLeft}>
              <Text style={styles.dailyCardName}>{s.exerciseName}</Text>
              <Text style={styles.dailyCardSets}>{s.setSummary}</Text>
            </View>
            <View style={styles.dailyCardRight}>
              {/* 횟수만 재는 종목(scoreAvailable=false)은 싱크로율 대신 «횟수 기록» */}
              {s.measured === false ? (
                // 아무것도 측정되지 않은 세션 — «횟수 기록» 이라고 하면 0회를 기록한 것처럼 읽힌다
                <Text style={styles.dailyCardCountOnly}>측정 안 됨</Text>
              ) : s.scoreAvailable === false ? (
                <Text style={styles.dailyCardCountOnly}>횟수 기록</Text>
              ) : (
                // 목록은 여러 종목이 섞여 종목별 기준을 모른다 — 기본 판정 기준(80 / 60)을 쓴다(constants/sync.ts)
                <SyncScore rate={s.syncRate} style={styles.dailyCardSync} />
              )}
              <ChevronRight size={14} color={COLORS.textMuted} strokeWidth={2} />
            </View>
          </Card>
        ))}

        {/* 운동 일지(메모·기분) — 오늘까지만. 불러오는 중·실패 때는 숨긴다: 값을 모르는 채 «작성» 을 열면 저장이 서버 값을 덮어쓴다. */}
        {!dailyLoading && !dailyError && daily && canWriteLog(logDate, today) && (
          <DailyLogCard memo={daily.memo} mood={daily.mood} onEdit={() => setLogOpen(true)} />
        )}
        <DailyLogModal
          visible={logOpen}
          dateLabel={`${new Date(logDate).getMonth() + 1}월 ${new Date(logDate).getDate()}일`}
          initialMemo={daily?.memo}
          initialMood={daily?.mood}
          onClose={() => setLogOpen(false)}
          onSave={handleSaveLog}
        />

        {/* 촬영 가이드 */}
        <ShootingGuide />
      </ScrollView>
    </SafeAreaView>
  );
}
