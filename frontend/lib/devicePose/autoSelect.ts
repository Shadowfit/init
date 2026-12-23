/**
 * 기기별 입력 방식 자동 선택 (온디바이스 설계 3단계, 상세 설계 §5).
 *
 * 폰이 관절 찾기를 충분히 빨리 돌리는지 **세션 시작 전 미리보기**로 재서 full → lite → 미지원 순으로 내린다.
 * 사진 방식(서버가 사진에서 관절을 찾던 대체 경로)은 2026-12-20 걷어냈다 — lite 로도 모자란 기기는 «이 기기는 지원하지 않아요» 안내다.
 * 운동 도중에는 바꾸지 않는다(서버가 세션의 입력 방식을 첫 프레임으로 고정한다) — 세션 동안 잰 속도가 모자라면
 * 그 세션은 그대로 끝내고 **다음 세션부터** 한 단계 내린다.
 *
 * 기준값(2026-12-10):
 * - 0단계 표본 속도 측정(docs/verification/2026-12-10-fps-sweep)에서 스톡 영상은 2fps 부터 맞을 영상이 다 맞고
 *   15fps 까지 더 나아지지 않았다.
 * - 폰 방식의 바닥은 처음에 2fps 에 여유를 둔 5fps 였다(그 아래는 사진 방식으로 내렸다). 사진 방식을 걷어내면서
 *   바닥을 **2fps** 로 내렸다(2026-12-20 사용자 결정) — 2~5fps 구간 실기기 정확도는 아직 안 쟀다(실기기는 간격이
 *   들쭉날쭉하고, 빠른 템포 영상도 못 쟀다).
 * - full 은 **10fps** 를 못 내면 lite 로 내린다 — lite 가 더 가벼워 표본을 더 얻는다. full·lite 정확도 차이는 아직 안 쟀다.
 * 둘 다 실기기 측정(4단계) 뒤 다시 본다.
 */
export type PoseInputChoice = 'full' | 'lite' | 'unsupported';

export const FULL_MIN_FPS = 10;
export const LITE_MIN_FPS = 2;

/** 미리보기 측정: 첫 몇 장(모델·GPU 준비)은 버리고, 이만큼의 구간을 잰 뒤 판단한다. */
export const PROBE_WARMUP_FRAMES = 5;
export const PROBE_WINDOW_MS = 2500;
/** 세션 측정: 간격이 이보다 길면 멈춤(화면 전환·백그라운드)으로 보고 빼고, 간격이 이만큼 모여야 판단한다. */
export const PAUSE_GAP_MS = 1000;
export const SESSION_MIN_INTERVALS = 30;

/** 저장해 둔 결과를 다시 재는 주기 — 앱 판이 바뀌면 바로 다시 잰다. */
export const CHOICE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * 프레임 시각(tMs, 단조 시계)으로 초당 장수를 잰다. 멈춘 구간(PAUSE_GAP_MS 초과 간격)은 뺀다.
 */
export class FpsMeter {
  private last: number | null = null;
  private seen = 0;
  private sumMs = 0;
  private count = 0;

  constructor(private readonly warmupFrames = 0) {}

  push(tMs: number) {
    this.seen += 1;
    if (this.seen <= this.warmupFrames) return;
    const prev = this.last;
    this.last = tMs;
    if (prev == null) return;
    const gap = tMs - prev;
    if (gap <= 0 || gap > PAUSE_GAP_MS) return;
    this.sumMs += gap;
    this.count += 1;
  }

  get intervals() { return this.count; }
  get spanMs() { return this.sumMs; }
  /** 잰 간격이 없으면 null. */
  get fps(): number | null { return this.count === 0 ? null : (this.count * 1000) / this.sumMs; }

  reset() { this.last = null; this.seen = 0; this.sumMs = 0; this.count = 0; }
}

export type ChoiceState = {
  choice: PoseInputChoice;
  /** false 면 아직 재는 중(이 방식으로 돌려 보는 중) — 판단이 나면 저장한다. */
  settled: boolean;
  /** 마지막으로 판단에 쓴 초당 장수(기록·로그용). */
  fps: number | null;
};

export const INITIAL_CHOICE: ChoiceState = { choice: 'full', settled: false, fps: null };

/**
 * 잰 속도로 다음 상태를 정한다. 기준을 넘으면 그 방식으로 굳히고, 못 넘으면 한 단계 내린다
 * (full → lite 는 다시 재 보고, lite → 미지원은 바로 굳힌다). 미지원은 더 내릴 곳이 없다.
 */
export function judge(state: ChoiceState, fps: number): ChoiceState {
  switch (state.choice) {
    case 'full':
      return fps >= FULL_MIN_FPS ? { choice: 'full', settled: true, fps } : { choice: 'lite', settled: false, fps };
    case 'lite':
      return fps >= LITE_MIN_FPS ? { choice: 'lite', settled: true, fps } : { choice: 'unsupported', settled: true, fps };
    case 'unsupported':
      return state;
  }
}

export type StoredChoice = { v: 1; choice: PoseInputChoice; fps: number | null; appVersion: string; decidedAt: number };

/** 저장해 둔 결과를 그대로 써도 되는지 — 판이 같고 오래되지 않았을 때만. */
export function isStoredChoiceValid(s: unknown, appVersion: string, now: number): s is StoredChoice {
  if (typeof s !== 'object' || s == null) return false;
  const o = s as Partial<StoredChoice>;
  return (
    o.v === 1 &&
    // 사진 방식 시절에 저장한 'photo' 는 받지 않는다 — 그 기기는 바닥이 5 → 2fps 로 내려 lite 로 될 수 있어 다시 잰다.
    (o.choice === 'full' || o.choice === 'lite' || o.choice === 'unsupported') &&
    o.appVersion === appVersion &&
    typeof o.decidedAt === 'number' &&
    now - o.decidedAt >= 0 &&
    now - o.decidedAt < CHOICE_MAX_AGE_MS
  );
}
