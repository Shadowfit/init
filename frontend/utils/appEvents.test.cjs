/* 앱 이벤트 목록 검사(#1452) — api/app-events.json 에 자유 글자나 새 종류의 값이 들어오지 못하게 한다:  node utils/appEvents.test.cjs
 * 타입이 이 파일과 같은지는 tools/api-types 의 npm run check, 서버와 같은지는 백엔드 AppEventContractTest 가 본다. */
const spec = require('../../api/app-events.json');

const MAX_EVENTS = 10;
const NUMBER_KINDS = ['exerciseId', 'sessionId'];

function problems({ maxEvents, events }) {
  const out = [];
  const names = Object.keys(events);
  if (maxEvents !== MAX_EVENTS) out.push(`maxEvents 는 ${MAX_EVENTS} 이어야 한다`);
  if (names.length > MAX_EVENTS) out.push(`이벤트가 ${names.length}개다(최대 ${MAX_EVENTS}개)`);
  const isWords = (v) => Array.isArray(v) && v.length > 0 && v.every((w) => typeof w === 'string' && /^[A-Za-z_]{1,20}$/.test(w));
  for (const [name, e] of Object.entries(events)) {
    if (!/^[a-z_]{1,40}$/.test(name)) out.push(`${name}: 이름은 영어 소문자와 밑줄만`);
    for (const key of Object.keys(e)) if (key !== 'value' && key !== 'detail') out.push(`${name}.${key}: 모르는 항목`);
    if (e.value !== undefined && !isWords(e.value) && !NUMBER_KINDS.includes(e.value)) out.push(`${name}.value: 정해진 낱말이나 번호만 된다`);
    if (e.detail !== undefined && !isWords(e.detail)) out.push(`${name}.detail: 정해진 낱말만 된다`);
  }
  return out;
}

let failed = 0;
const check = (ok, message) => { if (!ok) { failed++; console.log(`  ✗ ${message}`); } };

// 검사가 조용히 아무것도 안 잡는 상태가 되지 않게 어긴 목록부터 넣어 본다
const with1 = (e) => ({ maxEvents: MAX_EVENTS, events: { a: e } });
check(problems(with1({ value: 'string' })).length > 0, '자유 글자를 못 잡음');
check(problems(with1({ value: ['키 170'] })).length > 0, '한글 값을 못 잡음');
check(problems(with1({ value: ['ok'], memo: 'x' })).length > 0, '새 항목을 못 잡음');
check(problems({ maxEvents: MAX_EVENTS, events: Object.fromEntries('abcdefghijk'.split('').map((n) => [n, {}])) }).length > 0, '11개를 못 잡음');

for (const p of problems(spec)) check(false, p);
console.log(failed ? `앱 이벤트 목록: ${failed}건 실패` : `앱 이벤트 목록: 통과(${Object.keys(spec.events).length}개)`);
process.exit(failed ? 1 : 0);
