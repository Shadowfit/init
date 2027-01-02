import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { devWarn } from '@/utils/devLog';
import { isCard, type RoutineCard } from '@/utils/routine';

export const ROUTINE_KEY = 'shadowfit.routine.v1';
export const ROUTINE_RUN_KEY = 'shadowfit.routineRun.v1';

export interface RoutineResult {
  name: string;
  sessionId: number;
  reps: number;
}

/** 진행 중인 루틴. 앱이 꺼져도 이어 가도록 통째로 저장한다. */
export interface RoutineRun {
  /** 시작한 계정. 다른 계정으로 로그인하면 보여 주지 않는다. */
  owner: string | null;
  /** 시작할 때의 카드 — 도중에 루틴을 고쳐도 하던 것은 그대로다. */
  cards: RoutineCard[];
  index: number;
  phase: 'exercise' | 'rest' | 'summary';
  /** 지금 카드로 연 세션. 이 번호가 끝나야 다음으로 간다. */
  sessionId: number | null;
  reps: number;
  /** 종목 사이 휴식이 끝나는 시각(ms). null 이면 버튼을 기다린다. */
  restEndsAt: number | null;
  results: RoutineResult[];
}

type State = {
  cards: RoutineCard[];
  run: RoutineRun | null;
  loaded: boolean;
  load: () => Promise<void>;
  setCards: (cards: RoutineCard[]) => void;
  start: (owner: string | null) => void;
  sessionStarted: (sessionId: number) => void;
  setReps: (reps: number) => void;
  /** 지금 카드의 세션이 끝났다. 다른 세션 번호면 아무것도 하지 않는다. */
  sessionFinished: (sessionId: number) => void;
  /** 남은 휴식을 늘린다. */
  extendRest: (sec: number) => void;
  /** 휴식을 끝낸다(자동 시작을 한 번만 하려고 시각을 지운다). */
  clearRestTimer: () => void;
  /** 휴식에서 다음 운동으로. */
  beginExercise: () => void;
  /** 루틴을 그만둔다 — 끝낸 운동이 있으면 요약을 보여 준다. */
  quit: () => void;
  clearRun: () => void;
};

function save(key: string, value: unknown) {
  const done = value == null ? AsyncStorage.removeItem(key) : AsyncStorage.setItem(key, JSON.stringify(value));
  done.catch((e: unknown) => devWarn('[routine] 저장 실패', (e as Error)?.message));
}

async function read(key: string): Promise<unknown> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw == null ? null : JSON.parse(raw);
  } catch (e) {
    devWarn('[routine] 읽기 실패', (e as Error)?.message);
    return null;
  }
}

const asCards = (v: unknown): RoutineCard[] => (Array.isArray(v) ? v.filter(isCard) : []);

function asRun(v: unknown): RoutineRun | null {
  const r = v as RoutineRun | null;
  if (r == null || !Array.isArray(r.cards) || !r.cards.every(isCard) || !Array.isArray(r.results)) return null;
  if (!['exercise', 'rest', 'summary'].includes(r.phase) || !r.cards[r.index]) return null;
  return r;
}

export const useRoutineStore = create<State>((set, get) => {
  const setRun = (run: RoutineRun | null) => {
    set({ run });
    save(ROUTINE_RUN_KEY, run);
  };
  const patch = (next: (run: RoutineRun) => Partial<RoutineRun>) => {
    const run = get().run;
    if (run) setRun({ ...run, ...next(run) });
  };

  return {
    cards: [],
    run: null,
    loaded: false,
    load: async () => {
      if (get().loaded) return;
      const [cards, run] = await Promise.all([read(ROUTINE_KEY), read(ROUTINE_RUN_KEY)]);
      // 읽는 사이에 다른 곳에서 먼저 채웠으면 덮어쓰지 않는다.
      if (get().loaded) return;
      set({ cards: asCards(cards), run: get().run ?? asRun(run), loaded: true });
    },
    setCards: (cards) => {
      set({ cards, loaded: true });
      save(ROUTINE_KEY, cards);
    },
    start: (owner) => {
      const cards = get().cards;
      if (cards.length === 0) return;
      setRun({ owner, cards, index: 0, phase: 'exercise', sessionId: null, reps: 0, restEndsAt: null, results: [] });
    },
    sessionStarted: (sessionId) => patch(() => ({ sessionId, reps: 0 })),
    setReps: (reps) => {
      if (get().run?.sessionId != null && get().run?.reps !== reps) patch(() => ({ reps }));
    },
    sessionFinished: (sessionId) => {
      const run = get().run;
      if (!run || run.sessionId !== sessionId) return;
      const card = run.cards[run.index];
      const results = [...run.results, { name: card.name, sessionId, reps: run.reps }];
      if (run.index + 1 >= run.cards.length) {
        setRun({ ...run, phase: 'summary', sessionId: null, restEndsAt: null, results });
        return;
      }
      setRun({
        ...run, index: run.index + 1, phase: 'rest', sessionId: null, reps: 0, results,
        restEndsAt: card.moveRestSec == null ? null : Date.now() + card.moveRestSec * 1000,
      });
    },
    extendRest: (sec) => patch((r) => ({ restEndsAt: r.restEndsAt == null ? null : r.restEndsAt + sec * 1000 })),
    clearRestTimer: () => patch(() => ({ restEndsAt: null })),
    beginExercise: () => patch(() => ({ phase: 'exercise', restEndsAt: null })),
    quit: () => {
      const run = get().run;
      if (!run) return;
      setRun(run.results.length === 0 ? null : { ...run, phase: 'summary', sessionId: null, restEndsAt: null });
    },
    clearRun: () => setRun(null),
  };
});
