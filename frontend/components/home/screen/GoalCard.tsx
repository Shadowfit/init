import { View, Text, TouchableOpacity } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Target } from '@/components/ui/icons';
import { COLORS } from '@/constants/Colors';
import Card from '@/components/ui/Card';
import { Alert } from '@/utils/alert';
import { queryClient, queryKeys, STALE } from '@/lib/queryClient';
import { useFocusQuery } from '@/lib/useFocusQuery';
import { goalService } from '@/services/goalService';
import type { WorkoutGoal } from '@/types/goal';
import { styles } from './styles';
import { errorShape } from '@/utils/apiError';

/**
 * 나의 운동 약속 — 최근 7일 완료 세션 수 목표 (GET/POST/PATCH/DELETE /goals).
 * 홈 화면(app/(tabs)/index.tsx)에서 떼어 냈다(2026-12-09). 상태와 조회를 이 카드가 직접 든다.
 */
export default function GoalCard({ isAuthenticated }: { isAuthenticated: boolean }) {
  const router = useRouter();
  const { data, loading: goalLoading, failed: goalError, reload } = useFocusQuery({
    queryKey: queryKeys.goals,
    queryFn: () => goalService.getGoals().then((res) => res.data.find((item) => item.goalType === 'WEEKLY_SESSIONS') ?? null),
    enabled: isAuthenticated,
    staleTime: STALE.records,
  });
  const goal = data ?? null;
  // 저장·삭제 응답을 캐시에 바로 넣는다. 받는 중이던 옛 값이 뒤늦게 덮지 않도록 먼저 취소한다.
  const setGoal = async (next: WorkoutGoal | null) => {
    await queryClient.cancelQueries({ queryKey: queryKeys.goals });
    queryClient.setQueryData(queryKeys.goals, next);
  };
  const [goalSaving, setGoalSaving] = useState(false);
  const [goalEditing, setGoalEditing] = useState(false);

  const saveGoal = async (targetValue: number) => {
    if (!isAuthenticated) {
      router.push('/(auth)/login');
      return;
    }
    if (goalSaving) return;
    setGoalSaving(true);
    try {
      const response = goal
        ? await goalService.updateGoal(goal.id, targetValue)
        : await goalService.createWeeklySessionsGoal(targetValue);
      await setGoal(response.data);
      setGoalEditing(false);
      setDeletedTarget(null);
    } catch (caught) {
      const error = errorShape(caught);
      Alert.alert('목표를 저장하지 못했어요', error?.response?.data?.message ?? '연결을 확인하고 다시 시도해주세요.');
    } finally {
      setGoalSaving(false);
    }
  };

  // 목표 삭제 — 완료한 운동 기록은 그대로 남고 «목표 설정» 만 지워진다(서버 goalRepository.delete 뿐).
  // 같은 횟수로 다시 만들면 원래대로라, 묻지 않고 지운 뒤 «되돌리기» 를 보인다(#1494). 홈을 떠나면 되돌리기는 사라진다.
  const [goalDeleting, setGoalDeleting] = useState(false);
  const [deletedTarget, setDeletedTarget] = useState<number | null>(null);
  useFocusEffect(useCallback(() => () => setDeletedTarget(null), []));
  const deleteGoal = async () => {
    if (!goal || goalDeleting) return;
    const { id, targetValue } = goal;
    setGoalDeleting(true);
    try {
      await goalService.deleteGoal(id);
      await setGoal(null);
      setGoalEditing(false);
      setDeletedTarget(targetValue);
    } catch (caught) {
      const error = errorShape(caught);
      if (error?.response?.status === 404) {
        // 이미 지워졌다(다른 기기에서 등) — 화면도 «목표 없음» 으로 맞춘다.
        await setGoal(null);
        setGoalEditing(false);
      } else {
        Alert.alert('목표를 삭제하지 못했어요', error?.response?.data?.message ?? '연결을 확인하고 다시 시도해주세요.');
      }
    } finally {
      setGoalDeleting(false);
    }
  };

  return (
    <Card style={styles.goalCard}>
      <View style={styles.goalHeading}>
        <Target size={20} color={COLORS.decor} strokeWidth={2} />
        <Text style={styles.goalEyebrow}>나의 운동 약속</Text>
      </View>
      {goalLoading ? (
        <Text style={styles.goalDescription}>목표를 불러오는 중…</Text>
      ) : goal ? (
        <>
          <Text style={styles.goalTitle}>최근 7일 {goal.currentValue} / {goal.targetValue}회 완료</Text>
          <View style={styles.goalTrack}>
            <View style={[styles.goalFill, { width: `${Math.min(100, (goal.currentValue / goal.targetValue) * 100)}%` }]} />
          </View>
          <Text style={styles.goalDescription}>
            {goal.status === 'ACHIEVED' ? '이번 목표를 채웠어요. 다음 운동도 내 페이스로 이어가요.' : `${Math.max(0, goal.targetValue - goal.currentValue)}회 남았어요. 짧게 운동해도 한 번의 완료로 기록돼요.`}
          </Text>
        </>
      ) : (
        <>
          <Text style={styles.goalTitle}>{isAuthenticated ? '최근 7일 목표를 정해볼까요?' : '운동 약속을 만들어보세요'}</Text>
          <Text style={styles.goalDescription}>{goalError ? '목표를 불러오지 못했어요. 연결을 확인해주세요.' : '매일 운동할 필요는 없어요. 내 일정에 맞춰 시작하세요.'}</Text>
        </>
      )}
      {!goal && deletedTarget != null && (
        <View style={styles.goalActions}>
          <Text style={styles.goalDescription} accessibilityLiveRegion="polite">일주일 {deletedTarget}회 목표를 지웠어요.</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="목표 삭제 되돌리기"
            accessibilityState={{ disabled: goalSaving, busy: goalSaving }}
            disabled={goalSaving}
            onPress={() => { void saveGoal(deletedTarget); }}
            style={styles.goalEditButton}
          >
            <Text style={styles.goalEditText}>되돌리기</Text>
          </TouchableOpacity>
        </View>
      )}
      {goalError ? (
        <TouchableOpacity accessibilityRole="button" onPress={() => reload()} style={styles.goalEditButton}>
          <Text style={styles.goalEditText}>다시 불러오기</Text>
        </TouchableOpacity>
      ) : isAuthenticated && (goalEditing || !goal) ? (
        <View style={styles.goalOptions}>
          {[2, 3, 4].map((target) => (
            <TouchableOpacity
              accessibilityLabel={`일주일 ${target}회 목표`}
              accessibilityState={{ disabled: goalSaving || goalLoading, selected: goal?.targetValue === target }}
              key={target}
              accessibilityRole="button"
              disabled={goalSaving || goalLoading}
              onPress={() => saveGoal(target)}
              style={[styles.goalOption, goal?.targetValue === target && styles.goalOptionSelected]}
            >
              <Text style={styles.goalOptionText}>{target}회</Text>
            </TouchableOpacity>
          ))}
          {goal && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="목표 변경 취소" onPress={() => setGoalEditing(false)} style={styles.goalEditButton}>
              <Text style={styles.goalEditText}>취소</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : goal ? (
        <View style={styles.goalActions}>
          <TouchableOpacity accessibilityRole="button" onPress={() => setGoalEditing(true)} style={styles.goalEditButton}>
            <Text style={styles.goalEditText}>목표 변경</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityState={{ disabled: goalDeleting, busy: goalDeleting }}
            accessibilityRole="button"
            disabled={goalDeleting}
            onPress={() => { void deleteGoal(); }}
            style={styles.goalEditButton}
          >
            <Text style={styles.goalDeleteText}>{goalDeleting ? '삭제하는 중…' : '목표 삭제'}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity accessibilityRole="button" onPress={() => router.push('/(auth)/login')} style={styles.goalEditButton}>
          <Text style={styles.goalEditText}>로그인하고 시작하기</Text>
        </TouchableOpacity>
      )}
      <Text style={styles.goalFootnote}>완료한 운동만 세요. 쉬는 날에도 목표 설정은 유지돼요.</Text>
    </Card>
  );
}
