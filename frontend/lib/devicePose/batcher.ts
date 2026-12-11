import type { DeviceFrame } from '@/types/pose';

/**
 * 폰이 찾은 좌표 프레임을 묶어 `/pose/frames` 로 보낼 단위로 자른다.
 *
 * - 5장 모이거나 첫 장이 330ms 묵으면 보낸다 — 15fps 면 ~3번/초 요청, 소리·음성 지연은 0.3~0.5초.
 * - 한 묶음은 화면비가 하나다(서버가 바뀐 화면비를 ASPECT_CHANGED 로 버린다). 화면비가 바뀌면 새 묶음을 연다.
 * - 한 번에 최대 10장(서버 FRAMES_MAX_PER_REQUEST).
 * - 응답이 늦어 쌓이면 **오래된 것부터** 버린다(최대 45장 ≈ 3초). 버린 만큼 서버에는 빈 구간으로 보인다 —
 *   거기서 진행 중이던 시도는 시간 상한으로 무효가 될 수 있지만, 지연이 쌓여 소리가 몇 초씩 늦는 것보다 낫다.
 */
export const BATCH_FLUSH_COUNT = 5;
export const BATCH_FLUSH_AGE_MS = 330;
export const BATCH_MAX_FRAMES = 10;
export const BATCH_MAX_BACKLOG = 45;

type Group = { aspect: number; frames: DeviceFrame[]; firstAtMs: number };

export type Batch = { aspect: number; frames: DeviceFrame[] };

function sameAspect(a: number, b: number): boolean {
  return Math.abs(a - b) / b < 0.01;
}

export class FrameBatcher {
  private groups: Group[] = [];
  private dropped = 0;

  get size(): number {
    return this.groups.reduce((n, g) => n + g.frames.length, 0);
  }

  /** 지금까지 쌓여서 버린 프레임 수(진단용). */
  get droppedCount(): number {
    return this.dropped;
  }

  push(frame: DeviceFrame, aspect: number, nowMs: number): void {
    const last = this.groups[this.groups.length - 1];
    if (last && sameAspect(last.aspect, aspect)) {
      last.frames.push(frame);
    } else {
      this.groups.push({ aspect, frames: [frame], firstAtMs: nowMs });
    }
    while (this.size > BATCH_MAX_BACKLOG) {
      const head = this.groups[0];
      head.frames.shift();
      this.dropped += 1;
      if (head.frames.length === 0) this.groups.shift();
    }
  }

  /** 보낼 때가 된 묶음 하나를 꺼낸다. 아직이면 null. `force` 면 쌓인 게 있기만 하면 꺼낸다(종료 직전). */
  take(nowMs: number, force = false): Batch | null {
    const head = this.groups[0];
    if (!head) return null;
    const ready =
      force ||
      head.frames.length >= BATCH_FLUSH_COUNT ||
      nowMs - head.firstAtMs >= BATCH_FLUSH_AGE_MS ||
      this.groups.length > 1;
    if (!ready) return null;
    const frames = head.frames.splice(0, BATCH_MAX_FRAMES);
    // 10장 넘게 쌓였던 꼬리는 firstAtMs 를 그대로 둔다 — 이미 묵었으니 다음 차례에 바로 나간다.
    if (head.frames.length === 0) this.groups.shift();
    return { aspect: head.aspect, frames };
  }

  clear(): void {
    this.groups = [];
  }
}
