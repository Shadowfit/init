import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { sendToGoogle, stopGoogleAnalytics } from '@/lib/googleAnalytics';
import { appEventService } from '@/services/appEventService';
import type { AppEvents } from '@/types/appEvents.gen';
import { devWarn } from '@/utils/devLog';

/**
 * 운동 화면을 연 뒤 어디까지 갔는지 남기는 최소한의 기록 (#1452, docs/decisions/app-usage-events.md).
 *
 * - 이용 기록 수집에 **동의한 회원만** 남긴다. 동의 전에는 폰에도 적지 않고, 거두거나 로그아웃하면 바로 지운다.
 * - 부르는 쪽은 기다리지 않는다. 저장이나 전송이 실패해도 예외가 밖으로 나가지 않는다 — 운동이 먼저다.
 * - 운동하는 동안에는 보내지 않는다. 앱을 열 때와 운동이 끝난 뒤에 보낸다.
 */
export const APP_EVENTS_KEY = 'shadowfit.appEvents.v1';
/** 아래 넷은 Claude 선택(사용자 미확정). 7일은 서버(AppEventService.MAX_AGE), 50은 서버의 묶음 상한과 같아야 한다. */
export const MAX_QUEUE = 200;
export const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const BATCH_SIZE = 50;

interface QueuedEvent {
  eventId: string;
  attemptId: string;
  name: string;
  value?: string;
  detail?: string;
  occurredAt: string;
  appVersion?: string;
}
interface Stored {
  agreed: boolean;
  queue: QueuedEvent[];
  /** 자리가 없거나 오래돼 버린 개수. 다음에 보낼 때 함께 알린다. */
  dropped: number;
}

const EMPTY: Stored = { agreed: false, queue: [], dropped: 0 };
let state: Stored | null = null; // null = 아직 안 읽음
let chain: Promise<void> = Promise.resolve();
let attemptId: string | null = null;
/** 한 번 여는 동안 같은 일은 한 번만 남긴다 — 단계를 세는 데 두 번째는 필요 없다. */
let seen = new Set<string>();
let workoutActive = false;
let flushing = false;

/** 중복을 가리는 데만 쓰는 번호라 암호용 난수가 아니어도 된다. */
function randomId(): string {
  return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

/** 저장소를 만지는 일은 부른 순서대로 하나씩 한다. 실패는 여기서 끝난다. */
function run(work: (s: Stored) => Stored | void): Promise<void> {
  chain = chain
    .then(async () => {
      if (state == null) {
        const raw = await AsyncStorage.getItem(APP_EVENTS_KEY);
        state = raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Stored>) } : EMPTY;
      }
      const next = work(state);
      if (!next) return;
      state = next;
      if (next === EMPTY) await AsyncStorage.removeItem(APP_EVENTS_KEY);
      else await AsyncStorage.setItem(APP_EVENTS_KEY, JSON.stringify(next));
    })
    .catch((e: unknown) => {
      // 저장한 글자가 깨졌으면 버리고 처음부터 — 그러지 않으면 다시는 읽지 못한다.
      if (state == null) state = EMPTY;
      devWarn('[app events] 저장 실패', (e as Error)?.message);
    });
  return chain;
}

function prune(s: Stored, now: number): Stored {
  const fresh = s.queue.filter((e) => now - Date.parse(e.occurredAt) <= MAX_AGE_MS).slice(-MAX_QUEUE);
  return fresh.length === s.queue.length ? s : { ...s, queue: fresh, dropped: s.dropped + s.queue.length - fresh.length };
}

/** 서버가 알려 준 동의 여부. 동의하지 않았으면 폰에 있던 것도 지운다. */
export function setUsageAgreed(agreed: boolean): void {
  if (!agreed) stopGoogleAnalytics();
  void run((s) => (agreed ? (s.agreed ? undefined : { ...s, agreed: true }) : EMPTY));
}

/** 로그아웃·탈퇴·다른 계정 로그인 — 앞 사람의 기록이 다음 사람 것으로 가지 않게 비운다. */
export function clearAppEvents(): void {
  attemptId = null;
  stopGoogleAnalytics();
  void run(() => EMPTY);
}

/** 운동 화면을 열었다. */
export function beginAttempt(exerciseId: number): void {
  attemptId = randomId();
  seen = new Set();
  trackEvent('exercise_opened', exerciseId);
}

/** 하던 운동을 이어받았다 — 새로 시작한 것이 아니라서 이번에 연 것은 세지 않는다. */
export function abandonAttempt(): void {
  const id = attemptId;
  attemptId = null;
  if (id) void run((s) => ({ ...s, queue: s.queue.filter((e) => e.attemptId !== id) }));
}

type Rest<N extends keyof AppEvents> = AppEvents[N]['value'] extends undefined
  ? []
  : [value: AppEvents[N]['value'], detail?: AppEvents[N]['detail']];

export function trackEvent<N extends keyof AppEvents>(name: N, ...[value, detail]: Rest<N>): void {
  if (!attemptId) return;
  const key = `${name}:${String(value)}`;
  if (seen.has(key)) return;
  seen.add(key);
  const now = Date.now();
  const event: QueuedEvent = {
    eventId: randomId(),
    attemptId,
    name,
    ...(value !== undefined && { value: String(value) }),
    ...(detail !== undefined && { detail: String(detail) }),
    occurredAt: new Date(now).toISOString(),
    appVersion: Constants.expoConfig?.version,
  };
  void run((s) => (s.agreed ? prune({ ...s, queue: [...s.queue, event] }, now) : undefined));
}

/** 운동 중이면 보내지 않는다. 끝나면 밀린 것을 보낸다. */
export function setWorkoutActive(active: boolean): void {
  const ended = workoutActive && !active;
  workoutActive = active;
  if (ended) void flushAppEvents();
}

/** 모아 둔 것을 50개씩 보낸다. 실패하면 그대로 두고 다음 기회에 같은 번호로 다시 보낸다. */
export async function flushAppEvents(): Promise<void> {
  if (flushing) return;
  flushing = true;
  try {
    while (!workoutActive) {
      let batch: QueuedEvent[] = [];
      let dropped = 0;
      await run((s) => {
        const p = prune(s, Date.now());
        batch = p.agreed ? p.queue.slice(0, BATCH_SIZE) : [];
        dropped = p.dropped;
        return p === s ? undefined : p;
      });
      if (batch.length === 0) return;
      let accepted = true;
      try {
        await appEventService.send({ events: batch, dropped });
      } catch (e) {
        // 400 은 다시 보내도 같다. 그것만 버리고, 나머지(끊김·서버 오류)는 두었다가 다시 보낸다.
        if ((e as { response?: { status?: number } } | null)?.response?.status !== 400) return;
        accepted = false;
      }
      const sent = new Set(batch.map((e) => e.eventId));
      await run((s) => {
        // 보내는 사이에 동의를 거뒀거나 계정이 바뀌었으면 큐에 없다 — 그런 것은 Google 에 보내지 않는다.
        if (accepted) sendToGoogle(s.queue.filter((e) => sent.has(e.eventId)));
        return { ...s, queue: s.queue.filter((e) => !sent.has(e.eventId)), dropped: Math.max(0, s.dropped - dropped) };
      });
    }
  } finally {
    flushing = false;
  }
}

/** 시험용 — 메모리에 든 것을 잊는다(앱을 껐다 켠 것과 같다). */
export function resetAppEventsForTest(): Promise<void> {
  return chain.then(() => { state = null; attemptId = null; seen = new Set(); workoutActive = false; flushing = false; });
}
