import { View, Text, TouchableOpacity } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Target } from '@/components/ui/icons';
import { COLORS } from '@/constants/Colors';
import { Alert } from '@/utils/alert';
import { goalService } from '@/services/goalService';
import type { WorkoutGoal } from '@/types/goal';
import { styles } from './styles';

/**
 * 나의 운동 약속 — 최근 7일 완료 세션 수 목표 (GET/POST/PATCH/DELETE /goals).
 * 홈 화면(app/(tabs)/index.tsx)에서 떼어 냈다(2026-12-09). 상태와 조회를 이 카드가 직접 든다.
 */
export default function GoalCard({ isAuthenticated }: { isAuthenticated: boolean }) {
  const router = useRouter();
  const [goal, setGoal] = useState<WorkoutGoal | null>(null);
  const [goalLoading, setGoalLoading] = useState(false);
  const [goalSaving, setGoalSaving] = useState(false);
  const [goalError, setGoalError] = useState(false);
  const [goalEditing, setGoalEditing] = useState(false);

  // 운동 약속 — 로그인 상태에서만 조회
  useFocusEffect(
    useCallback(() => {
      if (!isAuthenticated) {
        setGoal(null);
        setGoalError(false);
        setGoalLoading(false);
        return;
      }
      let active = true;
      setGoalLoading(true);
      goalService.getGoals()
        .then((res) => {
          if (!active) return;
          setGoal(res.data.find((item) => item.goalType === 'WEEKLY_SESSIONS') ?? null);
          setGoalError(false);
        })
        .catch(() => { if (active) setGoalError(true); })
        .finally(() => { if (active) setGoalLoading(false); });
      return () => { active = false; };
    }, [isAuthenticated]),
  );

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
      setGoal(response.data);
      setGoalError(false);
      setGoalEditing(false);
    } catch (error: any) {
      Alert.alert('목표를 저장하지 못했습니다', error?.response?.data?.message ?? '연결을 확인하고 다시 시도해주세요.');
    } finally {
      setGoalSaving(false);
    }
  };

  // 목표 삭제 — 완료한 운동 기록은 그대로 남고 «목표 설정» 만 지워진다(서버 goalRepository.delete 뿐).
  const [goalDeleting, setGoalDeleting] = useState(false);
  const deleteGoal = () => {
    if (!goal || goalDeleting) return;
    const goalId = goal.id;
    Alert.alert('목표를 삭제할까요?', '운동 기록은 그대로 남아요. 목표만 지워지고 언제든 다시 정할 수 있어요.', [
      { text: '취소', style: 'cancel' },
      {
        text: '삭제',
        style: 'destructive',
        onPress: async () => {
          setGoalDeleting(true);
          try {
            await goalService.deleteGoal(goalId);
            setGoal(null);
            setGoalEditing(false);
            setGoalError(false);
          } catch (error: any) {
            if (error?.response?.status === 404) {
              // 이미 지워졌다(다른 기기에서 등) — 화면도 «목표 없음» 으로 맞춘다.
              setGoal(null);
              setGoalEditing(false);
            } else {
              Alert.alert('목표를 삭제하지 못했습니다', error?.response?.data?.message ?? '연결을 확인하고 다시 시도해주세요.');
            }
          } finally {
            setGoalDeleting(false);
          }
        },
      },
    ]);
  };

  const retryGoal = async () => {
    setGoalLoading(true);
    try {
      const response = await goalService.getGoals();
      setGoal(response.data.find((item) => item.goalType === 'WEEKLY_SESSIONS') ?? null);
      setGoalError(false);
    } catch {
      setGoalError(true);
    } finally {
      setGoalLoading(false);
    }
  };

  return (
    <View style={styles.goalCard}>
      <View style={styles.goalHeading}>
        <Target size={20} color={COLORS.primary} strokeWidth={2} />
        <Text style={styles.goalEyebrow}>나의 운동 약속</Text>
      </View>
      {goalLoading ? (
        <Text style={styles.goalDescription}>목표를 불러오는 중...</Text>
      ) : goal ? (
        <>
          <Text style={styles.goalTitle}>최근 7일 {goal.currentValue} / {goal.targetValue}회 완료</Text>
          <View style={styles.goalTrack}>
            <View style={[styles.goalFill, { width: `${Math.min(100, (goal.currentValue / goal.targetValue) * 100)}%` }]} />
          </View>
          <Text style={styles.goalDescription}>
            {goal.status === 'ACHIEVED' ? '이번 목표를 채웠어요! 다음 운동도 내 페이스로 이어가요.' : '짧게 운동해도 한 번의 완료로 기록돼요.'}
          </Text>
        </>
      ) : (
        <>
          <Text style={styles.goalTitle}>{isAuthenticated ? '최근 7일 목표를 정해볼까요?' : '운동 약속을 만들어보세요'}</Text>
          <Text style={styles.goalDescription}>{goalError ? '목표를 불러오지 못했습니다. 연결을 확인해주세요.' : '매일 운동할 필요는 없어요. 내 일정에 맞춰 시작하세요.'}</Text>
        </>
      )}
      {goalError ? (
        <TouchableOpacity accessibilityRole="button" onPress={() => void retryGoal()} style={styles.goalEditButton}>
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
            onPress={deleteGoal}
            style={styles.goalEditButton}
          >
            <Text style={styles.goalDeleteText}>{goalDeleting ? '삭제하는 중...' : '목표 삭제'}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity accessibilityRole="button" onPress={() => router.push('/(auth)/login')} style={styles.goalEditButton}>
          <Text style={styles.goalEditText}>로그인하고 시작하기</Text>
        </TouchableOpacity>
      )}
      <Text style={styles.goalFootnote}>완료한 운동 세션만 셉니다. 쉬는 날에도 목표 설정은 유지돼요.</Text>
    </View>
  );
}
