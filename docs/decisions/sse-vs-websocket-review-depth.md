# SSE vs WebSocket: 기술 리뷰(면접) 소재로 뭐가 나은가

작성일: 2026-08-30
상태: **분석 완료 · 참고용(하나는 확정됨)**. 이 문서는 결정이 아니라 비교입니다. 이후 사용자가 [`multiuser-realtime-sync.md`](./multiuser-realtime-sync.md)를 ✅ 채택하기로 확정해(2026-08-30), §3의 "SSE 추천"은 실제 방향과 다릅니다. 아래의 질문 수와 리스크 비교는 참고 자료로 볼 수 있습니다. ([[결정은 사용자가, Claude 는 추천만]])
배경: "SSE가 기술적으로 리뷰하기 좋은가, WebSocket이 리뷰하기 좋은가"라는 질문에 답한 내용입니다.
관련 문서: [`trainer-live-monitoring.md`](./trainer-live-monitoring.md), [`multiuser-realtime-sync.md`](./multiuser-realtime-sync.md), [`sse-capacity-deep-dive.md`](./sse-capacity-deep-dive.md), [`portfolio-benchmark.md`](./portfolio-benchmark.md)(포트폴리오에 채울 키워드와 강조할 차별점을 비교), [[feedback_tps_over_dau_justification]]

---

## 0. "리뷰하기 좋다"를 두 가지로 나눠 봅니다

- **나올 수 있는 질문의 수**: 이 기술을 썼다고 했을 때 면접관이 이어서 물을 수 있는 질문이 몇 가지인지입니다.
- **제대로 답할 수 있는 질문의 수**: 그중 직접 확인해서 "왜"까지 답할 수 있는 것이 몇 가지인지입니다.

질문이 많다고 답할 수 있는 것도 많아지지는 않습니다. 규모가 커서 다 확인하지 못하면 면접에서 **"설계상 그렇게 될 겁니다"라고** 답하게 됩니다. 이 프로젝트에서 피하려고 한 상황입니다([[feedback_tps_over_dau_justification]]: "DAU 대비 안 아프다"로 끝내지 말고 원인을 찾을 것).

---

## 1. 나올 수 있는 질문 비교

| | SSE (`trainer-live-monitoring.md`) | WebSocket (`multiuser-realtime-sync.md`) |
|---|---|---|
| 관계 형태 | 1:1 | N:N |
| 방향 | 단방향 | 양방향 |
| 질문 주제 | async dispatch·스레드 모델, 최대 연결 수가 정해지는 원인, 백프레셔 | 위 셋 + Redis Pub/Sub 순서·유실, 인스턴스 간 연결-그룹 매핑, 장애 시 그룹 전체 끊김, 재연결 백필 |
| 주제 수 | 3개([`sse-capacity-deep-dive.md`](./sse-capacity-deep-dive.md) §1) | 6개 이상 — SSE의 주제를 모두 포함하고 분산 처리 문제가 더 있음 |
| 비슷한 기존 문서 | 없음(새 종류) | `ai-sticky-routing.md`("세션이 어느 인스턴스에 사는가")와 같은 부류, 단 N:N이라 더 복잡 |

**질문 수만 보면 WebSocket이 훨씬 많습니다.** 순서 보장, 장애 복구, presence처럼 시스템 설계 면접에서 자주 나오는 "분산 시스템" 질문과 겹치기 때문입니다.

---

## 2. 질문이 많다고 "리뷰하기 좋은" 것은 아닌 이유

### 2-1. 일이 많을수록 끝까지 하기 어렵습니다

- SSE: ≈17~19h ([`trainer-live-monitoring.md`](./trainer-live-monitoring.md) §8)
- WebSocket: ≈27~35h ([`multiuser-realtime-sync.md`](./multiuser-realtime-sync.md) §7), **SSE의 약 1.5~2배**

주제가 2배이고 필요한 시간도 2배라 **주제 하나에 쓸 수 있는 시간은 같거나 WebSocket이 더 적습니다.** WebSocket은 §6에서 이미 채택을 추천하지 않았기 때문에 이 시간을 다 확보할 가능성도 SSE보다 낮습니다.

### 2-2. 채택을 추천하지 않은 이유가 면접에서도 문제가 됩니다

`multiuser-realtime-sync.md` §6에서 추천하지 않은 이유(리스크 최대·포지셔닝 불일치·기회비용)는 만들더라도 깊이 다루지 못할 이유이기도 합니다. §4(포지셔닝)에 적은 "DB 깊이 서사와 접점이 거의 없음"도 문제입니다. WebSocket을 깊게 다뤄도 **이 프로젝트의 중심인 DB 포트폴리오 이야기로 이어 가기 어렵습니다.**

### 2-3. 다 확인하지 못했을 때의 결과가 다릅니다

- SSE: "async dispatch를 확인은 안 했다" 정도로, 주제 3개 중 1~2개에 답하지 못합니다.
- WebSocket: Redis pub/sub 순서·유실, 인스턴스 장애 복구처럼 **면접관이 시스템 설계에서 가장 먼저 묻는 것**에 답하지 못합니다. 주제가 많은 만큼 답하지 못하는 부분도 눈에 띕니다.

---

## 3. 결론 (추천, 미확정)

**SSE를 추천합니다.** 질문 수가 아니라 **"제대로 답할 수 있을 만큼 끝까지 확인할 가능성"을** 기준으로 골랐습니다.

- SSE: 주제 3개, 17~19h, 이미 §7에서 2순위로 추천했고 DB 포트폴리오와도 크게 어긋나지 않습니다([`trainer-live-monitoring.md`](./trainer-live-monitoring.md) §5) → 3개를 모두 깊이 확인할 가능성이 높습니다
- WebSocket: 주제 6개 이상, 27~35h, 채택을 추천하지 않았고 DB 포트폴리오와 거의 이어지지 않습니다 → 다 확인하지 못할 가능성이 높고, 그러면 다른 경험과 이어 말하기도 어렵습니다

**면접에서는 얕게 아는 주제 5~6개보다 깊게 아는 주제 3개가 낫습니다.** 이 프로젝트에서 projection과 실재/잠재 분류를 다룰 때와 같은 생각입니다("문제를 가진 게 아니라 측정한 것", [`db-deep-dive.md`](../portfolio/db-deep-dive.md) §0.3).

> 🔴 이 결론은 추천이며 결정이 아닙니다. SSE와 WebSocket 모두 기능을 채택할지 정하지 않았으므로, 하나를 깊이 다룬다면 무엇을 먼저 할지만 비교한 것입니다.

---

## 4. 참고: WebSocket을 한다면 꼭 확인할 것

§3의 결론(SSE 추천)은 바뀌지 않습니다. 나중에 WebSocket을 하기로 할 때를 위해, 주제 6개 중 **면접에서 먼저 물을 가능성이 높은 것**만 순서대로 적습니다.

1. Redis Pub/Sub 순서·유실: 분산 시스템 질문에서 가장 먼저 나오는 주제
2. 인스턴스 장애 시 그룹 전체 끊김: N:N이라 SSE(1:1)보다 영향을 받는 사람이 많음
3. 재연결 백필: 끊긴 동안 놓친 이벤트를 처리하지 않으면 바로 드러남

나머지(연결-그룹 매핑, 메시지 중복 처리)는 위 셋을 확인하면서 함께 보게 될 가능성이 높습니다.
