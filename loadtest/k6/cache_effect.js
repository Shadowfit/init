// 캐시 효과 — Caffeine 세 캐시를 켰을 때와 껐을 때(spring.cache.type=none) 캐시를 읽는 길이 얼마나 달라지나.
//
// 한 iteration = 캐시 셋을 한 번씩 지나는 요청 셋:
//   ① GET  /exercises/{id}/feedback-templates  — feedbackTemplates 캐시. 앱이 운동을 시작할 때 부른다
//   ② POST /exercises/sessions                 — exercises 캐시(findByIdCached). 커밋 뒤 @Async 가 exerciseReferences
//                                                 캐시(findByExerciseId)로 기준 좌표를 읽는다 — 이 몫은 HTTP 지연에 안
//                                                 잡히고, rig 이 performance_schema 로 세는 쿼리 수로만 보인다
//   ③ GET  /admin/exercises/{id}/reference     — exerciseReferences 캐시를 «동기로» 읽는 유일한 HTTP 길. ② 의 비동기 몫의
//                                                 지연을 대신 보여 주는 창이다(관리자 화면 자체가 뜨거운 길이라서가 아니다)
//
// 🔴 계정은 iteration 마다 새것이다. 로컬 판엔 AI 가 없어서 «종료» 가 끝나지 않는다 — 종료 요청은 AI 의 중단 응답을
//    받아야 세션을 닫는데(아웃박스), AI 가 없으면 세션이 IN_PROGRESS 로 남고 같은 계정의 다음 시작이 409(W005)다.
//    그래서 종료를 아예 부르지 않고, 계정 하나가 판마다 시작을 한 번만 한다. rig 이 판 사이에 남은 세션을 SQL 로 닫는다.
//
// ❌ 모사하지 않는 것: AI(② 의 비동기 gRPC 는 실패하고 서킷이 열린다 — 기준 좌표 조회는 서킷 확인 «앞» 이라 쿼리 수엔
//    영향 없음), 세션 종료·완료 경로(리포트 깊이 채점도 exerciseReferences 를 읽지만 AI 완료 응답 뒤라 이 판엔 없다),
//    실사용 분포(계정·운동 합성).
//
// ⚠️ Claude 선택(사용자 미확정, 2026-12-17) — 근거 있는 가정 피크가 아니라 «로컬 i3 한 대에서 k6·백엔드·MySQL 이 같이 돌아도
//    포화되지 않을 선» 으로 고른 값이다. 이 판은 «같은 부하에서 켬/끔 차이» 를 보는 것이라 절대 처리량을 주장하지 않는다.
//      RATE=5 iteration/초 · DUR=60s → 판당 계정 300개(+여유 10)
import http from 'k6/http';
import exec from 'k6/execution';
import { check } from 'k6';
import { Trend, Counter } from 'k6/metrics';

const BASE        = __ENV.BASE || 'http://127.0.0.1:18080';
const RATE        = Number(__ENV.RATE || '5');
const DUR         = __ENV.DUR || '60s';
const ACCOUNTS    = Number(__ENV.ACCOUNTS || '310');
const EXERCISE_ID = Number(__ENV.EXERCISE_ID || '1');
const PREFIX      = __ENV.ACCOUNT_PREFIX || 'k6cache';
const PASSWORD    = __ENV.K6_PASSWORD || 'K6load!2026';
const ADMIN_EMAIL = `${PREFIX}admin@loadtest.local`;
// MODE=prepare 는 계정만 만든다(가입·온보딩). rig 이 한 번 부르고, 판마다는 로그인만 한다.
const MODE        = __ENV.MODE || 'measure';

const T = {
  tpl:   new Trend('t_templates', true),
  start: new Trend('t_start', true),
  ref:   new Trend('t_reference', true),
};
const failed = new Counter('c_measured_failed');

export const options = MODE === 'prepare'
  ? { iterations: 1, vus: 1, setupTimeout: '900s' }
  : {
      scenarios: {
        rate: {
          executor: 'constant-arrival-rate',
          rate: RATE, timeUnit: '1s', duration: DUR,
          preAllocatedVUs: 30, maxVUs: 60,
        },
      },
      summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'],
      setupTimeout: '900s',
    };

const json = (token) => {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = `Bearer ${token}`;
  return { headers: h };
};
const login = (email) => {
  const r = http.post(`${BASE}/member/login`, JSON.stringify({ email, password: PASSWORD }), json());
  if (r.status !== 200) throw new Error(`login 실패(${email}): ${r.status} ${r.body}`);
  return r.json('accessToken');
};

export function setup() {
  if (MODE === 'prepare') {
    const emails = [ADMIN_EMAIL];
    for (let i = 1; i <= ACCOUNTS; i++) emails.push(`${PREFIX}${i}@loadtest.local`);
    for (const email of emails) {
      http.post(`${BASE}/member/signup`, JSON.stringify({
        username: email.split('@')[0], email, password: PASSWORD, sex: 'MALE', birthDate: '2000-01-01', role: 'USER',
      }), json());
      const token = login(email);
      const or = http.patch(`${BASE}/member/onboarding/${email}`,
                            JSON.stringify({ preferredUrl: 'https://www.youtube.com/watch?v=k6cacherig' }), json(token));
      if (or.status !== 200) throw new Error(`onboarding 실패(${email}): ${or.status} ${or.body}`);
    }
    return {};
  }
  const tokens = [];
  for (let i = 1; i <= ACCOUNTS; i++) tokens.push(login(`${PREFIX}${i}@loadtest.local`));
  return { tokens, admin: login(ADMIN_EMAIL) };
}

export default function (data) {
  if (MODE === 'prepare') return;
  const n = exec.scenario.iterationInTest;
  if (n >= data.tokens.length) { failed.add(1); return; }   // 계정 모자람 — 판이 RATE×DUR 보다 길었다
  const opt = json(data.tokens[n]);

  let res = http.get(`${BASE}/exercises/${EXERCISE_ID}/feedback-templates`, opt);
  T.tpl.add(res.timings.duration);
  if (!check(res, { 'templates 200': (r) => r.status === 200 })) failed.add(1);

  res = http.post(`${BASE}/exercises/sessions`, JSON.stringify({ exerciseId: EXERCISE_ID }), opt);
  T.start.add(res.timings.duration);
  if (!check(res, { 'start 2xx': (r) => r.status >= 200 && r.status < 300 })) failed.add(1);   // 202 다

  res = http.get(`${BASE}/admin/exercises/${EXERCISE_ID}/reference`, json(data.admin));
  T.ref.add(res.timings.duration);
  if (!check(res, { 'reference 200': (r) => r.status === 200 })) failed.add(1);
}

export function handleSummary(data) {
  if (MODE === 'prepare') return { stdout: 'PREPARED\n' };
  const v = (n, k) => (data.metrics[n] && data.metrics[n].values[k] !== undefined
                         ? Number(data.metrics[n].values[k]).toFixed(2) : 'NA');
  const row = [__ENV.ARM || 'NA', __ENV.BLOCK || 'NA',
    v('t_templates', 'p(50)'), v('t_templates', 'p(95)'), v('t_templates', 'p(99)'),
    v('t_start', 'p(50)'), v('t_start', 'p(95)'), v('t_start', 'p(99)'),
    v('t_reference', 'p(50)'), v('t_reference', 'p(95)'), v('t_reference', 'p(99)'),
    data.metrics.iterations ? data.metrics.iterations.values.count : 0,
    data.metrics.c_measured_failed ? data.metrics.c_measured_failed.values.count : 0].join('\t');
  return { stdout: `ROW\t${row}\n` };
}
