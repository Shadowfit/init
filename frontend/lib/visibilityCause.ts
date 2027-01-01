/**
 * «무릎·발목이 잘 안 보인다(LOW_VISIBILITY)» 의 원인을 둘로 가른다 — #596.
 *
 * 같은 스킵이라도 사용자가 할 일이 다르다.
 *  - OUT_OF_FRAME: 하체 관절이 **화면 밖**으로 추정됐다 → 뒤로 물러나야 한다.
 *  - UNCLEAR: 관절이 화면 **안**에 있는데 신뢰도가 낮다 → 어둡거나 무언가 가리고 있다. 물러나도 안 고쳐진다.
 *
 * 밝기를 재지 않는다(카메라 노출값은 기기마다 달라 근거 있는 문턱을 못 정한다). 대신 MediaPipe 가 화면 밖 관절도
 * 좌표를 0~1 밖으로 추정해 준다는 점을 쓴다 — 새 숫자 없이 «화면 안/밖» 만 본다.
 */
export type VisibilityCause = 'OUT_OF_FRAME' | 'UNCLEAR';

/** 엉덩이·무릎·발목(좌우) — 서버의 스쿼트·런지 각도가 쓰는 하체 사슬. */
export const LOWER_BODY = [23, 24, 25, 26, 27, 28] as const;
/** 어깨·팔꿈치·손목·골반(좌우) — 서버의 푸시업 판정이 쓰는 관절. */
export const PUSH_UP_JOINTS = [11, 12, 13, 14, 15, 16, 23, 24] as const;

type Point = { x: number; y: number } | readonly [number, number, ...number[]] | null | undefined;

function xy(p: Point): [number, number] | null {
  if (!p) return null;
  if (Array.isArray(p)) return [p[0], p[1]];
  const o = p as { x: number; y: number };
  return [o.x, o.y];
}

/**
 * @param byIndex 랜드마크 번호 → 좌표. 배열(번호 = 위치)이나 {index,x,y} 목록 둘 다 받는다.
 * @param joints 그 종목의 판정에 쓰는 관절
 * @returns 그 관절을 하나도 못 받았으면 null(판단 근거 없음 — 화면은 기존 문구를 쓴다).
 */
export function lowVisibilityCause(
  landmarks: ReadonlyArray<Point> | ReadonlyArray<{ index: number; x: number; y: number }> | null | undefined,
  joints: readonly number[] = LOWER_BODY,
): VisibilityCause | null {
  if (!landmarks || landmarks.length === 0) return null;
  const first = landmarks[0] as { index?: number } | null;
  const lookup = (i: number): [number, number] | null => {
    if (first && typeof first === 'object' && !Array.isArray(first) && typeof first.index === 'number') {
      const hit = (landmarks as ReadonlyArray<{ index: number; x: number; y: number }>).find((p) => p.index === i);
      return hit ? [hit.x, hit.y] : null;
    }
    return xy((landmarks as ReadonlyArray<Point>)[i]);
  };
  let seen = 0;
  for (const i of joints) {
    const p = lookup(i);
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    seen++;
    if (p[0] < 0 || p[0] > 1 || p[1] < 0 || p[1] > 1) return 'OUT_OF_FRAME';
  }
  return seen > 0 ? 'UNCLEAR' : null;
}
