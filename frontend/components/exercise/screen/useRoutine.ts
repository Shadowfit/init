import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '@/stores/authStore';
import { useRoutineStore } from '@/stores/routineStore';

/** 마지막 세트를 채운 뒤 저절로 끝내기까지(초). Claude 선택, 사용자가 확인함(2027-01-02). */
export const AUTO_END_SEC = 10;

/** 운동 화면이 보는 루틴 — 이 계정이 시작한 것만. */
export function useRoutine() {
  const email = useAuthStore((s) => s.user?.email ?? null);
  const stored = useRoutineStore((s) => s.run);
  const load = useRoutineStore((s) => s.load);
  useEffect(() => { void load(); }, [load]);
  const run = stored && stored.owner === email ? stored : null;
  return { run, card: run && run.phase !== 'summary' ? run.cards[run.index] : null };
}

/**
 * 목표를 다 채우면 {@link AUTO_END_SEC} 초 뒤에 운동을 끝낸다. «더 하기» 를 누르면 그 세션에서는 다시 세지 않는다.
 * 남은 초를 돌려주고, 세고 있지 않으면 null.
 */
export function useAutoEnd(done: boolean, sessionId: number | null, onEnd: () => void) {
  const [extendedFor, setExtendedFor] = useState<number | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const counting = done && sessionId != null && extendedFor !== sessionId;

  useEffect(() => {
    if (!counting) {
      setLeft(null);
      return;
    }
    const endsAt = Date.now() + AUTO_END_SEC * 1000;
    setLeft(AUTO_END_SEC);
    const id = setInterval(() => setLeft(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))), 250);
    return () => clearInterval(id);
  }, [counting]);

  // 끝내기는 한 번만 — 0 이 된 렌더에서 부르고 곧바로 센 것을 지운다.
  useEffect(() => {
    if (!counting || left !== 0) return;
    setExtendedFor(sessionId);
    setLeft(null);
    onEnd();
  }, [counting, left, sessionId, onEnd]);

  return { left: counting ? left : null, keepGoing: () => setExtendedFor(sessionId) };
}

/** 종목 사이 휴식의 남은 초. 시각이 없으면 null. 끝나면 onDone 을 부른다(시각을 지우는 것은 부르는 쪽). */
export function useMoveRest(endsAt: number | null, active: boolean, onDone: () => void) {
  const [now, setNow] = useState(() => Date.now());
  // 화면이 매번 새 함수를 넘긴다 — 타이머를 다시 걸지 않게 ref 로 든다.
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => {
    if (endsAt == null || !active) return;
    const tick = () => {
      setNow(Date.now());
      if (Date.now() < endsAt) return;
      clearInterval(id);
      done.current();
    };
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [endsAt, active]);
  return endsAt == null ? null : Math.max(0, Math.ceil((endsAt - now) / 1000));
}
