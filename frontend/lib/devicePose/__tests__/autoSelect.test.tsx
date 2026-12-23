import {
  CHOICE_MAX_AGE_MS, FpsMeter, FULL_MIN_FPS, INITIAL_CHOICE, isStoredChoiceValid, judge, LITE_MIN_FPS, PAUSE_GAP_MS,
} from '../autoSelect';

/** 간격 gapMs 로 n 장을 밀어 넣는다. */
function feed(m: FpsMeter, n: number, gapMs: number, start = 0) {
  for (let i = 0; i < n; i++) m.push(start + i * gapMs);
  return start + (n - 1) * gapMs;
}

describe('FpsMeter — 프레임 시각으로 초당 장수', () => {
  it('일정 간격이면 그 속도가 나온다', () => {
    const m = new FpsMeter();
    feed(m, 31, 1000 / 15);
    expect(m.fps).toBeCloseTo(15, 5);
    expect(m.intervals).toBe(30);
  });

  it('처음 몇 장(모델·GPU 준비)은 버린다 — 첫 추론이 느려도 속도를 깎지 않는다', () => {
    const m = new FpsMeter(3);
    m.push(0);
    m.push(900); // 첫 추론이 느렸다
    m.push(1000);
    feed(m, 11, 100, 1100);
    expect(m.fps).toBeCloseTo(10, 5);
  });

  it('멈춘 구간(화면 전환·백그라운드)은 빼고 잰다', () => {
    const m = new FpsMeter();
    const end = feed(m, 11, 100);
    feed(m, 11, 100, end + PAUSE_GAP_MS + 5000);
    expect(m.fps).toBeCloseTo(10, 5);
    expect(m.intervals).toBe(20);
  });

  it('잰 게 없으면 null, reset 하면 처음부터', () => {
    const m = new FpsMeter();
    expect(m.fps).toBeNull();
    feed(m, 5, 100);
    m.reset();
    expect(m.fps).toBeNull();
    expect(m.spanMs).toBe(0);
  });
});

describe('judge — full → lite → 미지원', () => {
  it('full 이 기준을 넘으면 full 로 굳힌다', () => {
    expect(judge(INITIAL_CHOICE, FULL_MIN_FPS)).toEqual({ choice: 'full', settled: true, fps: FULL_MIN_FPS });
  });

  it('full 이 모자라면 lite 로 내려 다시 잰다(아직 굳히지 않는다)', () => {
    expect(judge(INITIAL_CHOICE, FULL_MIN_FPS - 1)).toMatchObject({ choice: 'lite', settled: false });
  });

  it('lite 가 기준을 넘으면 lite, 모자라면 미지원으로 굳힌다', () => {
    const lite = { choice: 'lite' as const, settled: false, fps: null };
    expect(judge(lite, LITE_MIN_FPS)).toMatchObject({ choice: 'lite', settled: true });
    expect(judge(lite, LITE_MIN_FPS - 0.1)).toMatchObject({ choice: 'unsupported', settled: true });
  });

  it('굳힌 full 도 세션에서 모자라면 다음 세션부터 lite 로 내린다', () => {
    expect(judge({ choice: 'full', settled: true, fps: 14 }, 6)).toMatchObject({ choice: 'lite', settled: false });
  });

  it('미지원은 더 내릴 곳이 없다', () => {
    const unsupported = { choice: 'unsupported' as const, settled: true, fps: 1 };
    expect(judge(unsupported, 0.5)).toBe(unsupported);
  });

  it('기준: 폰 방식 바닥(lite)은 0단계에서 횟수가 맞기 시작한 2fps 이고, full 기준은 그보다 높다', () => {
    expect(LITE_MIN_FPS).toBe(2);
    expect(FULL_MIN_FPS).toBeGreaterThan(LITE_MIN_FPS);
  });
});

describe('isStoredChoiceValid — 저장한 결과를 그대로 써도 되나', () => {
  const now = 1_800_000_000_000;
  const ok = { v: 1, choice: 'lite', fps: 7.5, appVersion: '1.0.0', decidedAt: now - 1000 };

  it('같은 판·기간 안이면 쓴다', () => {
    expect(isStoredChoiceValid(ok, '1.0.0', now)).toBe(true);
  });

  it('앱 판이 바뀌면(네이티브·모델이 바뀌었을 수 있다) 다시 잰다', () => {
    expect(isStoredChoiceValid(ok, '1.0.1', now)).toBe(false);
  });

  it('오래됐거나 시계가 거꾸로면 다시 잰다', () => {
    expect(isStoredChoiceValid({ ...ok, decidedAt: now - CHOICE_MAX_AGE_MS }, '1.0.0', now)).toBe(false);
    expect(isStoredChoiceValid({ ...ok, decidedAt: now + 60_000 }, '1.0.0', now)).toBe(false);
  });

  it('모양이 틀리면 버린다', () => {
    expect(isStoredChoiceValid(null, '1.0.0', now)).toBe(false);
    expect(isStoredChoiceValid({ ...ok, choice: 'heavy' }, '1.0.0', now)).toBe(false);
    expect(isStoredChoiceValid({ ...ok, v: 2 }, '1.0.0', now)).toBe(false);
  });
});
