/* 동작 기록기 시험 — 폰 없이 node 로 돈다:  node lib/motion/recorder.test.cjs
 * 30분 운동을 초당 15장으로 넣어, 마지막 회차까지 비교할 수 있는지 본다(#1307). 좌표는 [합성] 이다. */
const fs = require('node:fs');
const path = require('node:path');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
require('./register.cjs');

const { motionRecorder, MAX_FRAMES } = require('./recorder');
const { compareRecording } = require('./analysis');
const { prepareReference } = require('./reference');
const { buildPayloads } = require('./viz');
const { syntheticReference, syntheticRecording, totalTime } = require('./synthetic.cjs');

const FPS = 15;
const REST = 1.2;
const REP_SEC = totalTime() + REST;
const refs = { squat: prepareReference(syntheticReference()) };

/** 앱과 같은 길(start/push)로 기록을 넣는다. */
function feed(id, rec) {
  motionRecorder.start(id, 'squat', 0);
  for (const f of rec.frames) {
    motionRecorder.push(id, {
      atMs: f.t * 1000,
      landmarks: f.lm && f.lm.map(([x, y, z, visibility], index) => ({ index, x, y, z, visibility })),
      aspect: rec.aspect, repCount: f.reps, lead: f.lead,
    });
  }
}
const minutes = (m) => syntheticRecording({ reps: Math.floor((m * 60) / REP_SEC), fps: FPS, restSec: REST });

beforeEach(() => motionRecorder.clear());

test('초당 15장으로 30분 운동해도 마지막 회차까지 비교한다', () => {
  const rec = minutes(30);
  const total = rec.frames[rec.frames.length - 1].reps;
  assert.ok(rec.frames.length > 6000);
  feed(1, rec);
  const got = motionRecorder.get(1);
  const cmp = compareRecording(got, refs);
  assert.equal(cmp.reps.length, total);
  assert.equal(cmp.analyzed, total);
  assert.equal(got.truncated, false);
  assert.equal(buildPayloads(got, cmp.reps, refs).length, total);
});

test('한도를 넘으면 앞부분은 그대로 두고 잘렸다고 알린다', () => {
  motionRecorder.start(1, 'squat', 0);
  for (let i = 1; i <= MAX_FRAMES; i++) motionRecorder.push(1, { atMs: i * 66, landmarks: null, repCount: 0 });
  assert.equal(motionRecorder.get(1).truncated, false);
  motionRecorder.push(1, { atMs: (MAX_FRAMES + 1) * 66, landmarks: null, repCount: 1 });
  const got = motionRecorder.get(1);
  assert.equal(got.frames.length, MAX_FRAMES);
  assert.equal(got.truncated, true);
  assert.equal(motionRecorder.hasRepsFor(1), false);   // 잘린 뒤에 센 횟수는 비교할 수 없다
});

test('[실촬영] 기록기를 거쳐도 비교 결과가 원본 좌표와 같다', () => {
  const read = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', `${n}.json`), 'utf8'));
  const cycles = (n) => { const r = read(n); return (Array.isArray(r) ? r : r.cycles ?? [r]).map((c) => prepareReference(c)); };
  const real = {
    squat: cycles('reference_squat')[0],
    lunge: Object.fromEntries(cycles('reference_lunge').map((p) => [p.lead, p])),
  };
  for (const name of ['squat_normal_01', 'squat_shallow_01', 'squat_side_01', 'lunge_normal_01', 'lunge_walking_01']) {
    const rec = read(name);
    motionRecorder.load(1, rec);
    const a = compareRecording(rec, real), b = compareRecording(motionRecorder.get(1), real);
    assert.deepEqual(b.reps.map((r) => [r.status, r.similarity, r.lead]), a.reps.map((r) => [r.status, r.similarity, r.lead]), name);
    assert.deepEqual(b.quality, a.quality, name);
  }
});

test('사람을 놓친 프레임은 좌표 없이 시간만 남고, 다른 세션과 섞이지 않는다', () => {
  const lm = (v) => Array.from({ length: 33 }, (_, index) => ({ index, x: v, y: v, z: 0, visibility: 0.9 }));
  motionRecorder.start(1, 'squat', 0);
  motionRecorder.start(2, 'lunge', 0);
  motionRecorder.push(1, { atMs: 100, landmarks: lm(0.25) });
  motionRecorder.push(2, { atMs: 100, landmarks: lm(0.75), lead: 'right' });
  motionRecorder.push(1, { atMs: 200, landmarks: null });
  motionRecorder.push(1, { atMs: 200, landmarks: lm(0.5) });   // 같은 시각은 버린다
  const one = motionRecorder.get(1), two = motionRecorder.get(2);
  assert.deepEqual(one.frames.map((f) => [f.t, f.lm && f.lm[25][0]]), [[0.1, 0.25], [0.2, null]]);
  assert.equal(two.frames[0].lm[25][0], 0.75);
  assert.equal(two.frames[0].lead, 'right');
});
