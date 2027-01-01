import { FrameBatcher, BATCH_FLUSH_AGE_MS, BATCH_MAX_BACKLOG, BATCH_MAX_FRAMES } from '../batcher';
import { cueForEvent, toDeviceFrame } from '../events';
import { selectTarget, torsoOf } from '../selectTarget';
import { beepKindForResponse } from '@/utils/beep';
import type { DeviceLandmark } from '@/modules/pose-camera';

/** 몸통 중심 (cx, cy), 어깨~엉덩이 길이 size 인 33관절 포즈. */
function pose(cx: number, cy: number, size: number): DeviceLandmark[] {
  const lm: DeviceLandmark[] = Array.from({ length: 33 }, () => [cx, cy, 0, 0.9]);
  lm[11] = [cx - 0.05, cy - size / 2, 0, 0.9];
  lm[12] = [cx + 0.05, cy - size / 2, 0, 0.9];
  lm[23] = [cx - 0.05, cy + size / 2, 0, 0.9];
  lm[24] = [cx + 0.05, cy + size / 2, 0, 0.9];
  return lm;
}

describe('selectTarget — 여러 사람 중 운동하는 한 명', () => {
  it('처음에는 몸통이 가장 큰(가까운) 사람을 고른다', () => {
    const near = pose(0.3, 0.5, 0.3);
    const far = pose(0.7, 0.5, 0.1);
    expect(selectTarget([far, near], null)?.pose).toBe(near);
  });

  it('이미 고른 사람이 있으면 더 큰 사람이 들어와도 가까운 쪽을 잇는다', () => {
    const me = pose(0.3, 0.5, 0.2);
    const bigger = pose(0.75, 0.5, 0.35);
    const prev = torsoOf(pose(0.32, 0.5, 0.2));
    expect(selectTarget([bigger, me], prev)?.pose).toBe(me);
  });

  it('이전 사람과 모두 멀면 가장 큰 사람으로 다시 고른다', () => {
    const a = pose(0.1, 0.5, 0.1);
    const b = pose(0.9, 0.5, 0.3);
    const prev = torsoOf(pose(0.5, 0.5, 0.2));
    expect(selectTarget([a, b], prev)?.pose).toBe(b);
  });

  it('사람이 없거나 관절이 모자라면 null', () => {
    expect(selectTarget([], null)).toBeNull();
    expect(selectTarget([pose(0.5, 0.5, 0.2).slice(0, 20)], null)).toBeNull();
  });
});

describe('FrameBatcher — 묶음 자르기', () => {
  const f = (t: number) => ({ t_ms: t, lm: null });

  it('5장이 모이면 바로, 덜 모이면 330ms 묵은 뒤 내보낸다', () => {
    const b = new FrameBatcher();
    for (let i = 0; i < 4; i++) b.push(f(i * 66), 0.75, 1000);
    expect(b.take(1000)).toBeNull();
    expect(b.take(1000 + BATCH_FLUSH_AGE_MS)?.frames).toHaveLength(4);
    for (let i = 0; i < 5; i++) b.push(f(400 + i * 66), 0.75, 2000);
    expect(b.take(2000)?.frames.map((x) => x.t_ms)).toEqual([400, 466, 532, 598, 664]);
  });

  it('화면비가 바뀌면 묶음을 나눈다 — 한 요청엔 화면비가 하나', () => {
    const b = new FrameBatcher();
    b.push(f(0), 0.75, 0);
    b.push(f(66), 0.75, 0);
    b.push(f(133), 1.333, 0);
    const first = b.take(0);
    expect(first).toEqual({ aspect: 0.75, frames: [f(0), f(66)] });
    expect(b.take(0, true)).toEqual({ aspect: 1.333, frames: [f(133)] });
  });

  it('한 번에 최대 10장, 남은 꼬리는 다음에 바로 나간다', () => {
    const b = new FrameBatcher();
    for (let i = 0; i < 14; i++) b.push(f(i * 66), 0.75, 0);
    expect(b.take(0)?.frames).toHaveLength(BATCH_MAX_FRAMES);
    expect(b.take(BATCH_FLUSH_AGE_MS)?.frames).toHaveLength(4);
  });

  it('응답이 밀려 쌓이면 오래된 것부터 버린다', () => {
    const b = new FrameBatcher();
    for (let i = 0; i < BATCH_MAX_BACKLOG + 5; i++) b.push(f(i), 0.75, 0);
    expect(b.size).toBe(BATCH_MAX_BACKLOG);
    expect(b.droppedCount).toBe(5);
    expect(b.take(0)?.frames[0].t_ms).toBe(5);
  });
});

describe('사건 재생·좌표 정리', () => {
  it('rep 완료는 성공음, 문구가 없으면 횟수로 말한다', () => {
    const cue = cueForEvent({ t_ms: 0, type: 'REP_COMPLETED', rep_count: 3, message: null });
    expect(cue).toMatchObject({ rep_completed: true, rep_count: 3, message: '3회' });
    expect(beepKindForResponse(cue)).toBe('success');
  });

  it('얕은 회차는 화면 문구에 이유를 붙이고, 소리는 그대로 성공음이다(횟수는 셌다)', () => {
    const cue = cueForEvent({ t_ms: 0, type: 'REP_COMPLETED', rep_count: 3, message: '자세 보정 필요', go_deeper: true });
    expect(cue).toMatchObject({ go_deeper: true, message: '자세 보정 필요 · 조금 더 앉아보세요' });
    expect(beepKindForResponse(cue)).toBe('success');
  });

  it('자세 결함이 있던 회차는 화면 문구에 결함을 붙이고, 얕은 깊이와 겹치면 결함만 알린다', () => {
    const cue = cueForEvent({
      t_ms: 0, type: 'REP_COMPLETED', rep_count: 3, message: '자세 보정 필요', go_deeper: true, feedback_type: 'BACK_BENT',
    });
    expect(cue).toMatchObject({ feedback_type: 'BACK_BENT', go_deeper: false, message: '자세 보정 필요 · 등 굽음' });
    expect(beepKindForResponse(cue)).toBe('success');
  });

  it('뒤꿈치 들림·상체 접힘은 이름을 붙여 보여 주고, 얕은 깊이보다 먼저다', () => {
    const cue = (feedback_type: 'HEEL_LIFT' | 'TRUNK_FOLD') =>
      cueForEvent({ t_ms: 0, type: 'REP_COMPLETED', rep_count: 3, message: '자세 양호', go_deeper: true, feedback_type }).message;
    expect(cue('HEEL_LIFT')).toBe('자세 양호 · 뒤꿈치 들림');
    expect(cue('TRUNK_FOLD')).toBe('자세 양호 · 상체만 숙여짐');
  });

  it('구버전 서버처럼 go_deeper 가 없으면 예전 문구 그대로다', () => {
    expect(cueForEvent({ t_ms: 0, type: 'REP_COMPLETED', rep_count: 3, message: '자세 보정 필요' }))
      .toMatchObject({ go_deeper: false, message: '자세 보정 필요' });
  });

  it('코칭은 경고음, 미인정은 소리 없이 사유만(진동은 훅이 낸다)', () => {
    expect(beepKindForResponse(cueForEvent({ t_ms: 0, type: 'COACHING', message: '더 앉아 주세요' }))).toBe('warning');
    const rejected = cueForEvent({ t_ms: 0, type: 'REJECTED', reason: 'DEPTH_NOT_CONFIRMED', rep_count: 2 });
    expect(rejected.rejected_reason).toBe('DEPTH_NOT_CONFIRMED');
    expect(beepKindForResponse(rejected)).toBeNull();
  });

  it('서버 검사 범위 밖 값을 잘라 묶음 전체가 거절되지 않게 한다', () => {
    const lm: DeviceLandmark[] = Array.from({ length: 33 }, () => [1.73, -0.9, 12, 1.2]);
    const frame = toDeviceFrame(1234.6, lm);
    expect(frame.t_ms).toBe(1235);
    expect(frame.lm?.[0]).toEqual([1.5, -0.5, 10, 1]);
    expect(toDeviceFrame(5, null).lm).toBeNull();
  });

  it('z 와 신뢰도는 2자리로 줄이고, 신뢰도는 서버 기준을 넘지 않게 내린다 (#1547)', () => {
    const send = (v: number) => toDeviceFrame(0, [[0.12345, 0.5, -0.12345, v]]).lm![0];
    expect(send(0.9)).toEqual([0.1235, 0.5, -0.12, 0.9]);
    expect(send(0.6499)[3]).toBe(0.64); // 반올림이면 0.65 가 되어 기준(0.65)을 넘는다
    for (let i = 0; i <= 100; i++) expect(send(i / 100)[3]).toBe(i / 100); // 이미 2자리인 값은 그대로
  });
});
