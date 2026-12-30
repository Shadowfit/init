// docs/43-cost-and-revenue.md 의 표를 가정(assumptions.json)에서 다시 만든다.
//   node docs/cost/build.mjs           문서를 고친다
//   node docs/cost/build.mjs --check   문서가 가정과 다르면 실패한다
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { perSubscriber, perTrainer, plansOf, valuesOf } from './model.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const a = JSON.parse(readFileSync(at('./assumptions.json'), 'utf8'));
const v = valuesOf(a);
const DOC = at('../43-cost-and-revenue.md');

const n = (x, d = 0) => (Number.isFinite(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '불가능');
const man = (won) => `${n(won / 10000, Math.abs(won) < 100000 ? 1 : 0)}만`;
const pct = (x) => (Number.isFinite(x) ? `${n(x * 100, 1)}%` : '불가능');
const table = (head, rows) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

const plans = a.members.map((m) => plansOf(m, a));
const cols = plans.map((p) => `회원 ${n(p.members)}명`);
const row = (label, f) => [label, ...plans.map(f)];

const cost = table(['한 달', ...cols], [
  row('운동 횟수', (p) => `${n(p.workouts)}회`),
  row('가장 붐빌 때 동시에 운동하는 사람', (p) => `${n(p.peak, 1)}명`),
  row('필요한 서버', (p) => p.server.name),
  row('서버', (p) => man(p.won.server)),
  row('디스크', (p) => man(p.won.disk)),
  row('도메인·IP·로그·Apple 등록(고정)', (p) => man(p.won.fixed)),
  row('주간 총평(Gemini, 켰을 때)', (p) => man(p.won.gemini)),
  row('**나가는 돈**', (p) => `**${man(p.cash)}**`),
  row('사람 시간', (p) => `${n(p.hours, 1)}시간 (${man(p.people)})`),
  row('**합계**', (p) => `**${man(p.all)}**`),
  row('회원 한 명당', (p) => `${n(p.all / p.members)}원`),
]);

const compare = table(['한 달 남는 돈(가정대로일 때)', ...cols], [
  row('A. 개인 구독', (p) => man(p.sub)),
  row('B. 트레이너·체육관이 부담', (p) => man(p.trainer)),
  row('C. 무료', (p) => man(p.free)),
]);

const breakEven = table(['본전이 되려면', ...cols], [
  row(`A. 구독자 수 (한 명당 ${n(perSubscriber(v))}원 남음)`, (p) => `${n(p.needSubscribers)}명 (${pct(p.needSubscribers / p.members)})`),
  row(`B. 돈 내는 트레이너 수 (한 명당 ${n(perTrainer(v))}원 남음)`, (p) => `${n(p.needTrainers)}명 (전체 ${n(p.totalTrainers)}명 중 ${pct(p.needTrainers / p.totalTrainers)})`),
]);

// 회원 1,000명에서 한 가지씩만 바꿨을 때
const MID = 1000;
const cases = [
  ['가정 그대로', {}],
  ['운동이 주 4회', { workoutsPerWeek: 4 }],
  ['구독 비율이 절반(1%)', { subConversion: 0.01 }],
  ['구독 비율이 5%', { subConversion: 0.05 }],
  ['돈 내는 트레이너가 없음', { trainerPaidShare: 0 }],
  ['돈 내는 트레이너가 5%', { trainerPaidShare: 0.05 }],
  ['트레이너 돕는 시간이 월 3시간', { trainerSupportMinutes: 180 }],
  ['문의가 3배', { inquiriesPer100: v.inquiriesPer100 * 3 }],
  ['환율 1,600원', { krwPerUsd: 1600 }],
  ['좌표가 최대치(회차당 30행)', { rowsPerRep: 30 }],
];
const what = table([`회원 ${n(MID)}명에서 하나만 바꾸면`, 'A 남는 돈', 'B 남는 돈', '나은 쪽'], cases.map(([label, change]) => {
  const p = plansOf(MID, a, { ...v, ...change });
  const best = p.sub >= p.trainer ? 'A' : 'B';
  return [label, man(p.sub), man(p.trainer), Math.max(p.sub, p.trainer) < 0 ? `${best} (둘 다 적자)` : best];
}));

const inputs = table(['가정', '값', '출처'], Object.values(a.values).map((x) => [
  x.label,
  x.unit === '' ? pct(x.value) : `${x.value.toLocaleString('en-US', { maximumFractionDigits: 5 })}${x.unit}`,
  x.source,
]));

const blocks = { cost, compare, breakEven, what, inputs };
const before = readFileSync(DOC, 'utf8').replaceAll('\r\n', '\n');
let after = before;
for (const [name, body] of Object.entries(blocks)) {
  const re = new RegExp(`(<!-- 계산:${name} -->\\n)[\\s\\S]*?(\\n<!-- /계산:${name} -->)`);
  if (!re.test(after)) throw new Error(`43번 문서에 «계산:${name}» 자리가 없습니다`);
  after = after.replace(re, (_, open, close) => open + body + close);
}
if (process.argv.includes('--check')) {
  if (after !== before) {
    console.error('43번 문서의 표가 assumptions.json 과 다릅니다. node docs/cost/build.mjs 를 실행하세요.');
    process.exit(1);
  }
  console.log('표가 가정과 같습니다.');
} else {
  writeFileSync(DOC, after);
  console.log("43번 문서의 표를 다시 만들었습니다.");
}
