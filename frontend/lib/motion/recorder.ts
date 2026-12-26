import {
  COMPARED_LANDMARKS,
  type LandmarkTuple, type MotionExercise, type MotionRecording, type RecordedFrame, type Side,
} from './types';

/**
 * 운동 중 관절 좌표를 시간순으로 모아 두는 기록기 (3D 운동 비교의 입력).
 *
 * 저장은 **메모리뿐**이다 — 앱을 완전히 종료하면 사라진다. 운동을 끝내고 바로 «내 동작 3D 비교» 를 보는 흐름은
 * 이 기록으로 충분하다.
 *
 * 비교가 읽는 관절 8개의 x·y·가시성만 숫자 배열에 담는다(깊이 z 는 비교에 쓰지 않는다). 33개 점을 객체로 들고 있으면
 * 초당 15장 30분 기록 하나가 수십 MB 라, 한도만 올릴 수 없었다(#1307).
 */
const MAX_SESSIONS = 5;
/**
 * 한 세션에 쌓는 프레임 상한 — 초당 15장(devicePose 의 목표)으로 30분. 넘으면 오래된 쪽부터 버리지 않고 기록을 멈추고
 * (반복 번호가 어긋나므로) truncated 로 알린다.
 * Claude 선택(사용자 미확정): 30분은 예전 주석의 «3fps 로 약 30분» 을 그대로 이었다. 세션 하나가 약 2.8MB 다(계산값).
 */
export const MAX_FRAMES = 15 * 60 * 30;
/** 서버가 비율을 안 줄 때(구버전 서버) 쓰는 값 — 폰을 세로로 든 4:3 사진(EXIF 회전 반영)의 너비/높이 */
export const DEFAULT_ASPECT = 3 / 4;

/** 한 덩이에 담는 프레임 수(초당 15장으로 약 1분) — 짧은 운동이 30분 치 메모리를 미리 잡지 않게 나눠 늘린다. */
const CHUNK_FRAMES = 1000;
const VALUES_PER_POINT = 3;   // x, y, visibility
const VALUES_PER_FRAME = COMPARED_LANDMARKS.length * VALUES_PER_POINT;
const LANDMARK_COUNT = 33;
/** 저장하지 않은 점의 자리 — 가시성 0 이라 «안 보임» 으로 읽힌다. 모든 프레임이 같은 배열을 가리킨다. */
const NOT_STORED: LandmarkTuple = [0, 0, 0, 0];
const LEADS: readonly (Side | null)[] = [null, 'left', 'right'];

interface Chunk {
  t: Float64Array;
  reps: Uint16Array;
  lead: Uint8Array;
  hasPose: Uint8Array;
  points: Float32Array;
}

interface Live {
  exercise: MotionExercise;
  startedAtMs: number;
  aspect: number | null;
  chunks: Chunk[];
  count: number;
  lastT: number;
  reps: number;
  lead: Side | null;
  hasPose: boolean;
  truncated: boolean;
}

type Point = { x: number; y: number; visibility: number };

const sessions = new Map<number, Live>();
const order: number[] = [];

function open(sessionId: number, exercise: MotionExercise, startedAtMs: number, aspect: number | null): Live {
  const live: Live = {
    exercise, startedAtMs, aspect, chunks: [], count: 0, lastT: -Infinity,
    reps: 0, lead: null, hasPose: false, truncated: false,
  };
  sessions.set(sessionId, live);
  const at = order.indexOf(sessionId);
  if (at >= 0) order.splice(at, 1);
  order.push(sessionId);
  while (order.length > MAX_SESSIONS) sessions.delete(order.shift()!);
  return live;
}

/** 프레임 하나를 덧붙인다. points 는 COMPARED_LANDMARKS 순서, 사람을 못 찾았으면 null. */
function append(s: Live, t: number, points: Point[] | null): void {
  const at = s.count % CHUNK_FRAMES;
  if (at === 0) {
    s.chunks.push({
      t: new Float64Array(CHUNK_FRAMES), reps: new Uint16Array(CHUNK_FRAMES), lead: new Uint8Array(CHUNK_FRAMES),
      hasPose: new Uint8Array(CHUNK_FRAMES), points: new Float32Array(CHUNK_FRAMES * VALUES_PER_FRAME),
    });
  }
  const c = s.chunks[s.chunks.length - 1];
  c.t[at] = t;
  c.reps[at] = s.reps;
  c.lead[at] = LEADS.indexOf(s.lead);
  if (points) {
    c.hasPose[at] = 1;
    s.hasPose = true;
    points.forEach((p, k) => c.points.set([p.x, p.y, p.visibility], at * VALUES_PER_FRAME + k * VALUES_PER_POINT));
  }
  s.count++;
  s.lastT = t;
}

function readFrame(c: Chunk, at: number): RecordedFrame {
  let lm: LandmarkTuple[] | null = null;
  if (c.hasPose[at]) {
    lm = new Array<LandmarkTuple>(LANDMARK_COUNT).fill(NOT_STORED);
    for (let k = 0; k < COMPARED_LANDMARKS.length; k++) {
      const o = at * VALUES_PER_FRAME + k * VALUES_PER_POINT;
      lm[COMPARED_LANDMARKS[k]] = [c.points[o], c.points[o + 1], 0, c.points[o + 2]];
    }
  }
  return { t: c.t[at], lm, reps: c.reps[at], lead: LEADS[c.lead[at]] };
}

/** AI 응답의 랜드마크 배열({index,x,y,z,visibility}) → 비교에 쓰는 8개. 33개가 아니거나 하나라도 없으면 null. */
function comparedPoints(landmarks: Array<Point & { index: number }> | null | undefined): Point[] | null {
  if (!landmarks || landmarks.length < LANDMARK_COUNT) return null;
  const out: Point[] = [];
  for (const i of COMPARED_LANDMARKS) {
    // 보통 배열 순서가 곧 번호다. 다르면 찾는다.
    const p = landmarks[i]?.index === i ? landmarks[i] : landmarks.find((q) => q.index === i);
    if (!p) return null;
    out.push(p);
  }
  return out;
}

export const motionRecorder = {
  start(sessionId: number, exercise: string, nowMs: number = Date.now()): void {
    if (exercise !== 'squat' && exercise !== 'lunge') return;   // 기준 시범이 있는 두 종목만 기록한다
    open(sessionId, exercise, nowMs, null);
  },

  /** 프레임 하나 기록. 좌표가 없는 응답(사람 못 찾음)도 시간 간격을 남기려고 lm=null 로 넣는다. */
  push(sessionId: number, f: {
    atMs: number;
    landmarks?: Array<{ index: number; x: number; y: number; z: number; visibility: number }> | null;
    aspect?: number | null;
    repCount?: number | null;
    lead?: Side | null;
  }): void {
    const s = sessions.get(sessionId);
    if (!s) return;
    if (s.count >= MAX_FRAMES) { s.truncated = true; return; }
    if (f.aspect && Number.isFinite(f.aspect) && f.aspect > 0) s.aspect = f.aspect;
    if (typeof f.repCount === 'number' && f.repCount >= s.reps) s.reps = f.repCount;
    if (f.lead) s.lead = f.lead;
    const t = Math.round(Math.max(0, f.atMs - s.startedAtMs)) / 1000;
    if (t <= s.lastT) return;   // 시각은 단조 증가해야 한다(DTW·보간이 가정한다)
    append(s, t, comparedPoints(f.landmarks));
  },

  /** 저장한 기록을 비교가 읽는 모양으로 푼다. 부를 때마다 새로 만들므로 화면에서는 한 번만 부른다. */
  get(sessionId: number): MotionRecording | null {
    const s = sessions.get(sessionId);
    if (!s || !s.count) return null;
    const frames = Array.from({ length: s.count }, (_, i) => readFrame(s.chunks[Math.floor(i / CHUNK_FRAMES)], i % CHUNK_FRAMES));
    return { exercise: s.exercise, aspect: s.aspect ?? DEFAULT_ASPECT, frames, source: `session ${sessionId}`, truncated: s.truncated };
  },

  /** 기록이 있고 반복이 하나 이상 세어졌는가 — 비교 버튼을 보여 줄지 정한다 */
  hasRepsFor(sessionId: number): boolean {
    const s = sessions.get(sessionId);
    return !!s && s.reps > 0 && s.hasPose;
  },

  /** 이미 만들어진 기록을 그대로 넣는다 (시험·개발 도구용 — 앱 흐름은 start/push 를 쓴다). */
  load(sessionId: number, recording: MotionRecording): void {
    const s = open(sessionId, recording.exercise, 0, recording.aspect);
    for (const f of recording.frames) {
      if (s.count >= MAX_FRAMES) { s.truncated = true; break; }
      s.reps = f.reps;
      s.lead = f.lead;
      const lm = f.lm;
      append(s, f.t, lm && COMPARED_LANDMARKS.map((i) => ({ x: lm[i][0], y: lm[i][1], visibility: lm[i][3] })));
    }
  },

  clear(sessionId?: number): void {
    if (sessionId === undefined) { sessions.clear(); order.length = 0; return; }
    sessions.delete(sessionId);
    const at = order.indexOf(sessionId);
    if (at >= 0) order.splice(at, 1);
  },
};

// 개발 중 브라우저 콘솔에서 기록을 넣어 비교 화면을 시험할 수 있게 한다(운영 번들에서는 __DEV__ 가 false 라 빠진다).
if (typeof __DEV__ !== 'undefined' && __DEV__) {
  (globalThis as unknown as { __motionRecorder?: typeof motionRecorder }).__motionRecorder = motionRecorder;
}
