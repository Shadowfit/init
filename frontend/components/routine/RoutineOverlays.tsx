/** 루틴 중 카메라 화면 위에 겹치는 것들 — 진행 띠, 종목 사이 휴식, 자동 종료 안내, 끝 요약. */
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Button from '@/components/ui/Button';
import { ChevronRight } from '@/components/ui/icons';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/constants/Colors';
import type { RoutineResult, RoutineRun } from '@/stores/routineStore';
import { placementText, type RoutineCard } from '@/utils/routine';

const cardLine = (c: RoutineCard) => `${c.sets}세트 · ${c.reps}회`;
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/** 운동 시작 전 화면의 «지금 몇 번째 운동인가». 종목·세트 고르기를 대신한다. */
export function RoutineBanner({ run, onQuit }: { run: RoutineRun; onQuit: () => void }) {
  const card = run.cards[run.index];
  return (
    <View style={styles.banner} testID="routine-banner">
      <View style={styles.bannerText}>
        <Text style={styles.sub}>루틴 {run.index + 1}/{run.cards.length}</Text>
        <Text style={styles.name}>{card.name} · {cardLine(card)}</Text>
      </View>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="루틴 그만하기" onPress={onQuit} style={styles.quit}>
        <Text style={styles.sub}>그만하기</Text>
      </TouchableOpacity>
    </View>
  );
}

type RestProps = {
  run: RoutineRun;
  kind: 'squat' | 'lunge' | 'push_up';
  /** 남은 초. null 이면 버튼을 기다린다. */
  left: number | null;
  disabled: boolean;
  onExtend: () => void;
  onStart: () => void;
  onQuit: () => void;
};

export function MoveRestPanel({ run, kind, left, disabled, onExtend, onStart, onQuit }: RestProps) {
  const card = run.cards[run.index];
  const done = run.results[run.results.length - 1];
  return (
    <View style={styles.panel} testID="routine-rest">
      <View style={styles.row}>
        <Text style={styles.sub}>루틴 {run.index}/{run.cards.length} 완료</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="루틴 그만하기" onPress={onQuit} style={styles.quit}>
          <Text style={styles.sub}>그만하기</Text>
        </TouchableOpacity>
      </View>
      {done && <Text style={[styles.sub, styles.center]}>{done.name} {done.reps}회 끝</Text>}
      {left != null && <Text style={styles.big} maxFontSizeMultiplier={1.2}>{clock(left)}</Text>}
      <View style={styles.next}>
        <Text style={styles.sub}>다음</Text>
        <Text style={styles.title}>{card.name}</Text>
        <Text style={styles.sub}>{cardLine(card)}</Text>
        <Text style={styles.place}>{placementText(kind)}</Text>
      </View>
      <View style={styles.buttons}>
        {left != null && <Button title="+30초" variant="outline" onPress={onExtend} style={styles.flex} />}
        <Button title={left != null ? '지금 시작' : '다음 운동 시작'} onPress={onStart} disabled={disabled} style={styles.grow} testID="routine-next" />
      </View>
    </View>
  );
}

export function AutoEndCard({ left, last, onKeepGoing }: { left: number; last: boolean; onKeepGoing: () => void }) {
  return (
    <View style={styles.autoEnd} testID="routine-auto-end">
      <Text style={styles.title} accessibilityLiveRegion="polite">{left}초 뒤 {last ? '루틴 끝' : '다음 운동'}</Text>
      <Button title="더 하기" variant="outline" size="md" onPress={onKeepGoing} />
    </View>
  );
}

type SummaryProps = {
  run: RoutineRun;
  onOpenReport: (sessionId: number) => void;
  onClose: () => void;
};

export function RoutineSummary({ run, onOpenReport, onClose }: SummaryProps) {
  const total = run.results.reduce((sum, r) => sum + r.reps, 0);
  const all = run.results.length === run.cards.length;
  return (
    <View style={styles.summary} testID="routine-summary">
      <Text style={styles.title}>{all ? '루틴 완료' : '루틴을 여기까지 했어요'}</Text>
      <Text style={styles.total} maxFontSizeMultiplier={1.2}>{total}</Text>
      <Text style={[styles.sub, styles.center]}>총 횟수</Text>
      <ScrollView style={styles.list} contentContainerStyle={styles.listInner}>
        {run.results.map((r: RoutineResult) => (
          <TouchableOpacity
            key={r.sessionId}
            accessibilityRole="button"
            accessibilityLabel={`${r.name} ${r.reps}회 리포트 보기`}
            onPress={() => onOpenReport(r.sessionId)}
            style={[styles.next, styles.row]}
          >
            <View style={styles.flex}>
              <Text style={styles.name}>{r.name}</Text>
              <Text style={styles.sub}>{r.reps}회 · 리포트 보기</Text>
            </View>
            <ChevronRight size={20} color={COLORS.textSecondary} strokeWidth={2} />
          </TouchableOpacity>
        ))}
      </ScrollView>
      <Button title="확인" onPress={onClose} />
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', marginHorizontal: SPACING.lg, marginTop: SPACING.md, padding: SPACING.md, borderRadius: RADIUS.md, backgroundColor: COLORS.card },
  bannerText: { flex: 1 },
  quit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  panel: { position: 'absolute', left: SPACING.lg, right: SPACING.lg, bottom: SPACING.xxl, gap: SPACING.md, padding: SPACING.lg, borderRadius: RADIUS.lg, backgroundColor: COLORS.background },
  summary: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0,padding: SPACING.xxl, paddingTop: SPACING.xxxl * 2, gap: SPACING.sm, backgroundColor: COLORS.background },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sub: { color: COLORS.textSecondary, fontSize: FONT_SIZE.sm },
  center: { textAlign: 'center' },
  name: { color: COLORS.text, fontSize: FONT_SIZE.md, fontWeight: '700' },
  title: { color: COLORS.text, fontSize: FONT_SIZE.xl, fontWeight: '700' },
  big: { color: COLORS.text, fontSize: 64, fontWeight: '700', textAlign: 'center' },
  total: { color: COLORS.emphasis, fontSize: 64, fontWeight: '700', textAlign: 'center', marginTop: SPACING.xl },
  next: { padding: SPACING.md, borderRadius: RADIUS.md, backgroundColor: COLORS.card, gap: SPACING.xs },
  place: { color: COLORS.emphasis, fontSize: FONT_SIZE.lg, fontWeight: '700', marginTop: SPACING.xs },
  buttons: { flexDirection: 'row', gap: SPACING.md },
  flex: { flex: 1 },
  grow: { flex: 2 },
  list: { flex: 1, marginTop: SPACING.lg },
  listInner: { gap: SPACING.md },
  autoEnd: { position: 'absolute', top: '30%', left: SPACING.lg, right: SPACING.lg, gap: SPACING.md, alignItems: 'center', padding: SPACING.lg, borderRadius: RADIUS.lg, backgroundColor: COLORS.background },
});
