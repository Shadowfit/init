import { useCallback, useEffect, useRef, useState } from 'react';
import { isAllDone, isSetEnd, type SetPlan } from '@/utils/workoutSets';

type Args = {
  /** 세트 목표. null 이면 휴식도 없다. */
  plan: SetPlan | null;
  repCount: number;
  /** 운동 중인가(종료를 기다리는 동안은 false). */
  active: boolean;
  restSec: number;
  /** 시간이 다 돼 끝났을 때만 부른다. 건너뛰거나 운동을 시작해 끝났으면 부르지 않는다. */
  onRestEnd: () => void;
};

/** «+30초» 버튼이 늘리는 양. Claude 선택(사용자 미확정). */
export const REST_EXTEND_SEC = 30;

/**
 * 세트 사이 휴식 타이머. 세트를 채운 순간 시작하고, 쉬는 중에 한 회가 더 세지면 바로 끝난다 — 쉬는 동안에도 좌표는
 * 계속 보내므로 먼저 시작한 회차를 잃지 않는다.
 *
 * 남은 시간은 끝나는 시각으로 계산한다. 앱이 뒤로 가 타이머가 멈췄다 돌아와도 맞다.
 */
export function useSetRest({ plan, repCount, active, restSec, onRestEnd }: Args) {
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // 운동 중 처음 본 횟수는 기준일 뿐이다 — 12회에서 이어하기를 했다고 휴식을 시작하지 않는다.
  const seen = useRef<number | null>(null);
  const onRestEndRef = useRef(onRestEnd);
  onRestEndRef.current = onRestEnd;

  useEffect(() => {
    if (!active || plan == null) {
      seen.current = null;
      setEndsAt(null);
      return;
    }
    const before = seen.current;
    seen.current = repCount;
    if (before == null || repCount <= before) return;
    if (isSetEnd(plan, repCount) && !isAllDone(plan, repCount) && restSec > 0) {
      const t = Date.now();
      setNow(t);
      setEndsAt(t + restSec * 1000);
    } else {
      setEndsAt(null);
    }
  }, [active, plan, repCount, restSec]);

  useEffect(() => {
    if (endsAt == null) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t < endsAt) return;
      clearInterval(id);
      setEndsAt(null);
      onRestEndRef.current();
    }, 250);
    return () => clearInterval(id);
  }, [endsAt]);

  const skip = useCallback(() => setEndsAt(null), []);
  const extend = useCallback(() => setEndsAt((v) => (v == null ? v : v + REST_EXTEND_SEC * 1000)), []);

  return {
    /** 남은 휴식(초). 쉬는 중이 아니면 null. */
    restLeft: endsAt == null ? null : Math.max(0, Math.ceil((endsAt - now) / 1000)),
    skip,
    extend,
  };
}
