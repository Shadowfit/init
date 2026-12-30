import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** 휴대폰의 «움직임 줄이기» 설정. 켜져 있으면 창과 화면 전환의 움직임을 뺀다(#1422). 앱을 쓰는 중에 바꿔도 따라간다. */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((on) => { if (alive) setReduce(on); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => { alive = false; sub.remove(); };
  }, []);
  return reduce;
}
