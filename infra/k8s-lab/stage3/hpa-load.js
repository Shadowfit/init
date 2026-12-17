// HPA 실습용 부하 — 피드백 템플릿 조회(가볍고 캐시되는 읽기)를 Service(NodePort)로 일정 속도로 보낸다.
//   TOKEN=... k6 run infra/k8s-lab/stage3/hpa-load.js
// ⚠️ Claude 선택(사용자 미확정, 2026-12-17): 초당 120건·4분 — 이 PC 에서 백엔드 CPU 가 목표(150m)를 넘기는 수준으로 골랐다.
import http from 'k6/http';
import { check } from 'k6';
export const options = {
  scenarios: { load: { executor: 'constant-arrival-rate', rate: Number(__ENV.RATE || 120), timeUnit: '1s',
                       duration: __ENV.DUR || '4m', preAllocatedVUs: 40, maxVUs: 120 } },
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'max'],
};
const H = { headers: { Authorization: `Bearer ${__ENV.TOKEN}` } };
export default function () {
  const r = http.get('http://127.0.0.1:30080/exercises/1/feedback-templates', H);
  check(r, { '200': (x) => x.status === 200 });
}
