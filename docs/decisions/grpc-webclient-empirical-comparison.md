# gRPC vs WebClient 실측 비교: 착수 여부

> 📌 **코드는 main에 없다 (2026-11-20).** 이 문서·결과가 가리키는 구현(`AiAnalysisClient` 인터페이스·`GrpcAiAnalysisClient`·`WebClientAiAnalysisClient`, AI 서버의 `/api/v1/internal/analysis/*` REST 미러)과 측정 스크립트(k6·ghz·`measure_*.sh`)는 브랜치 `feat/grpc-webclient-ab` 에만 있습니다(PR #709가 열렸다가 닫혔습니다). **채택이 정해지지 않았고** main은 그 뒤로 `ExerciseAnalysisService`를 많이 바꿔 충돌이 크기 때문에, 문서와 결과만 옮겼습니다. 재측정이 필요하면 그 브랜치에서 시작해 최신 main에 다시 적용해야 합니다.

> **2026-12-26 기준 안내** (코드로 확인했고 새로 측정하지는 않았습니다. 본문은 2026-09-08~10에 쓴 기록입니다)
>
> - **지금 쓰는 방식은 gRPC입니다**: WebClient 구현은 main에 없고, 비교용 PR #709는 2026-11-20에 병합하지 않고 닫았습니다. §11-4의 선택은 이 문서에 아직 결정으로 적힌 것이 없습니다.
> - **RPC 수**: 본문은 7개라고 했지만 지금은 `SaveRejectedAttempt`(AI → Spring)가 추가돼 8개입니다. proto 파일은 저장소 루트의 `proto/exercise.proto`로 옮겼습니다.
> - **채널 코드**: 본문에서 `ExerciseAnalysisService`에 있다고 한 gRPC 채널 풀은 `AiChannelPool`로 분리됐습니다.
> - **인증**: §8.2의 `AI_PUBLIC_TOKEN`은 없앴습니다. 앱 요청은 세션 nonce로 확인합니다([`ai-auth-token-flow.md`](./ai-auth-token-flow.md)).

작성일: 2026-09-08
최종 갱신: 2026-09-10 (§9 착수 현황 + §9.4 전체 실행 + §10 1차 실측 + **§11 세 라운드 정리**)
상태: **세 라운드 완료(EC2) · 채택은 [ADR-0015](../adr/0015-replace-grpc-with-restclient.md)에서 HTTP로 결정(2026-12-30)** 했다가 [ADR-0016](../adr/0016-restore-grpc-between-spring-and-ai.md)에서 gRPC로 되돌림(2027-01-01) — 현재 상태는 [§11 정리](#11-정리-세-라운드가-답한-것과-남은-것-2026-09-10). (결정 ✅ 는 사용자 확인 후)
관련 문서: [`./grpc-vs-webclient.md`](./grpc-vs-webclient.md)(먼저 쓴 분석 — 이 문서는 그다음) ·
[`./ai-sticky-routing-probe.md`](./ai-sticky-routing-probe.md)(같은 방법을 쓴 예 — 정적 vs 해시 라우팅을
같은 측정 스크립트로 실측 비교) · `docs/tasks/24-semester2-plan.md`(BE-07/08, 이 작업과 일정이 겹치는, 이미
계획된 항목) · `project_portfolio_benchmark.md`(memory) · `feedback_decision_doc.md`(memory)

---

## 1. 배경

`grpc-vs-webclient.md`가 "① 현행 유지"를 추천한 뒤, 대화하며 그 근거를 하나씩 다시 확인했습니다:

1. **스키마 계약** — 이 프로젝트 히스토리에서 언어 간 불일치를 실제로 막아준 사례를 찾지 못했습니다.
   오히려 반대 사례(`39c07e10`, #288)가 있습니다. proto3가 "미설정"과 "진짜 0"을 구분 못 해
   `occurred_at`이 1970-01-01로 저장되는 버그가 났고, gRPC 계약으로는 막지 못했습니다.
2. **확장성** — 원 근거가 아니었습니다. 오히려 AI 서버를 프로세스 3개로 확장할 때 gRPC 채널 고정
   버그가 났습니다.
3. **나중에 스트리밍을 쓸 수 있다** — WebClient도 `Flux`/SSE로 서버 push 스트리밍이 됩니다(spring-webflux
   내장, 별도 의존성 불필요). gRPC에만 있는 이점은 duplex(양방향 동시) 스트리밍뿐인데 지금은
   필요한 곳이 없습니다.
4. **"이진화라 빠르다"** — 🔴 **2026-09-10 실측으로 이 근거가 맞지 않음을 확인했습니다.** 3차 라운드
   ([`transport-cost-breakdown`](./grpc-webclient-transport-cost-breakdown.md) ·
   [결과](../../loadtest/results/transport-breakdown-aws-2026-09-10/README.md))가 차이를 뺄셈으로
   나눴더니, **279바이트짜리 요청에서도 1.7ms 차이**가 나고 그 대부분이 **크기와 무관한 시간**입니다.
   즉 두 조건에 차이가 나는 이유는 직렬화 형식이 아니라 **클라이언트 구조**(블로킹 브리지)입니다 —
   「이진화라 빠르다」는 gRPC를 쓸 이유가 되지 못합니다. 처음 도입한 계기가 지도교수의 이 조언이었다는 것도 이번에 확인했습니다.
   일반론으로는 맞는 말이지만(protobuf가 JSON보다 작고 파싱도 빠름), 이 프로젝트의 gRPC 경로는
   세션당 몇 번 안 되는 저빈도 unary 호출이라 이 규모에서는 체감되지 않습니다(`grpc-vs-webclient.md`
   §2가 이미 확인한 바).

이 재검증 과정에서 **새로운 근거**가 하나 나왔습니다. §3 참고. 사용자가 "그럼 WebClient 어댑터를
하나 더 만들어서 시연은 gRPC, 포트폴리오는 WebClient로 나눠 쓰면 어떤가"를 제안했으나, 이건 (a) 8개가
아니라 7개뿐인 RPC를 영구히 두 벌 유지해야 하는 비용과 (b) "실제로 안 쓰는 코드를 이력서용으로만
짰다"고 보일 위험 때문에 하지 않기로 했습니다. 대신 **실측 비교**(둘 다 구현해서 같은 측정 스크립트로 재고,
데이터로 하나를 고른 뒤 다른 하나는 지운다)로 정했습니다. `ai-sticky-routing-probe.md`에서
이미 쓴 방법과 같습니다.

---

## 2. 이번 라운드에서 새로 확인한 것: 라우팅 중복

코드를 직접 확인한 결과, 이 시스템에는 **"어느 AI 프로세스로 보낼까"를 정하는 라우팅이 이미
두 개** 있습니다:

- **REST 경로** (`nginx-ai/default.conf:15-25`) — 프론트→AI 직결(`/pose`)은 Spring이 세션 시작
  응답으로 알려준 `X-AI-Worker` 헤더를 nginx `map` 디렉티브로 그대로 포트(8000/8001/8002)에
  연결합니다. 표준적인 방법이고, 버그가 난 적이 없습니다.
- **gRPC 경로** (`ExerciseAnalysisService.java:74-110`) — Spring의 gRPC 채널은 **nginx를 아예
  거치지 않고** AI 서버에 직결합니다. 그래서 `ManagedChannel` 풀 + `session_id % 3` 라우팅을
  직접 구현했고, 코드 주석에 실제 버그가 남아 있습니다. "채널 인덱스와 포트(8585/8586/8587)를
  잘못 짝지어 세션 6개가 전부 워커 0으로 몰렸습니다(pid=7 6/6)."

즉 같은 문제를 REST 쪽은 검증된 nginx 설정으로, gRPC 쪽은 직접 구현한 Java 코드로 해결합니다.
버그는 gRPC 쪽에서만 났습니다. WebClient로 갔다면 Spring의 gRPC 전용 채널 풀 코드
(`ExerciseAnalysisService.java:88-95`, `aiChannelPool`/`aiAsyncStubPool`/`aiBlockingStubPool`)
가 필요 없었을 것입니다. 이미 검증된 nginx 라우팅을 그대로 쓰면 되기 때문입니다.

> 🟢 **2026-09-10 보강**: 3차 라운드가 그 「검증된 라우팅을 재사용하는 비용」을 직접 쟀습니다.
> **0.01~0.88ms**(1차의 독립 측정 0.1~0.8ms와 일치). 즉 nginx를 거치는 비용은 작고,
> WebClient가 느린 이유도 홉이 아닙니다. 이 절의 근거는 **그대로 유효합니다.**

**단, 이 근거는 한 방향에만 해당합니다.** 채널 고정 문제는 **Spring → AI(요청을 보내는 쪽)에서만**
생깁니다. AI가 프로세스 3개라 "어느 프로세스로 보낼까"를 골라야 하는 쪽에서만 문제가 됩니다.
**AI → Spring(콜백)** 방향은 Spring이 단일 인스턴스라 이 문제가 없습니다. §4에서 RPC
범위에 반영합니다.

---

## 3. 현재 자원 (실측 근거)

- **RPC는 7개**(`backend/src/main/proto/exercise.proto:14-34`) — `grpc-vs-webclient.md` §2가
  "8개"라고 적은 건 오류였습니다(이번에 확인·정정).
  - **Spring → AI (요청, 4개)**: `ExtractReferenceData`, `StartAnalysis`, `ReattachAnalysis`,
    `StopAnalysis` — §2의 라우팅 중복이 해당하는 쪽.
  - **AI → Spring (콜백, 3개)**: `SavePoseDataBatch`, `CompleteAnalysis`, `ReportFeedbackBatch`
    (`ExerciseGrpcService.java`가 서버 구현) — 라우팅 문제가 없는 쪽. 이 3개를 REST로 바꿔도
    "라우팅 재사용" 이득은 없습니다. 프로토콜 비교(직렬화·개발 편의)만 남습니다.
- **기존 gRPC 부하테스트 측정 스크립트 존재**: `loadtest/measure_grpc_single_request_latency.sh`(ghz 기반),
  `ai-sticky-routing-probe.md`의 방법론(정적 vs 해시 실측 비교) — WebClient 쪽 대응 스크립트만
  새로 짜면 같은 방법으로 비교할 수 있습니다.
- **기회비용**: 현재 브랜치(`feat/be07-pattern-analysis-skeleton`)가 이미 BE-07(패턴 분석,
  6h 계획)을 진행 중이고, BE-08(추천, 4h)이 이어집니다(`24-semester2-plan.md` Week 7-8).
  이 실측 비교 작업은 이 둘과 일정이 겹칩니다.

---

## 4. 선택지

| # | 선택지 | 범위 | 한 줄 |
|---|---|---|---|
| ① | **착수 안 함** | — | `grpc-vs-webclient.md`의 "① 현행 유지"를 그대로 따릅니다. §2의 라우팅 중복 발견은 그 문서 §5(추천 이유) 갱신에만 반영 |
| ② | **전체 실측 비교** | RPC 7개 전부 | Spring·FastAPI 양쪽에 REST 엔드포인트 7쌍 + WebClient/httpx 클라이언트 추가, 같은 측정 스크립트로 gRPC와 나란히 재고 하나를 채택 |
| ③ | **좁은 실측 비교** | Spring→AI 4개만 | §2의 라우팅 재사용이 실제로 해당하는 4개(요청 방향)만 REST화해서 비교. 콜백 3개는 그대로 둠 |
| ④ | **문서만 갱신** | — | 코드 변경 없이 §2의 라우팅 중복 발견을 `grpc-vs-webclient.md`에 반영만 하고, "이 비용을 알고 유지한다"는 각주로 남김 |

---

## 5. 트레이드오프

| 선택지 | 장점 | 단점 | 비용 |
|---|---|---|---|
| ① 착수 안 함 | 비용 0, 지금 일정(BE-07/08)에 영향 없음 | §2의 구체적 발견(라우팅 중복)이 실측 없이 주장으로만 남음 | 0 |
| ② 전체 실측 | 7개 전부 비교하면 "모두 검증했다"고 말할 수 있음 | 콜백 3개는 애초에 라우팅 이득이 없어(§2) 비교해도 "차이 없음"이 나올 가능성이 큼 — 작업의 절반이 결론에 도움이 되지 않음. BE-07/08과 일정이 겹침 | 큼 — 7쌍 엔드포인트(Java+Python) + 부하테스트 측정 스크립트 확장 + 재검증 |
| ③ 좁은 실측 | §2에서 말한 것(요청 방향 라우팅 재사용)만 확인 — 작업량에 비해 결론이 분명함 | 콜백 경로(3개)는 여전히 gRPC로 남아 "완전 전환"은 아님 — 하이브리드 상태가 계속될 수 있음(전에 §3에서 비추천한 "③ 하이브리드"와 비슷함, 다만 이번엔 "잠정"이 아니라 "이 4개만 처음부터 이유가 있어 REST, 나머지 3개는 이유가 없어 유지"라는 게 다름) | 중간 — 4쌍 엔드포인트 + 측정 스크립트 확장 |
| ④ 문서만 | 비용 거의 0, §2 발견을 잃지 않고 기록에 남김 | 실측 없이 "라우팅 재사용하면 더 나을 것"이라는 주장으로 남음 — 포트폴리오에 "실측했다"고 쓸 수 없음 | 아주 작음 — 문서 편집 |

---

## 6. 추천

**④(문서만 갱신)를 우선 추천하고, 시간 여유가 실제로 생기면 ③(좁은 실측)을 다음 단계로 추천합니다.
②(전체 실측)는 비추천합니다.**

이유:
- ②는 콜백 3개(§4 후자 그룹)에 대해서는 "라우팅 재사용"이 해당하지 않으므로(§2 마지막
  단락), 그 3개를 REST로 바꿔서 재는 건 "차이 없음"이 나올 것을 알면서 하는 실측에 가깝습니다
  (`feedback_measure_design_needs_repeats.md`에 적은 것과는 다른 경우지만, 결론이 보이는 실험에
  시간을 쓴다는 점은 같습니다).
- ③은 §2가 실제로 발견한 것(요청 방향 라우팅 중복 + 그중 하나에서만 버그 이력)을 확인하는
  실측이라 작업량에 비해 결론이 분명합니다. "라우팅을 재사용하면 정말 처리량 손해가 없는가"를
  `ai-sticky-routing-probe.md`와 같은 측정 스크립트로 확인할 수 있습니다.
- 다만 지금 이 순간은 BE-07이 진행 중이고 BE-08이 뒤따르는 시점(§3)이라, ③도 지금 하기에는
  비용이 큽니다. 그래서 먼저 ④만 하고, ③은 BE-07/08이 끝난 뒤 여유가 있을 때 다시 논의하는
  걸 권합니다.

---

## 7. 미결 질문

- ③을 실제로 착수한다면 시점을 언제로 볼지 — BE-07/08 완료 후인지, 2학기 계획(`24-semester2-plan.md`)
  전체가 끝난 뒤인지.
- ③의 결과가 "REST가 더 낫다"로 나오면, 이미 검증된 gRPC 4개 요청 RPC를 실제로 지울지 —
  아니면 결과만 포트폴리오에 쓰고 프로덕션 코드는 유지할지(이 경우 §1에서 기각한 "이력서용
  코드" 리스크가 다시 생기므로, 결과가 나오면 반드시 하나로 정리해야 합니다).

---

## 8. 구체 설계: ③ 착수 시 쓸 스펙 (2026-09-08 추가, 착수는 아직 아님)

BE-07/08 이후 ③을 실제로 시작할 때 바로 쓸 수 있도록 설계만 미리 정해 둡니다. **코드는 아직
없습니다.** §6의 순서(④ 먼저, ③은 여유 생기면)는 안 바뀝니다.

### 8.1 스코프: 4개 RPC → REST 엔드포인트

`exercise.proto`(7개 RPC 확인, §3)의 요청 방향 4개만 대상:

| gRPC RPC | 요청 메시지 | 제안 REST 엔드포인트 |
|---|---|---|
| `ExtractReferenceData` | `ExtractRequest`(exercise_id, youtube_url, extracted_poses[]) | `POST /internal/reference/extract` |
| `StartAnalysis` | `AnalyzeRequest`(exercise_id, session_id, reference_source, reference_poses[], persona, session_nonce) | `POST /internal/sessions/start` |
| `ReattachAnalysis` | `ReattachRequest`(exercise_id, session_id, reference_poses[], persona, initial_rep_count, elapsed_sec, session_nonce) | `POST /internal/sessions/{session_id}/reattach` |
| `StopAnalysis` | `StopRequest`(session_id) | `POST /internal/sessions/{session_id}/stop` |

응답 메시지(`ExtractResponse`/`AnalyzeResponse`/`ReattachResponse`/`StopResponse`)와 공용 메시지
`PoseDataRequest`는 그대로 Pydantic 모델로 1:1 대응시킵니다. 새 필드를 추가하지 않습니다(순수
프로토콜 비교가 목적이라, 계약을 동시에 바꾸면 무엇 때문에 결과가 달라졌는지 알 수 없습니다).

### 8.2 인증: 🔴 지금 구조에 그대로 추가하면 안 됩니다

`ai-server/app/middleware/auth.py`는 **모든 HTTP 요청**(공개 경로 제외)에
`Authorization: Bearer <AI_PUBLIC_TOKEN>`을 요구합니다. 이 토큰은 **앱 번들에 들어가 배포되는
값**입니다(`config.py:56` 주석, 이슈 #134). 반면 이 4개 RPC는 지금 gRPC `AuthInterceptor`가
**`INTERNAL_API_TOKEN`**(서버 밖으로 안 나가는 값)로 지킵니다. `config.py:178-183`엔 두 값이
같으면 기동을 거부하는 검사도 있습니다(#230). 앱 번들에서 꺼낸 토큰으로 내부
RPC를 부를 수 없게 하는 것이 이 프로젝트의 규칙입니다.

**그래서 새 REST 엔드포인트를 그냥 `InternalAuthMiddleware` 아래 두면 안 됩니다.** 그러면
`AI_PUBLIC_TOKEN`(추출 가능)만으로 세션 시작·재부착까지 부를 수 있어 #134에서 막은 문제가
다시 생깁니다. 두 방향 중 하나를 골라야 하고, 이건 **사용자 확인이 필요한 설계 선택**입니다:

- (a) `PUBLIC_PATHS`처럼 이 4개 경로를 미들웨어에서 예외 처리하고, 별도로 `X-Internal-Token`
  헤더 + `INTERNAL_API_TOKEN` 대조를 추가합니다(Spring 쪽 `/internal/exercises/pose-data`가 이미
  쓰는 방식과 같습니다). 기존 보안 경계를 그대로 유지 — 권장.
- (b) 그냥 `AI_PUBLIC_TOKEN`을 재사용합니다. 구현은 가장 쉽지만 #134에서 고친 문제를 이 4개
  RPC에서만 되돌리는 셈이라, 착수 시점에 반드시 사용자에게 다시 확인받아야 합니다.

### 8.3 라우팅: 이 실험의 실제 목적

Spring이 계산하는 `routingKey`(`ExerciseAnalysisService.java:160`의 `session_id % 3`과 같은
값)를 WebClient 요청에 `X-AI-Worker` 헤더로 넣어 `ai-nginx`(`nginx-ai/default.conf:15-25`)를
거치게 합니다. 대상은 nginx가 이미 듣는 8000 포트 — gRPC 전용 8585-8587이나 Spring의 수동
`ManagedChannel` 풀은 이 경로에 없습니다.

### 8.4 Java 쪽 인터페이스

```java
public interface AiAnalysisClient {
    ExtractResult extractReferenceData(...);
    AnalyzeResult startAnalysis(...);
    ReattachResult reattachAnalysis(...);
    StopResult stopAnalysis(...);
}
```
`GrpcAiAnalysisClient`(기존 로직 이관) / `WebClientAiAnalysisClient`(신규) 두 구현체,
`ai.client.type=grpc|webclient` 프로퍼티로 스위치. 반환 타입은 gRPC 메시지 클래스에 묶이지
않는 평범한 DTO로 둬서 호출부(`ExerciseAnalysisService`의 나머지 로직)가 어느 구현체든
그대로 쓸 수 있게 합니다. 에러는 `StatusRuntimeException`/`WebClientResponseException`을
각각 같은 `BusinessException`/`ErrorCode`로 매핑. `CircuitBreakerRegistry`는 프로토콜
무관이니 그대로 재사용.

### 8.5 부하테스트

`loadtest/measure_grpc_single_request_latency.sh`(ghz 기반)와 나란히 REST 버전 스크립트를
추가 — 같은 부하로 4개 엔드포인트를 호출해 지연·스레드 수·라우팅 정확도(어느 워커가
받았는지 로그로 대조)를 gRPC와 비교합니다. 로컬 서버([[project_loadtest_env_constraint]])로는
상대 비교까지만, 절대 처리량 수치가 필요해지면 AWS 라운드로 넘깁니다.

---

## 9. 착수 현황 (2026-09-10 기준)

⚠️ **§6이 권한 순서(④ 먼저, ③은 BE-07/08 이후)와 실제 진행이 다릅니다.** 코드는 ③(좁은 실측)의
구현부가 먼저 들어갔고, ④(문서 갱신)는 오히려 이 절이 처음입니다. 이 문서는 진행한 내용을 적은 것이고, **어느 프로토콜을 채택하는지는 여전히 미결정**입니다. 결정은 아래 로그에 아직 없습니다.

들어온 것 넷:

| 무엇 | 내용 |
|---|---|
| 설계 문서 | 이 문서 |
| 추상화 | `AiAnalysisClient` 인터페이스 분리 + `GrpcAiAnalysisClient`로 전송 로직 이관, `AiCallOutcome`으로 에러 정규화 (§8.4) |
| 두 번째 구현체 | `WebClientAiAnalysisClient` — `ai.client-type` 스위치(기본 `grpc`), `X-AI-Worker` 헤더로 `ai-nginx:8000` 경유 (§8.3) |
| AI 미러 | REST 4개 — `POST /api/v1/internal/analysis/{extract-reference,start,reattach,stop}` (§8.1) |

### 9.1 설계 대비 달라진 것

- **경로 이름이 §8.1 표와 다릅니다.** 실제 구현은 `/internal/reference/extract`·`/internal/sessions/start`
  같은 모양이 아니라 `/api/v1/internal/analysis/*` 한 접두사 아래에 4개를 모았습니다. 인증 분기를
  경로 접두사 하나(`INTERNAL_TOKEN_PREFIX`)로 판정하기 위해서입니다(9.2). §8.1 표는 제안이었고,
  실제 구현은 이쪽입니다.
- **§8.2는 (a)로 갔습니다.** 새 4개 경로는 `AI_PUBLIC_TOKEN`(앱 번들 배포값)이 아니라
  `INTERNAL_API_TOKEN`으로 지킵니다(`ai-server/app/middleware/auth.py`). #134/#230에서 정한 경계를
  그대로 유지했습니다. 🔴 다만 §8.2는 이걸 **사용자 확인이 필요한 선택**으로 적어뒀는데,
  구현이 확인을 거쳤다는 기록이 이 문서에 없습니다. 다시 확인한다면 이 부분입니다.
- **REST 미러는 로직을 복제하지 않습니다.** 기존 `ExerciseServicer`(gRPC 서비서) 메서드를 in-process
  로 부르는 얇은 어댑터입니다. `context.abort()`는 `_FakeContext`로 흉내낸 뒤 HTTP 400으로 옮깁니다.

### 9.2 부작용: 관측 태그가 하나 합쳐졌다 (2026-09-10 (다)안으로 해결)

`AiCallOutcome`이 프로토콜 특유 예외 타입을 호출자에 안 흘리므로, `shadowfit.ai.stop.result`의
`outcome` 태그에서 `grpc-error`(옛 `StatusRuntimeException`)와 `error`(그 외)의 구분이 사라지고
**`error` 하나로 합쳐졌습니다**(`ExerciseAnalysisService.java:438-452`).

🔴 **아직 안 정한 것**: `shadowfit.ai.reattach.result`와 `shadowfit.session.transitions`는 여전히
`grpc-error`라는 이름의 태그를 씁니다. `ai.client-type=webclient`로 돌리면 gRPC가 한 줄도 안
끼는데 태그는 `grpc-error`라고 적힙니다. **이름이 실제와 다릅니다.** 바꾸려면 대시보드·알림이
보는 태그 값을 건드리는 계약 변경이라, 실측 라운드를 돌리기 전에 정하는 게 낫습니다:

| # | 안 | 단점 |
|---|---|---|
| (가) | 그대로 둔다 | webclient 라운드의 지표를 읽을 때 사람이 매번 "이건 HTTP 에러다"를 번역해야 함 |
| (나) | `transport-error`로 개명 | 기존 시계열과 태그가 끊긴다 — 옛 데이터와 나란히 못 본다 |
| (다) | `grpc-error`를 유지하되 `protocol` 태그(grpc/webclient)를 하나 더 붙인다 | 카디널리티 +2배, 대신 A/B를 지표에서 바로 구분할 수 있다 |

✅ **(다) 채택** (2026-09-10 사용자 결정). `shadowfit.session.transitions`·`shadowfit.ai.stop.result`·
`shadowfit.ai.reattach.result` 세 지표에 `protocol` 태그가 붙었습니다(값은 `ai.client-type`). 이름이
아니라 **라벨을 더한** 것이라 기존 PromQL·Grafana 패널은 그대로 매칭됩니다. (나) 개명이었으면
시계열이 끊겼습니다. 🔴 남은 것: `grpc-error`라는 **값** 자체는 webclient 조건에서 여전히 이름이
맞지 않습니다. 그 개명은 시계열이 끊기는 별개 결정이라 안 했습니다.

### 9.3 아직 안 된 것

- ✅ §8.5 측정 스크립트는 만들었고 1차 라운드를 돌렸습니다. §10.
- ~~🔴 두 구현체의 동작 동등성은 **단위 테스트 수준**까지만 확인됐습니다(backend 37건 · ai-server 15건 통과,
  2026-09-10). 컨테이너를 띄워 `ai.client-type=webclient`로 **세션을 끝까지 실행해 본 적은 없습니다.**~~
  ✅ **2026-09-10 저녁, webclient 조건으로 세션 한 번을 끝까지 실행했습니다. §9.4.**
- `docs/architecture/` 반영은 2026-09-10에 했습니다.
- 🔴 **여전히 안 된 것**: §10.4가 1순위로 지목한 **프로덕션 클라이언트 지연 재측정**은 이
  전체 실행과 별개입니다. 여기는 조건당 1회·로컬이라 지연은 재지 않습니다(동작하는지와 같은 값이 나오는지만 확인합니다).

### 9.4 webclient 조건으로 처음부터 끝까지 실행 (2026-09-10, 로컬 docker compose)

**무엇을 했나**(webclient 조건): `AI_CLIENT_TYPE=webclient`로 백엔드를 재기동하고(이번에 compose에서
설정할 수 있게 했습니다. 아래), 가입→로그인→온보딩→세션 시작→프레임 유입(3fps)→세션 종료→리포트 조회를
한 사람 몫으로 한 번 통과시켰습니다. 프레임 입력은 저장소 밖 스쿼트 영상(39초)이고, 드라이버는
`ai-server/scripts/e1_walkthrough.py`의 흐름에 **전송 간격 조절만 추가한 임시 사본**입니다(아래 ⚠️).

**결과 — 연결**:

| 확인 | 근거 |
|---|---|
| Spring→AI 4개 중 2개가 **REST로 나갔다** | `ai-nginx` 액세스 로그에 `POST /api/v1/internal/analysis/start` · `.../stop` 각 200, User-Agent `ReactorNetty/1.2.18`(= Spring WebClient). gRPC 였다면 8585 직결이라 nginx에 한 줄도 안 남는다 |
| AI 쪽 REST 미러가 받았다 | ai-server 로그에 같은 두 경로 200 |
| **콜백은 여전히 gRPC다** | `pose_data` 26행이 쌓였고(SavePoseDataBatch), 세션이 `COMPLETED`로 바뀐 출처가 `source="ai-callback"` |
| 지표로 조건이 구분된다 | `shadowfit_ai_stop_result_total{outcome="ok",protocol="webclient"}` · `shadowfit_session_transitions_total{protocol="webclient",source="ai-callback",status="COMPLETED"}` — §9.2 (다)안이 실제로 동작한다 |

**결과 — 값**(연결은 됐지만 값이 0이었던 #196이 있어 따로 확인): rep **8회** ·
`totalReps` 8 · `avgSyncRate` **85** · `repTrend` 8건 · `worstSection` 채워집니다(3회차 79%) ·
`outbox_events` = `STOP_ANALYSIS:SENT`. **즉 이 조건에서 중간에 끊긴 곳은 없었습니다.**

**비교 — grpc 조건도 같은 입력으로 한 번 (같은 날 이어서)**: 백엔드를 기본 조건(`grpc`)으로
재기동해 **같은 영상·같은 드라이버**로 다시 실행했습니다(세션 104119).

| | webclient(104118) | grpc(104119) |
|---|---|---|
| rep 완성 프레임 번호 | 13·34·43·53·63·75·86·116 | **동일** |
| `totalReps` / `avgSyncRate` / `repTrend` | 8 / 85 / 8건 | **8 / 85 / 8건** |
| `pose_data` | 26행 | 26행 |
| nginx `internal/analysis` 로그 | start·stop 각 200 | **한 줄도 없음**(8585 직결) |
| `protocol` 태그 | `webclient` | `grpc` |

즉 **전송 방식을 바꿔도 판정 결과가 같다**는 것까지 확인했습니다(같은 입력 1회 기준).

**한계 — 이 실행으로 알 수 없는 것**:
- **조건당 1회입니다.** 지연·처리량은 재지 않았습니다([[feedback_measure_design_needs_repeats]] — 조건당 1회로는 효과를 알 수 없습니다). 동작하는지와 같은 값이 나오는지만 확인했습니다.
- `session_feedback_logs`는 **0행**입니다. 프로토콜과 무관한 기존 결함(#193, 감지기 자체가 없다)이라 이번 실행의 실패로 세지 않습니다.
- 로컬 2코어 서버입니다([[project_loadtest_env_constraint]]).

⚠️ **드라이버를 그대로 쓰면 안 됩니다. 저장소 스크립트에는 전송 간격을 정하는 설정이 없습니다.** 첫 시도는
`e1_walkthrough.py`를 그대로 썼는데 11장 중 **4장이 `RATE_LIMITED`로** 잘렸습니다. 서버가
`MIN_FRAME_INTERVAL_SEC`(**300ms**, `ai-server/app/grpc/session_state.py:64` — 클라 규약
`exercise.tsx intervalMs=330`보다 한 칸 아래로 둔 값이다)로 들어오는 프레임을 제한하는데 스크립트는
읽는 속도대로 보내기 때문입니다. 350ms 간격으로 보낸 사본에서는 **117장 전부 판정에 들어갔습니다**.
드라이버 자체의 결함으로 [#714](https://github.com/Shadowfit/init/issues/714)에 남겼습니다.
이 PR에서 스크립트를 고치지는 않았습니다.
(첫 시도는 영상도 3.4초짜리라 rep이 0이었습니다. 두 원인이 겹쳤습니다.)

**부수 변경**: `docker-compose.yml` 백엔드 서비스에 `AI_CLIENT_TYPE: ${AI_CLIENT_TYPE:-grpc}`를
추가했습니다. 없으면 `application.yml`의 `${AI_CLIENT_TYPE:grpc}`가 컨테이너 환경에서 안 잡혀
**webclient 조건으로 띄울 방법이 없습니다**(재빌드 없이 조건을 바꾸는 다른 설정들과 같은 방식).

---

## 10. 1차 실측 (2026-09-10, EC2)

전문: [`../../loadtest/results/grpc-webclient-ab-2026-09-10/README.md`](../../loadtest/results/grpc-webclient-ab-2026-09-10/README.md)

측정은 **AI 직접**(Spring 미경유)으로 좁혔습니다. Spring을 거치면 Start/Extract가
fire-and-forget이라 응답 지연에 AI 호출 비용이 거의 드러나지 않고, DB·아웃박스 때문에 차이가 가려집니다.
대상은 AI만 사는 `c7i.2xlarge`, 부하 생성기는 별도 `c7i.large`. 5블록(0 버림)·라틴 방격 회전·
전 셀 fail=0.

### 10.1 알게 된 것

| 질문 | 답 (평균, 유효 4블록 중앙값) |
|---|---|
| **nginx 홉 비용** — «검증된 라우팅 재사용»의 값 | **0.1~0.8 ms/호출.** 같은 도구끼리의 뺄셈이라 도구 차이가 섞이지 않는다 — 이 라운드에서 가장 믿을 수 있는 숫자 |
| **작은 요청(24B)의 프로토콜 비용** | **0.45~1.38 ms/호출.** 도구를 바꿔 재도 같은 값이 나왔다 |
| **nginx가 헤더대로 나눠 보내나** | ✅ `X-AI-Worker` 0/1/2로 보낸 3건이 각각 다른 프로세스에서 처리됨(로그 근거 있음) |

### 10.2 🔴 알 수 없었던 것: 대조군에서 결과가 달랐습니다

큰 페이로드(84KB)의 프로토콜 비용은 **도구를 바꾸니 부호까지 바뀌었습니다**:

| 크기 | ghz로 잰 gRPC | k6로 잰 gRPC |
|---|--:|--:|
| S(24B) c=1 | +0.459 | +0.450 ✅ |
| L(84KB) c=1 | +1.073 | **−0.480** 🔴 |
| L(84KB) c=3 | +2.874 | **+0.740** 🔴 |

두 gRPC 클라이언트의 결과가 다릅니다. 이 차이는 대부분 서버 쪽 프로토콜이 아니라 **클라이언트가
84KB를 인코딩하는 비용**입니다. 그리고 **둘 다 Spring의 Java 클라이언트가 아닙니다.**

이런 경우를 찾으려고 대조군을 두었습니다. 대조군이 없었다면 «gRPC가 큰 페이로드에서
2.9ms 빠르다»를 그대로 썼을 것입니다.

### 10.3 §1의 근거와 비교

- **«이진화라 빠르다»(§1-4, 지도교수 조언)** — 작은 요청에선 **방향이 맞습니다**(gRPC가 빠릅니다).
  다만 **크기가 1ms 미만**이고, 「클수록 더 벌어진다」는 부분은 이 측정으로 **확인되지 않았습니다**(10.2).
- **«라우팅 재사용»(§2)** — 비용이 0.1~0.8ms로 작다는 게 실측으로 나왔습니다. §2의 근거는
  **그대로 유효합니다.**
- **제품 관점** — 이 4개 RPC는 세션당 몇 번 안 일어납니다. 호출당 0.5~1ms는 분 단위 세션에서
  의미 있는 차이가 아닙니다.

#### 10.4 ~~다음 라운드에서 확인할 것 (1순위)~~ → ✅ **2026-09-10 실행됨**

> **2차 라운드 결과**: [`ai-call-latency-ab-aws-2026-09-10`](../../loadtest/results/ai-call-latency-ab-aws-2026-09-10/README.md) ·
> 설계 [`grpc-webclient-production-client-round.md`](./grpc-webclient-production-client-round.md).
> 프로덕션 클라이언트로 재니 **큰 요청(Reattach 97.6KB)에서 grpc 5.8~7.6ms ↔ webclient 8.6~9.1ms**,
> **작은 요청(Stop)에서 1.8~2.7ms ↔ 3.8~4.1ms**로 **둘 다 범위가 겹치지 않습니다.** 즉 §10.2에서
> 「판정 불가」로 남긴 것이 이 실험 환경에서는 확인됐고, **방향은 gRPC 우세**입니다. 크기는 큰 요청 +3ms ·
> 작은 요청 +1.8ms이고, 이 두 RPC는 세션당 몇 번이라 **사용자가 체감하는 차이는 여전히 작습니다.**
> 🔴 fire-and-forget(Start)은 블록4 이상치로 **판별 불가**이고, 채택은 아직 미결정입니다.

**프로덕션 클라이언트로 재기.** 10.2처럼 클라이언트 구현에 따라 결과가 크게 달라질 수 있는데,
실제로 쓰는 Java gRPC / Spring WebClient로는 한 번도 재지 않았습니다. 큰 페이로드는
거기서 재야 합니다. Spring을 거치되 **블로킹 RPC**(`ReattachAnalysis`/`StopAnalysis`)로 좁히면
fire-and-forget 문제를 피할 수 있습니다.

---

## 11. 정리: 세 라운드가 답한 것과 남은 것 (2026-09-10)

세 라운드가 끝났습니다. 여기에 **현재 상태**를 정리했고, 라운드별 자세한 내용은 각 문서에 있습니다.

### 11-1. 세 라운드

| 라운드 | 무엇을 쟀나 | 답 | 한계 |
|---|---|---|---|
| **1차** ([§10](#10-1차-실측-2026-09-10-ec2)) | ghz·k6로 **AI 직접** | nginx 홉 **0.1~0.8ms** · 작은 요청 프로토콜 비용 0.45~1.38ms | 🔴 큰 페이로드는 **도구를 바꾸니 부호가 바뀌어** 판정 불가 |
| **2차** ([설계](./grpc-webclient-production-client-round.md) · [결과](../../loadtest/results/ai-call-latency-ab-aws-2026-09-10/README.md)) | **프로덕션 클라이언트**의 왕복(`shadowfit.ai.call`) | Stop **+1.8ms** · Reattach **+3.0ms**(webclient가 느림), 블록 범위 안 겹침 | 🔴 차이가 나는 **원인**을 모름. 작은 요청에서도 1.8ms라 직렬화로 설명 안 됨 |
| **3차** ([설계](./grpc-webclient-transport-cost-breakdown.md) · [결과](../../loadtest/results/transport-breakdown-aws-2026-09-10/README.md)) | 조건 3개 **뺄셈**(홉 ↔ 잔여) | **원인은 홉이 아니라 클라이언트 쪽** — 홉 0.01~0.88ms, 잔여 1.35~3.03ms. 커넥션 수립도 아님(재사용률 98.8) | 🔴 잔여의 **내부 분해**(브리지 ↔ 직렬화) 안 함 · 동시성 미측정 |

### 11-2. gRPC를 쓰는 근거 네 가지: 지금 상태

| 근거 | 상태 |
|---|---|
| 스키마 계약이 언어 간 불일치를 막는다 | 🔴 **맞지 않는 쪽에 가깝다** — 이 저장소에서 그 사례 0건, 오히려 proto3 때문에 `occurred_at`=1970 버그(#288) |
| 확장성 | 🔴 **원 근거가 아니었다** — 오히려 프로세스 3개로 늘릴 때 gRPC 채널 고정 버그가 났다 |
| 나중에 스트리밍을 쓸 수 있다 | 🟡 **duplex만 고유**. WebClient도 `Flux`/SSE로 서버 push가 된다. **지금 필요한 곳 없음** |
| "이진화라 빠르다"(지도교수 조언) | 🔴 **맞지 않음(3차)** — 279바이트 요청에서도 1.7ms 차이가 나고 대부분이 크기와 무관하다. 형식이 아니라 **클라이언트 구조** 때문에 차이가 난다 |

즉 **지연을 이유로 gRPC를 유지한다는 근거는 세 라운드를 거치며 약해졌습니다.** 반대로 §2의
「라우팅 이원화」 근거는 3차에서 홉 비용이 작다는 것이 확인돼 **더 분명해졌습니다.**

### 11-3. 아직 바꾸지 않는 이유

- 사용자가 실제로 기다리는 곳은 **재부착 한 곳**뿐입니다(Start는 fire-and-forget, Stop은 아웃박스
  발행기). 거기서 3ms입니다.
- 조건 비교의 유의성은 블록 5개 기준 부호검정 양측 **p=0.0625**라 「통계적으로 유의」하다고
  쓸 수 없습니다(3차의 홉↔잔여는 차이가 10배 가까이 커서 이 문제의 영향이 작습니다).
- **동시 호출은 재지 않았습니다.** 블로킹 브리지가 원인이라면 지연보다 **스레드 점유·
  처리량**에서 더 크게 나타날 수 있습니다. 채택에는 이쪽이 더 중요할 수 있습니다.

### 11-4. 남은 선택지

| # | 선택 | 필요한 것 |
|---|---|---|
| ㄱ | **지금 결정한다** | 추가 측정 없이, 위 표만으로 «유지» 또는 «REST로 정리»를 고르고 반대편 코드를 지운다 |
| ㄴ | **4차(동시 호출) 먼저** | 같은 두 조건을 c=1이 아니라 동시 호출로 재서 스레드 점유·처리량을 본다. 브리지의 영향이 지연보다 여기서 크게 나올 수 있다 |
| ㄷ | **잔여 내부 분해 먼저** | 클라이언트 안에 계측을 더 넣어 «브리지 ↔ 직렬화»를 나눈다. 원인은 분명해지지만 **채택 판단은 바뀌지 않는다** |

**추천: ㄴ → 결정.** ㄷ은 결정에 쓰이지 않으므로 뒤로 미룹니다.

---

## 결정 로그

(채택은 여전히 **미결** — 사용자 확인 대기.)

- 2026-09-10: 1차 실측(§10). «nginx 홉이 싸다»·«작은 요청 차이는 1ms 안팎» 두 가지만 확인했고,
  큰 페이로드는 도구 의존으로 판정 불가였습니다.
- 2026-09-10: 2차 실측(프로덕션 클라이언트). 큰 요청 +3.0ms · 작은 요청 +1.8ms로 둘 다
  차이가 있었습니다. **크기는 알았지만 원인은 모릅니다.**
- 2026-09-10: 3차 실측(전송 비용 분해). **원인은 nginx 홉이 아니라 클라이언트 쪽**이고, 커넥션
  수립도 아닙니다. 그 결과 「이진화라 빠르다」는 맞지 않고 「라우팅 재사용 비용은 작다」는 것을 확인했습니다.
- **아직 안 정한 것**: 어느 프로토콜을 쓸지(§11-4의 ㄱ/ㄴ/ㄷ). 결정하면 **반대편 구현을
  지우는 것까지 함께 합니다**. 둘을 계속 두는 안은 §1에서 이미 제외했습니다.
