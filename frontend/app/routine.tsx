import { useEffect } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Button from '@/components/ui/Button';
import { ChevronDown, ChevronLeft, ChevronUp, X } from '@/components/ui/icons';
import { PUSH_UP_CODE, loadExerciseCatalog } from '@/components/exercise/screen/exerciseType';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';
import { queryKeys } from '@/lib/queryClient';
import { useFocusQuery } from '@/lib/useFocusQuery';
import { useAuthStore } from '@/stores/authStore';
import { useRoutineStore } from '@/stores/routineStore';
import { ROUTINE_LIMITS, moveCard, newCard, type RoutineCard } from '@/utils/routine';

/** 루틴 짜기 — 운동 카드를 넣고 순서를 정한다. 루틴은 하나이고 폰에만 저장한다. */
export default function RoutineScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { cards, setCards, load, start } = useRoutineStore();
  const email = useAuthStore((s) => s.user?.email ?? null);
  useEffect(() => { void load(); }, [load]);
  const catalog = useFocusQuery({ queryKey: queryKeys.exerciseCatalog, queryFn: loadExerciseCatalog, staleTime: 60_000 });
  const pushUp = catalog.data?.find((x) => x.code === PUSH_UP_CODE && x.analysisSupported);
  const options = [{ id: 1, name: '스쿼트' }, { id: 2, name: '전방 런지' }, ...(pushUp ? [{ id: pushUp.id, name: '푸시업' }] : [])];

  const update = (index: number, change: Partial<RoutineCard>) =>
    setCards(cards.map((c, i) => (i === index ? { ...c, ...change } : c)));

  const begin = () => {
    start(email);
    router.back();
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + SPACING.sm, paddingBottom: insets.bottom + SPACING.md }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={() => router.back()} style={styles.icon}>
          <ChevronLeft size={22} color={COLORS.text} strokeWidth={2} />
        </TouchableOpacity>
        <Text style={styles.title}>루틴 짜기</Text>
      </View>

      <ScrollView contentContainerStyle={styles.list}>
        {cards.length === 0 && <Text style={styles.sub}>아래에서 운동을 넣으면 넣은 순서대로 해요.</Text>}
        {cards.map((card, i) => (
          <View key={i}>
            <View style={styles.card} testID={`routine-card-${i}`}>
              <View style={styles.row}>
                <Text style={styles.name}>{i + 1}  {card.name}</Text>
                <View style={styles.actions}>
                  <IconButton label={`${i + 1}번 위로`} disabled={i === 0} onPress={() => setCards(moveCard(cards, i, -1))}>
                    <ChevronUp size={18} color={COLORS.text} strokeWidth={2} />
                  </IconButton>
                  <IconButton label={`${i + 1}번 아래로`} disabled={i === cards.length - 1} onPress={() => setCards(moveCard(cards, i, 1))}>
                    <ChevronDown size={18} color={COLORS.text} strokeWidth={2} />
                  </IconButton>
                  <IconButton label={`${i + 1}번 빼기`} onPress={() => setCards(cards.filter((_, j) => j !== i))}>
                    <X size={18} color={COLORS.text} strokeWidth={2} />
                  </IconButton>
                </View>
              </View>
              <Stepper label={`${i + 1}번 세트`} title="세트" text={`${card.sets}`} value={card.sets} {...ROUTINE_LIMITS.sets} onChange={(sets) => update(i, { sets })} />
              <Stepper label={`${i + 1}번 횟수`} title="횟수" text={`${card.reps}`} value={card.reps} {...ROUTINE_LIMITS.reps} onChange={(reps) => update(i, { reps })} />
              <RestStepper label={`${i + 1}번 세트 휴식`} title="세트 휴식" empty="추천 시간" value={card.restSec} onChange={(restSec) => update(i, { restSec })} />
            </View>
            {i < cards.length - 1 && (
              <View style={styles.between}>
                <RestStepper label={`${i + 1}번 다음 운동까지`} title="다음 운동까지" empty="눌러서 시작" value={card.moveRestSec} onChange={(moveRestSec) => update(i, { moveRestSec })} />
              </View>
            )}
          </View>
        ))}
        <View style={styles.addRow}>
          {options.map((o) => (
            <Button key={o.id} title={`+ ${o.name}`} variant="outline" size="md" onPress={() => setCards([...cards, newCard(o.id, o.name)])} />
          ))}
        </View>
      </ScrollView>

      <Button title="루틴 시작" onPress={begin} disabled={cards.length === 0} style={styles.start} testID="routine-start" />
    </View>
  );
}

function IconButton({ label, disabled = false, onPress, children }: { label: string; disabled?: boolean; onPress: () => void; children: React.ReactNode }) {
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.icon, disabled && styles.off]}>
      {children}
    </TouchableOpacity>
  );
}

type StepperProps = {
  label: string;
  title: string;
  text: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
};

function Stepper({ label, title, text, value, min, max, step = 1, onChange }: StepperProps) {
  return (
    <View style={styles.row}>
      <Text style={styles.sub}>{title}</Text>
      <View style={styles.actions}>
        <IconButton label={`${label} 줄이기`} disabled={value <= min} onPress={() => onChange(Math.max(min, value - step))}>
          <Text style={styles.sign}>−</Text>
        </IconButton>
        <Text style={styles.value}>{text}</Text>
        <IconButton label={`${label} 늘리기`} disabled={value >= max} onPress={() => onChange(Math.min(max, value + step))}>
          <Text style={styles.sign}>+</Text>
        </IconButton>
      </View>
    </View>
  );
}

/** 휴식 시간. 값이 없는 상태(null)가 맨 아래 한 칸이다 — 0초에서 더 줄이면 «없음» 으로 돌아간다. */
function RestStepper({ label, title, empty, value, onChange }: { label: string; title: string; empty: string; value: number | null; onChange: (v: number | null) => void }) {
  const { max, step } = ROUTINE_LIMITS.rest;
  const at = value == null ? -step : value;
  return (
    <Stepper
      label={label} title={title} text={value == null ? empty : `${value}초`} value={at} min={-step} max={max} step={step}
      onChange={(v) => onChange(v < 0 ? null : v)}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.md },
  title: { color: COLORS.text, fontSize: FONT_SIZE.xl, fontWeight: '700' },
  list: { padding: SPACING.lg, gap: SPACING.md },
  card: { padding: SPACING.md, gap: SPACING.xs, borderRadius: RADIUS.md, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.cardBorder },
  between: { paddingHorizontal: SPACING.md, paddingTop: SPACING.md },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  actions: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surfaceLight },
  off: { opacity: 0.4 },
  sign: { color: COLORS.text, fontSize: FONT_SIZE.xl },
  value: { color: COLORS.text, fontSize: FONT_SIZE.md, fontWeight: '700', minWidth: 76, textAlign: 'center' },
  name: { flex: 1, color: COLORS.text, fontSize: FONT_SIZE.lg, fontWeight: '700' },
  sub: { color: COLORS.textSecondary, fontSize: FONT_SIZE.sm },
  addRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  start: { marginHorizontal: SPACING.lg },
});
