/* 겹치는 안내의 순서 시험(#1499) — 폰·서버 없이 node 로 돈다:  node utils/speechQueue.test.cjs
 *  시간을 손으로 돌리는 가짜 재생기에 AI 사건과 앱 안내를 시각대로 넣고, 실제로 «들린 것» 을 본다.
 *  좌표 녹화를 AI 서버에 돌린 것이 아니다 — 사건의 시각은 사람이 정했다(docs/39-workout-cue-priority.md). */
const assert = require('assert/strict');
require('../lib/motion/register.cjs');
const { GUIDE_WAIT_MS, createSpeechQueue, speechTimeoutMs } = require('./speechQueue');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e.message}`); }
}

/** 한 글자 150ms 로 말하는 가짜 폰. silent 면 «끝났다» 신호를 보내지 않는다. */
function phone({ silent = false } = {}) {
  let t = 0, seq = 0, timers = [], playing = null;
  const heard = []; // [말, 'full' | 'cut']
  const later = (fn, ms) => {
    const id = ++seq;
    timers.push({ id, at: t + ms, fn });
    return () => { timers = timers.filter((x) => x.id !== id); };
  };
  const cut = () => {
    if (!playing) return;
    const old = playing;
    playing = null;
    old.stop();
    old.entry[1] = 'cut';
    // 실제 기기처럼 끊긴 말의 신호는 새 말이 시작된 뒤에 온다
    if (!silent) later(old.onEnd, 10);
  };
  const play = (text, _rate, onEnd) => {
    cut();
    const entry = [text, 'playing'];
    heard.push(entry);
    const me = { entry, onEnd };
    me.stop = later(() => { entry[1] = 'full'; playing = null; if (!silent) onEnd(); }, text.length * 150);
    playing = me;
  };
  const queue = createSpeechQueue({ play, now: () => t, later });
  const until = (end) => {
    for (;;) {
      const next = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!next) break;
      timers = timers.filter((x) => x !== next);
      t = next.at;
      next.fn();
    }
    t = end;
  };
  return {
    heard,
    at(ms, text, level) { until(ms); queue.say(text, 1, level); return this; },
    clear(ms) { until(ms); cut(); queue.clear(); return this; },
    end() { until(t + 60000); return heard; },
  };
}

const NOT_COUNTED = '상체가 많이 숙여져 세지 못했어요. 가슴을 들고 무릎을 굽혀 앉아보세요.'; // 41자, 약 6초
const HIDDEN = '무릎이 굽는 모습이 잘 안 보여 세지 못했어요. 카메라에 45도로 서서 다시 해보세요.';
const SET_END = '12회. 1세트 끝. 60초 쉬세요'; // 약 2.7초
const LINK_LOST = '운동 세션 연결 끊김';

console.log('겹치는 상황 10개');
test('1. 횟수를 말하는 중에 다음 횟수 → 앞 횟수를 끊고 새 횟수', () =>
  assert.deepEqual(phone().at(0, '3회. 조금 더 앉아보세요', 'count').at(1000, '4회', 'count').end(),
    [['3회. 조금 더 앉아보세요', 'cut'], ['4회', 'full']]));
test('2. 횟수와 동시에 «세지 않은 이유» → 횟수를 끝까지 말한 뒤 이유', () =>
  assert.deepEqual(phone().at(0, '3회', 'count').at(0, NOT_COUNTED, 'guide').end(),
    [['3회', 'full'], [NOT_COUNTED, 'full']]));
test('3. 이유를 말하는 중에 다음 횟수 → 이유를 끊고 횟수', () =>
  assert.deepEqual(phone().at(0, NOT_COUNTED, 'guide').at(2500, '4회', 'count').end(),
    [[NOT_COUNTED, 'cut'], ['4회', 'full']]));
test('4. 이유를 말하는 중에 다른 이유 → 새 이유만', () =>
  assert.deepEqual(phone().at(0, NOT_COUNTED, 'guide').at(2500, HIDDEN, 'guide').end(),
    [[NOT_COUNTED, 'cut'], [HIDDEN, 'full']]));
test('5. 세트 끝을 말하는 중에 자세 안내 → 쉬는 시간을 끝까지 듣는다', () =>
  assert.deepEqual(phone().at(0, SET_END, 'count').at(1000, NOT_COUNTED, 'guide').end(),
    [[SET_END, 'full'], [NOT_COUNTED, 'full']]));
test('6. 기다리는 안내가 둘이면 마지막 하나만', () =>
  assert.deepEqual(phone().at(0, SET_END, 'count').at(500, NOT_COUNTED, 'guide').at(1000, HIDDEN, 'guide').end(),
    [[SET_END, 'full'], [HIDDEN, 'full']]));
test('7. 안내가 기다리는 사이 다음 횟수 → 지난 회차의 안내는 버린다', () =>
  assert.deepEqual(phone().at(0, SET_END, 'count').at(500, NOT_COUNTED, 'guide').at(1500, '13회', 'count').end(),
    [[SET_END, 'cut'], ['13회', 'full']]));
test('8. 횟수를 말하는 중에 운동이 멈춤 → 바로 끊고 알린다', () =>
  assert.deepEqual(phone().at(0, SET_END, 'count').at(300, LINK_LOST, 'stop').end(),
    [[SET_END, 'cut'], [LINK_LOST, 'full']]));
test('9. 멈춤을 알리는 중에 늦은 횟수와 안내 → 횟수는 버리고 안내는 뒤에', () =>
  assert.deepEqual(phone().at(0, LINK_LOST, 'stop').at(100, '5회', 'count').at(200, HIDDEN, 'guide').end(),
    [[LINK_LOST, 'full'], [HIDDEN, 'full']]));
test('10. 안내가 오래 기다렸으면 말하지 않는다', () => {
  const long = '가'.repeat(30); // 4.5초
  assert.deepEqual(phone().at(0, long, 'count').at(4500 - GUIDE_WAIT_MS - 1, NOT_COUNTED, 'guide').end(), [[long, 'full']]);
});

console.log('기기 차이·끝내기');
test('끝났다는 신호가 없는 기기에서도 기다리던 안내가 나온다', () =>
  assert.deepEqual(phone({ silent: true }).at(0, '3회', 'count').at(0, NOT_COUNTED, 'guide').end(),
    [['3회', 'full'], [NOT_COUNTED, 'full']]));
test('시간 제한은 실제로 말하는 시간보다 길다', () => assert.ok(speechTimeoutMs(SET_END, 1) > SET_END.length * 150));
test('운동을 끝내면 기다리던 안내도 사라진다', () =>
  assert.deepEqual(phone().at(0, SET_END, 'count').at(500, NOT_COUNTED, 'guide').clear(1000).end(), [[SET_END, 'cut']]));
test('운동을 끝낸 뒤에는 처음부터 다시 말한다', () =>
  assert.deepEqual(phone().at(0, LINK_LOST, 'stop').clear(100).at(200, '1회', 'count').end(), [[LINK_LOST, 'cut'], ['1회', 'full']]));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
