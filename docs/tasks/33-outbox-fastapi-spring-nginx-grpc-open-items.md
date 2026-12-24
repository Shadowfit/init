# outbox·FastAPI·Spring·nginx·gRPC: 아직 정하지 않았거나 남은 일

작성일: 2026-08-26

상태: **새로 분석한 문서가 아니라 목록입니다.** 여러 문서에 흩어진 남은 일을 다섯 구성 요소별로 모았습니다. 자세한 분석과 장단점은 링크한 원문에 있습니다.

대상: 2026-08-26 대화에서 outbox, FastAPI, Spring, nginx, gRPC에 대해 각각 "더 고려할 부분"을 물어 나온 항목

관련 문서: [`../decisions/architecture-review-2026-08-11.md`](../decisions/architecture-review-2026-08-11.md), [`../decisions/outbox-reliable-messaging.md`](../decisions/outbox-reliable-messaging.md), [`../decisions/reverse-proxy-and-tls.md`](../decisions/reverse-proxy-and-tls.md), [`../decisions/ai-sticky-routing.md`](../decisions/ai-sticky-routing.md), [`../decisions/ai-channel-pool-hardening.md`](../decisions/ai-channel-pool-hardening.md), [`./32-deferred-items.md`](./32-deferred-items.md), [`./31-production-readiness-plan.md`](./31-production-readiness-plan.md)

---

## 0. 요약

**할 일 목록이 아니라 «2026-08-26에 무엇이 남아 있었는지» 정리한 문서입니다.** 다섯 구성 요소를 따로 살펴봤지만
대부분의 원인은 하나였습니다. **AI 서버(FastAPI)가 세션 상태를 프로세스 메모리에 보관한다는 점**입니다
([`architecture-review-2026-08-11.md §1`](../decisions/architecture-review-2026-08-11.md)).
outbox의 한계, Spring이 AI 서버 한 대만 가정하는 것, gRPC 채널이 끊긴 세션 문제, nginx가 세션을 같은 워커로 보내야 하는
이유가 모두 여기서 나왔습니다.

🔄 **세션 상태를 어디에 둘지는 2026-08-26에 D1(현재 방식 유지)로 결정했습니다**
([`ai-backend-coupling.md §7·§11`](../decisions/ai-backend-coupling.md)). "미정"이 아니라
"바꾸지 않기로 정한 것"입니다. 다시 검토할 기준인 AI 서버 재시작 빈도를 배포 전에는 잴 수 없기 때문입니다. 따라서
아래 outbox와 gRPC 항목은 결정을 기다리는 것이 아니라 **D1을 유지하는 동안에는 필요하지 않은 일**입니다.

각 항목은 이미 다른 문서에서 분석했으므로 **여기서 새로 판단하지 않습니다.** 우선순위와 시작 여부도
적지 않습니다([[feedback_no_arbitrary_threshold_values]]: 근거 없이 순위를 정하지 않음, [[feedback_user_decides_not_claude]]: 결정은 사용자가 함).

---

## 1. outbox

| 항목 | 상태 | 설명 |
|---|---|---|
| 지연 p99 분포 | 측정 안 함 | 한 건씩만 측정했고 분포는 확인하지 않았습니다 |
| 중복 메시지 처리 확인 | 측정 안 함 | 코드에서는 중복을 처리하지만, 일부러 2번 보내 1번만 반영되는지 직접 확인하지는 않았습니다 |
| 여러 건이 쌓이거나 발행기가 여러 개일 때의 동작 | 측정 안 함 | 지금까지 모두 단일 세션으로 측정했습니다 |
| T3: 인스턴스가 여러 개일 때 스케줄러 3개(`SessionTimeoutScheduler`·`PoseDataPartitionScheduler`·`JwtBlacklist`)의 중복 실행 | 별도 작업, 시작 전 | ShedLock 의존성이 필요해 outbox의 SKIP LOCKED와는 다른 작업입니다 |

자세한 내용: [`outbox-reliable-messaging.md §6-5`](../decisions/outbox-reliable-messaging.md), §4-3.

---

## 2. FastAPI (ai-server)

| 항목 | 상태 | 설명 |
|---|---|---|
| 세션 상태를 프로세스 메모리에 보관(재시작하면 결과 유실, 무중단 배포와 스케일아웃 불가, 검출기가 세션이 아닌 스레드에 연결됨) | 🔄 **결정 완료. D1(현재 방식 유지) 재확인(2026-08-26)** | `session_state.py`(만료 시간과 영구 저장 없음). [`ai-backend-coupling.md §7·§11`](../decisions/ai-backend-coupling.md) 참고. 보통은 Redis 같은 외부 저장소로 옮깁니다(D2). 하지만 배포한 서버가 없어 재검토 기준인 AI 서버 재시작 빈도를 잴 수 없고, 동시 사용자도 문제가 되지 않습니다(156세션 측정, N=5 대비 20배 여유). 재부착 기능(A+B)만으로도 적은 비용으로 대부분의 문제를 해결합니다. 배포 후 AI 서버 재시작 빈도를 측정하면 다시 검토합니다 |
| base64 프레임을 HTTP POST로 보내는 비용 | 측정 안 함 | `exercise.tsx:160`. 스트리밍이 더 어울리는 부분이지만 측정한 적이 없습니다 |
| CORS `allow_credentials`와 와일드카드 오리진을 함께 사용 | ✅ 2026-08-26 수정 완료 | 다시 볼 필요 없음 |
| `/docs`·`/redoc`·`/openapi.json`이 모든 환경에서 열림 | ✅ 2026-08-26 수정 완료(`DEBUG` 플래그 연결) | 다시 볼 필요 없음 |
| `POST /pose` `image` 필드 크기 제한 없음 | ✅ 2026-08-26 수정 완료(`max_length=20_000_000`, 최소한의 제한) | 다시 볼 필요 없음 |

자세한 내용: [`architecture-review-2026-08-11.md §1`](../decisions/architecture-review-2026-08-11.md) 결함 ①·⑦·⑩·⑪·⑫.

---

## 3. Spring

| 항목 | 상태 | 설명 |
|---|---|---|
| outbox가 gRPC 대상을 하나로 가정 → AI 서버를 여러 대로 늘리면 어디로 보낼지 정할 수 없음 | 미확정 | [`ai-sticky-routing.md §8`](../decisions/ai-sticky-routing.md)(㉮·㉯·㉰ 모두 미정) |
| `application-prod.yml` 없음. dev와 prod가 사실상 같은 설정 | 🔶 **오래된 내용이었습니다.** 파일은 2026-08-22에 만들었습니다(`forward-headers-strategy` 포함, [`reverse-proxy-and-tls.md §8-2`](../decisions/reverse-proxy-and-tls.md)). dev 전용 프로파일 분리는 그 문서에도 **시작 전**으로 적혀 있습니다. compose, CD, 확인 절차를 함께 고쳐야 하는 별도 작업입니다 | `backend/src/main/resources/application-prod.yml` |
| P3 입장 제한(admission control): AI 서버가 감당할 수 없을 때 세션 시작을 거절하는 기능 없음 | **기준값을 정할 근거는 생겼습니다.** 여유를 얼마나 둘지는 정해야 합니다 | [`32-deferred-items.md P3`](./32-deferred-items.md). 물리 코어당 최대 16.4세션으로 측정했습니다. HTTP, 디코딩, GIL로 생기는 손실을 고려한 여유값과 거절 방식(즉시 거절/대기열/저품질 모드)은 설계하지 않았습니다 |
| 6565(Spring gRPC) 포트를 호스트에 열어 둔 이유를 모름 | ✅ 2026-08-26 확인하고 수정 완료 | `loadtest/ghz/*` 부하 테스트가 호스트에서 직접 호출하기 위한 것입니다(dev 전용). `docker-compose.prod.yml`에서는 필요하지 않아 지우고 dev에는 남겼습니다. [`reverse-proxy-and-tls.md §1-1`](../decisions/reverse-proxy-and-tls.md) |

---

## 4. nginx

| 항목 | 상태 | 설명 |
|---|---|---|
| 외부 요청을 받는 리버스 프록시와 TLS 종료 | **미정.** 5개 방법(nginx+certbot / Caddy / ALB / Cloudflare Tunnel / 앱 자체 TLS)을 비교만 했습니다 | [`reverse-proxy-and-tls.md §2`](../decisions/reverse-proxy-and-tls.md) |
| 릴리스 빌드에서 앱이 AI 서버(8000)를 직접 호출할 때 HTTPS를 쓰는 코드가 없음 | 🔴 **TLS 방식보다 먼저 해결해야 함** | `aiService.ts:17`에 http가 고정돼 있고 `app.json`에 cleartext 예외도 없습니다. iOS ATS와 Android(API 28+)는 평문 HTTP를 막습니다 |
| 배포한 서버가 없어 `docker-compose.prod.yml`을 실제 서버에서 확인한 적 없음 | 시작 전 | 항상 켜 두는 EC2 인스턴스가 없습니다. HTTPS, CORS, rate limit 점검 항목이 모두 TODO입니다 |
| 지금 쓰는 nginx는 `nginx-ai`(세션을 같은 AI 워커로 보내는 라우팅) 하나뿐 | 이미 동작 중. 위 항목과 별개 | `nginx-ai/default.conf`. `X-AI-Worker` 헤더로 정적 map을 찾습니다. 리버스 프록시나 TLS와는 관계없습니다 |

---

## 5. gRPC

| 항목 | 상태 | 설명 |
|---|---|---|
| 채널 풀의 채널이 연결된 AI 프로세스가 죽으면 그 채널을 쓰던 세션이 진행되지 못함 | **미정** | [`ai-channel-pool-hardening.md`](../decisions/ai-channel-pool-hardening.md)(2026-08-26 작성, `ReattachAnalysis`를 다시 쓰는 방식으로 분석 중) |
| **서버**를 여러 대로 늘리려면 스티키 라우팅, 세션과 인스턴스 연결, 장애 시 재배치를 함께 정해야 함 | **미정** | [`ai-sticky-routing.md §8`](../decisions/ai-sticky-routing.md). ㉮ 엔드포인트 전달 방식, ㉯ 연결 정보를 저장할 곳, ㉰ 장애 시 재배치 모두 확정하지 않았습니다 |
| 지금 필요한지도 확정하지 않음 | 참고 | DAU 1,000, 최대 67세션이라고 가정하면 "서버 1대의 사양을 높여(1.30배) 현재 구조로 감당할 수 있다"는 계산이 나왔습니다. 서버 수를 늘릴 이유가 아직 없습니다. [`architecture-review-2026-08-11.md §5`](../decisions/architecture-review-2026-08-11.md) |

---

## 6. 순서가 정해진 것

```
FastAPI 세션 상태 소유권 모델 — D1(현상 유지)로 결정됨 (2026-08-26)
  ├─▶ outbox 가 "단일 대상"을 벗어날 필요 자체가 D1 유지 동안은 안 생김 (Spring §3-1행)
  ├─▶ gRPC 채널 고아 문제의 근본 해법(다중 AI 인스턴스)도 같은 이유로 보류 (§5-1행)
  └─▶ ai-sticky-routing §8 전체가 이 모델이 바뀔 때만 실제 착수 대상이 됨

nginx TLS 선택
  ├─▶ 배포 호스트 확보가 선행 조건 (§4-3행)
  └─▶ 프론트 AI 직결 HTTPS 분기 부재가 TLS 선택보다 먼저 걸림 (§4-2행)

Spring P3 입장 제한
  └─▶ 안전계수만 남음. P1(재측정) 은 이미 끝났고 임의값 근거 문제는 풀림 (§3-2행)
```

---

## 결정 기록

- 2026-08-26(추가): §2 FastAPI 행, §0, §6을 갱신했습니다. 여러 항목의 원인이던 "세션 상태를 어디에 둘지(미정)"를
  [`ai-backend-coupling.md §7·§11`](../decisions/ai-backend-coupling.md)에서
  **D1(현재 방식 유지)로 결정**했습니다. 여기서 새로 판단한 것이 아니라 그 문서의 결정을
  옮겼습니다. §0의 원칙("여기서 새로 판단하지 않습니다")을 따랐습니다. 이런 문제는 보통 Redis 같은 외부 저장소(D2)로
  해결하지만, 이 프로젝트에서는 D1을 골랐습니다. 배포 전이라 재검토 기준인 AI 서버 재시작 빈도를 잴 수 없고,
  동시 사용자도 문제가 되지 않으며, 재부착 기능으로 이미 대부분의 문제를 해결하기 때문입니다. "일반적으로는 Redis가 맞지만
  이 프로젝트에는 아직 그 선택을 뒷받침할 측정값이 없다"는 뜻입니다.
- 2026-08-26: 작성. 2026-08-26 대화(outbox, FastAPI, Spring, nginx, gRPC를 각각 질문)에서 나온 남은 일을
  다섯 구성 요소별로 모았습니다. 분석과 장단점은 새로 쓰지 않고 원문을 링크했습니다. 새로 결정한 것은 없고,
  작업 순서와 선택은 미정으로 남겼습니다.
