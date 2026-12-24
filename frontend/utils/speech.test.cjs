/* 음성 안내 로직 시험 — 폰·서버 없이 node 로 돈다:  node utils/speech.test.cjs
 *  · 응답 → 무엇을 말하나(인정 «N회» / 미인정 이유 / 자세 결함 템플릿·라벨 대체)
 *  · 같은 안내 4초 억제·끄기 / 막힌 요청이 쿨다운을 연장하지 않는가 / 속도 범위 */
const assert = require('assert/strict');
require('../lib/motion/register.cjs');
const { SPEECH_COOLDOWN_MS, createSpeechGate, decideSpeech, speechForResponse, speechRate } = require('./speech');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e.message}`); }
}

const LABELS = { KNEE_IN: '무릎이 안쪽으로 모임', BACK_BENT: '등 굽음' };
const TEMPLATES = [{ feedbackType: 'KNEE_IN', message: '무릎을 바깥으로 밀어주세요', priority: 1 }];

console.log('speechForResponse — 응답 → 말할 것');
test('rep 인정 + 횟수 → «N회»', () =>
  assert.deepEqual(speechForResponse({ message: '스쿼트 깊이를 확인하고 1회 기록했어요.', rep_completed: true, rep_count: 3 }, [], LABELS),
    { key: 'rep:3', text: '3회' }));
test('얕은 rep 인정 → 횟수 뒤에 «조금 더 앉아보세요»(#256)', () =>
  assert.deepEqual(speechForResponse({ message: '자세 보정 필요', rep_completed: true, rep_count: 3, go_deeper: true }, [], LABELS),
    { key: 'rep:3', text: '3회. 조금 더 앉아보세요' }));
test('rep 인정인데 횟수가 없으면 AI 문구 그대로', () =>
  assert.equal(speechForResponse({ message: '좋아요', rep_completed: true }, [], LABELS).text, '좋아요'));
test('rep 인정인데 횟수 0 이면 AI 문구(«0회» 를 말하지 않는다)', () =>
  assert.equal(speechForResponse({ message: '좋아요', rep_completed: true, rep_count: 0 }, [], LABELS).text, '좋아요'));
test('rep 미인정 → AI 가 보낸 이유 그대로', () =>
  assert.deepEqual(speechForResponse({ message: '이번 동작에서 충분히 내려간 장면을 확인하지 못했어요.', rep_completed: false, rep_count: 3 }, [], LABELS),
    { key: 'msg:이번 동작에서 충분히 내려간 장면을 확인하지 못했어요.', text: '이번 동작에서 충분히 내려간 장면을 확인하지 못했어요.' }));
test('rep_completed 가 없는 message 는 횟수로 바꾸지 않는다(완료로 단정하지 않는다)', () =>
  assert.equal(speechForResponse({ message: '안내', rep_count: 2 }, [], LABELS).text, '안내'));
test('자세 결함 → 템플릿 문장', () =>
  assert.deepEqual(speechForResponse({ feedback_type: 'KNEE_IN' }, TEMPLATES, LABELS), { key: 'cue:KNEE_IN', text: '무릎을 바깥으로 밀어주세요' }));
test('템플릿이 없는 결함 → 화면 라벨로 대신', () =>
  assert.equal(speechForResponse({ feedback_type: 'BACK_BENT' }, TEMPLATES, LABELS).text, '등 굽음'));
test('템플릿 문장이 공백이면 라벨로 대신', () =>
  assert.equal(speechForResponse({ feedback_type: 'KNEE_IN' }, [{ feedbackType: 'KNEE_IN', message: '  ' }], LABELS).text, '무릎이 안쪽으로 모임'));
test('라벨도 없는 모르는 결함 → 말하지 않음', () =>
  assert.equal(speechForResponse({ feedback_type: 'UNKNOWN' }, [], LABELS), null));
test('자세 결함이 있던 rep 인정 → 횟수 뒤에 템플릿 문장', () =>
  assert.deepEqual(speechForResponse({ message: 'ok', rep_completed: true, rep_count: 1, feedback_type: 'KNEE_IN' }, TEMPLATES, LABELS),
    { key: 'rep:1', text: '1회. 무릎을 바깥으로 밀어주세요' }));
test('자세 결함과 얕은 깊이가 겹치면 자세 결함만 말한다', () =>
  assert.equal(speechForResponse({ message: 'ok', rep_completed: true, rep_count: 1, feedback_type: 'BACK_BENT', go_deeper: true }, [], LABELS).text, '1회. 등 굽음'));
test('모르는 결함이면 횟수만 말한다', () =>
  assert.equal(speechForResponse({ message: 'ok', rep_completed: true, rep_count: 1, feedback_type: 'UNKNOWN' }, [], LABELS).text, '1회'));
test('미인정 안내에는 결함을 덧붙이지 않는다', () =>
  assert.equal(speechForResponse({ message: '안내', feedback_type: 'KNEE_IN' }, TEMPLATES, LABELS).text, '안내'));
test('아무 안내도 없으면 말하지 않음', () => {
  assert.equal(speechForResponse({}, TEMPLATES, LABELS), null);
  assert.equal(speechForResponse({ message: '   ', feedback_type: null }, TEMPLATES, LABELS), null);
});

console.log('decideSpeech — 같은 안내 억제·끄기');
test('꺼져 있으면 말하지 않고 상태도 그대로', () => {
  const g = createSpeechGate();
  const d = decideSpeech(g, 'cue:KNEE_IN', 1000, false);
  assert.equal(d.speak, false);
  assert.equal(d.gate, g);
});
test('처음 cue 는 말한다', () => assert.equal(decideSpeech(createSpeechGate(), 'cue:KNEE_IN', 1000, true).speak, true));
test(`같은 cue 는 ${SPEECH_COOLDOWN_MS}ms 안에 다시 말하지 않는다`, () => {
  const g = decideSpeech(createSpeechGate(), 'cue:KNEE_IN', 1000, true).gate;
  assert.equal(decideSpeech(g, 'cue:KNEE_IN', 1000 + SPEECH_COOLDOWN_MS - 1, true).speak, false);
  assert.equal(decideSpeech(g, 'cue:KNEE_IN', 1000 + SPEECH_COOLDOWN_MS, true).speak, true);
});
test('다른 cue 는 바로 말한다(«3회» 다음 «4회»)', () => {
  const g = decideSpeech(createSpeechGate(), 'rep:3', 1000, true).gate;
  assert.equal(decideSpeech(g, 'rep:4', 1100, true).speak, true);
});
test('막힌 요청은 쿨다운을 연장하지 않는다(프레임마다 반복되는 cue 도 4초마다는 말한다)', () => {
  let g = decideSpeech(createSpeechGate(), 'cue:KNEE_IN', 0, true).gate;
  for (let t = 300; t < SPEECH_COOLDOWN_MS; t += 300) {
    const d = decideSpeech(g, 'cue:KNEE_IN', t, true);
    assert.equal(d.speak, false);
    g = d.gate;
  }
  assert.equal(decideSpeech(g, 'cue:KNEE_IN', SPEECH_COOLDOWN_MS, true).speak, true);
});

console.log('speechRate — 서버 ttsSpeed → 발화 속도');
test('범위 안은 그대로', () => { assert.equal(speechRate(1.0), 1.0); assert.equal(speechRate(1.5), 1.5); });
test('범위 밖은 0.5~2.0 으로 자른다', () => { assert.equal(speechRate(0.1), 0.5); assert.equal(speechRate(3), 2.0); });
test('값이 없거나 숫자가 아니면 1.0', () => {
  assert.equal(speechRate(undefined), 1.0);
  assert.equal(speechRate(null), 1.0);
  assert.equal(speechRate(NaN), 1.0);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
