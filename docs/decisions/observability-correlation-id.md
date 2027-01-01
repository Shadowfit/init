# 관측성 1차: correlation id 전파와 커스텀 메트릭

작성일: 2026-07-28
상태: **구현 완료 (1차)**. 5-1~5-5와 커스텀 메트릭까지 했습니다. JSON 구조화 로깅과 분산 추적은 일부러 뺐습니다(§6). AI 구간 지표는 2026-11-23에 더했습니다(§8).
관련 문서: [`portfolio-narrative.md §3·§6`](../portfolio/portfolio-narrative.md), [`27-implementation-gaps.md §3`](../tasks/27-implementation-gaps.md), [`production-signal-checklist.md`](./production-signal-checklist.md), [`outbox-reliable-messaging.md`](./outbox-reliable-messaging.md)

> **2026-12-26 코드 기준 안내:** 그 뒤 운영(prod) 프로파일의 로그는 한 줄 JSON으로 바뀌었습니다(`logback-spring.xml`, AI는 `app/observability/json_logging.py`). 로그 앞머리에는 cid·sessionId와 함께 `actor`도 나옵니다. §7에 있는 `pose.py`는 사진 경로와 함께 없어졌습니다(#1127).

---

## 1. 문제: 로그는 많은데 서로 이어지지 않았습니다

시작하기 전에는 `log.` 호출이 70여 건 있었지만 `MDC`/`correlationId` 검색 결과는 **0건**이었고 `logback-spring.xml`도 **없었습니다**(Boot 기본 콘솔 패턴).

세션 하나가 끝나기까지 **스레드 4~5개와 프로세스 2개**를 거칩니다.

```text
HTTP 요청(톰캣) → @Async(워커풀) → gRPC 송신 → FastAPI(별도 프로세스)
                                                    ↓
   Spring ← gRPC 콜백(grpc-server 스레드) ← 분석 완료
      +
   SessionTimeoutScheduler(스케줄러 스레드)가 같은 세션을 동시에 건드림
```

그래서 실제로 막히던 것이 세 가지입니다.

| # | 증상 | 근거 |
|---|---|---|
| ① | 동시 세션의 로그가 섞이면 읽을 수 없음 | 당시 `ExerciseAnalysisService` 217행 `log.error("gRPC 통신 장애: {}")`에 **세션 ID조차 없음**. 스레드 이름으로 앞의 로그와 잇는 것은 추측이고, 스레드는 풀에서 다시 쓰이므로 그 추측도 믿을 수 없음 |
| ② | 두 서비스의 로그가 이어지지 않음 | 당시 AI 쪽 `exercise_servicer.py` 104행은 session_id로만 찍힘. 세션 ID는 **수명이 긴 식별자**(세션 1건에 요청 수십 건)라 «이 세션의 3번째 재시도»를 구분할 수 없음 |
| ③ | **포트폴리오의 대표 사례를 관측할 수 없음** | 포트폴리오 §1이 «스케줄러와 AI 콜백이 같은 세션을 두고 경쟁»인데, 당시 `ExerciseAnalysisService` 282행의 "완료 처리 충돌 - 재시도 1/3"이 찍혀도 **상대가 누구였는지**가 남지 않음 |

> 핵심은 ③입니다. «동시성을 낙관적 락으로 풀었다»는 주장은 코드와 재현 실험으로만 증명돼 있었고, **운영 중에 실제로 그 경쟁이 일어난 순간을 찾을 방법이 없었습니다.**

---

## 2. 무엇을 했나

### 2-1. correlation id 전파 (5단계)

| 단계 | 내용 | 산출물 |
|---|---|---|
| 진입점에서 받거나 새로 만듦 | HTTP `X-Request-Id`가 있으면 쓰고 없으면 생성, 응답에도 넣음 / gRPC metadata `x-request-id`도 같음 | `CorrelationIdFilter`, `GrpcCorrelationServerInterceptor` |
| MDC + 로그 패턴 | `%X{cid}` `%X{sessionId}` 노출 | `logback-spring.xml` |
| **스레드 경계** | `@Async` TaskDecorator, gRPC 콜백 옵저버 데코레이터 | `AsyncConfig`, `CorrelationIds.wrap/preserving` |
| 프로세스 경계 | Spring→AI 송신, AI 수신·재송신 | `GrpcCorrelationClientInterceptor`, `ai-server/app/grpc/correlation.py` |
| 요청 없이 시작하는 흐름 | 스케줄러가 실행될 때마다 직접 발급 | `SessionTimeoutScheduler`, `PoseDataPartitionScheduler` |

**기존 `log.info(...)` 호출은 한 줄도 고치지 않았습니다.** MDC와 로그 패턴을 쓰면 이것이 가능합니다.

로그 출력 형태(당시 테스트 실행 로그):
```text
2026-07-28 00:34:59.297  INFO [ionShutdownHook] [·|·] com.zaxxer.hikari.HikariDataSource : ...
                                                 ↑ cid|sessionId, 값 없으면 ·
```

### 2-2. 커스텀 메트릭 (`SessionMetrics`, Actuator 노출)

| 지표 | 태그 | 이 지표를 고른 이유 |
|---|---|---|
| `shadowfit.session.transitions` | status, source | 같은 FAILED라도 `timeout-scheduler` / `circuit-open` / `grpc-error`는 운영에서 전혀 다른 사건임 |
| `shadowfit.session.optimistic.lock.conflicts` | source, outcome(retry/yield/exhausted) | **§1-③의 답.** 경쟁이 얼마나 자주 일어나는지 집계로 봄 |
| `shadowfit.pose.batch.frames` | stage(received/stored) | 측정한 다운샘플 비율(R≈5)이 운영에서도 유지되는지 ([`pose-ingest-downsampling.md`](./pose-ingest-downsampling.md)) |

의존성은 추가하지 않았습니다. actuator와 micrometer가 이미 있었고 `management.endpoints` 노출 설정도 그대로입니다.

---

## 3. 설계 결정과 근거

### 3-1. 필터를 Security 체인이 아니라 서블릿 최상위에 등록
`@Component + @Order(HIGHEST_PRECEDENCE)`로 등록했습니다. Security 체인(기본 order −100)보다 먼저 실행돼 **인증 실패 응답, Actuator, 에러 페이지까지** cid를 갖습니다. 체인 안에 넣으면 인증을 거부한 로그에 cid가 빠집니다. (그 결과 `SecurityConfig`를 고칠 필요가 없어져 계획보다 변경 파일이 하나 줄었습니다.)

### 3-2. gRPC 인터셉터는 전역 등록 + 최고 우선순위
`@GrpcGlobalServerInterceptor` / `@GrpcGlobalClientInterceptor`를 썼습니다. 서비스마다 `@GrpcService(interceptors=...)`를 적지 않고 전역으로 둔 이유는 두 가지입니다. (1) 새 gRPC 서비스가 생겨도 자동으로 적용됩니다. (2) `InternalAuthInterceptor`보다 먼저 실행돼 **인증이 거부된 호출의 로그에도** cid가 남습니다. (Python도 똑같이 `CorrelationServerInterceptor`를 `AuthInterceptor` 앞에 뒀습니다.)

### 3-3. 리스너와 옵저버를 감싸는 이유: 가장 어려운 부분
MDC는 `ThreadLocal`이고 Python `ContextVar`는 스레드마다 독립적입니다. 그런데 **인터셉터가 실행되는 스레드와 핸들러가 실행되는 스레드가 다릅니다.**

- **Java 서버**: `interceptCall`에서 MDC.put만 하면 정작 서비스 메서드를 실행하는 grpc-server 워커에는 아무것도 없습니다. 그래서 리스너 콜백(`onHalfClose` 등)마다 값을 넣고 되돌립니다
- **Java 클라이언트 콜백**: 비동기 스텁의 `onNext/onError`는 gRPC 이벤트 루프 스레드에서 실행됩니다. `CorrelationIds.preserving()`으로 호출 시점의 MDC를 저장해 뒀다가 복원합니다. **감싸지 않으면 가장 중요한 `onError` 실패 로그에 cid가 붙지 않습니다**
- **`@Async`**: 복사는 작업을 제출할 때(부모 스레드), 복원은 실행할 때(워커) 합니다. 순서가 바뀌면 항상 비어 있습니다
- **Python 핸들러**: 인터셉터에서 set하지 않고 **핸들러 함수 자체를 감싸서** 핸들러가 실행되는 그 스레드 안에서 set/reset합니다
- **Python 백그라운드 스레드**: `threading.Thread`는 부모의 `ContextVar`를 **상속하지 않습니다**(상속하려면 `contextvars.copy_context()`). `correlation.wrap()`으로 감싸 부모 스레드에서 저장하고 워커에서 복원합니다. `@Async`와 같은 방법입니다(§3-3-1)

모두 `finally`에서 반드시 원래 값으로 되돌립니다. 워커 스레드는 다시 쓰이므로 되돌리지 않으면 다음 요청에 이전 cid가 남습니다.

#### 3-3-1. 1차 구현에서 빠뜨린 것 (CodeRabbit 리뷰에서 발견, 같은 PR에서 수정)

위 항목 가운데 **Python 백그라운드 스레드만 1차에서 빠져 있었습니다.** `StopAnalysis` 핸들러가 `threading.Thread`로 `_send_complete_analysis`를 띄우는데, 그 스레드는 컨텍스트가 비어 있어 `correlation_metadata()`가 매번 어디에도 이어지지 않는 새 id를 만들고 있었습니다.

하필 **가장 중요한 곳**이었습니다. 이 콜백이 바로 §1-③의 «스케줄러와 경쟁하는 AI 콜백»(`CompleteAnalysis`)이라, 정작 보여 주려던 경로에서 추적이 끊겨 있었습니다. 게다가 `report_complete_analysis`가 재시도 루프 **안에서** metadata를 만들어 같은 작업의 3번 시도에 서로 다른 id가 붙었습니다.

세 가지를 고쳤습니다.
1. `correlation.wrap()`을 새로 만들어 스레드 target에 적용했습니다. 저장은 부모, 복원은 워커에서 합니다
2. `ensure_correlation_id()`: id가 없어 새로 만들 때 **컨텍스트에도 넣습니다**. 만들기만 하고 버리면 metadata의 id와 그 스레드 로그의 `·`가 이어지지 않습니다
3. metadata를 재시도 루프 **밖에서** 한 번만 만듭니다

> 배운 점: «스레드 경계를 모두 감쌌다»는 말은 **경계를 모두 찾아냈을 때만** 맞습니다. Java 3종(`@Async`·gRPC 서버 리스너·클라이언트 옵저버)은 세면서 Python의 `threading.Thread`는 세지 않았습니다. `test_unwrapped_thread_loses_id`는 감싸지 않으면 실제로 끊긴다는 것을 확인합니다. 같은 문제가 다시 생기면 테스트가 실패합니다.

### 3-4. try-with-resources를 catch 바깥에 둔 이유
**자원은 catch 블록보다 먼저 닫힙니다.** 하나로 합치면 가장 필요한 실패 로그에서 cid와 sessionId가 빠집니다. 그래서 스코프를 바깥에, `try/catch`를 안쪽에 두는 형태로 통일했습니다(`ExerciseGrpcService` 3개 메서드, 두 스케줄러).

### 3-5. 외부에서 온 id 검사: 로그 인젝션 방어
외부에서 온 `X-Request-Id`나 metadata를 그대로 MDC에 넣으면 **줄바꿈을 섞어 가짜 로그 줄을 만들 수 있습니다.** 허용 형식 `[A-Za-z0-9_.:-]{1,64}`에 맞지 않으면 버리고 새로 만듭니다(Java와 Python 규칙이 같습니다).

### 3-6. cid와 sessionId를 둘 다 넣은 이유
- **cid** = 요청 1건, 짧은 수명
- **sessionId** = 운동 세션 1건, 긴 수명(요청 수십 건)

그래서 cid는 다른데 sessionId가 같으면 **서로 다른 두 요청이 같은 세션을 건드렸다**는 것을 로그에서 바로 알 수 있습니다.

> ⚠️ **여기까지만 말할 수 있습니다.** 이것은 경쟁의 *단서*이지 *증거*가 아닙니다. 두 요청이 차례로 건드려도 똑같이 보이므로, 동시 실행이나 낙관적 락 충돌이 실제로 일어났다고 결론 낼 수 없습니다. 충돌은 함께 넣은 `shadowfit.session.optimistic.lock.conflicts` 지표(또는 충돌 재시도 로그)로 확인합니다. **§1-③의 답은 cid가 아니라 그 지표**이고, cid는 충돌이 확인됐을 때 «누구와 누구였는지»를 찾는 데 씁니다.

sessionId는 metadata가 아니라 메시지 payload 안에 있어 인터셉터가 볼 수 없습니다. 그래서 `ExerciseGrpcService`의 각 메서드에서 넣습니다.

---

## 4. 변경 범위

**신규 (Java 8 · Python 1 · 설정 1)**
`global/observability/`에 `CorrelationIds` `CorrelationIdFilter` `GrpcCorrelationServerInterceptor` `GrpcCorrelationClientInterceptor` `GrpcObservabilityConfig` `SessionMetrics`, `global/config/AsyncConfig`, `resources/logback-spring.xml`, `ai-server/app/grpc/correlation.py`

**수정 (Java 6 · Python 4)**
`ExerciseGrpcService`(세션 MDC) · `ExerciseAnalysisService`(세션 MDC·옵저버 데코레이터·충돌 지표) · `SessionService`(전이·충돌 지표) · `PoseDataService`(배치 지표) · `SessionTimeoutScheduler`(tick id·세션 MDC·지표) · `PoseDataPartitionScheduler`(tick id) / `ai-server`의 `grpc/server.py` `grpc/spring_client.py`(재시도 metadata 고정) `grpc/exercise_servicer.py`(스레드 target `wrap`) `main.py`

**계획과 달라진 점**: `SecurityConfig`를 고칠 필요가 없어졌고(§3-1), 대신 `GrpcObservabilityConfig`가 새로 생겼습니다(§3-2). **`build.gradle`은 바뀌지 않았습니다.** 리뷰를 반영하면서 `correlation.py`에 `wrap()`·`ensure_correlation_id()`를 추가했고 `exercise_servicer.py`도 수정 대상이 됐습니다(§3-3-1).

---

## 5. 검증

| 테스트 | 확인하는 것 |
|---|---|
| `CorrelationIdFilterTest` (4) | 새로 만들기/받아 쓰기/인젝션 차단/요청 뒤 MDC 정리 |
| `AsyncMdcPropagationTest` (3) | 워커 전파, **스레드를 다시 써도 이전 값이 남지 않음**, sessionId 전파. 실제 `AsyncConfig` 커스터마이저를 그대로 적용 |
| `GrpcCorrelationInterceptorTest` (5) | 보낼 때 붙이고 없으면 만듦, **받은 값이 핸들러 실행 컨텍스트에서 보임**, 왕복해도 같은 id |
| `GrpcObservabilityWiringTest` (2) | 전역 인터셉터 등록. 로직이 맞아도 **등록이 빠지면 오류 없이 아무 일도 일어나지 않아** 따로 확인 |
| `SessionTimeoutSchedulerTest` (수정) | 양보/전이 지표가 실제로 올라가는지 (`SimpleMeterRegistry`로 확인) |
| `SessionMetricsRecordingTest` (11) + `PoseDataServiceTest` (1) | **지표 3종을 기록하는 모든 곳**(§5-1) |
| `ai-server/tests/test_correlation.py` (10) | 형식 검사, 핸들러 컨텍스트에서 보임, 다시 보낼 때 같은 id 유지, LogRecord에 넣기, **스레드 경계 전파 + 감싸지 않으면 끊김 + 재시도 때 id 유지**(§3-3-1) |

백엔드 전체 테스트가 통과했습니다(181건). Python은 venv에 pytest가 없어 함수를 직접 불러 10건을 실행했고 모두 통과했습니다. **pytest는 requirements.txt에 없어 설치하지 않았습니다.** 한 프로세스에서 차례로 부르는 방식이라 전역 상태를 건드리는 테스트는 반드시 원래대로 되돌려야 합니다. `test_log_record_factory_injects_cid`가 `LogRecordFactory`를 `finally`에서 되돌리는 이유입니다.

### 5-1. 지표 검증: 카운터는 빠져도 오류가 나지 않습니다 (리뷰 지적 반영, 2026-07-28)

1차에는 `SessionTimeoutSchedulerTest` 하나만 지표를 검증했고 나머지 기록 지점은 검증하지 않았습니다. 그런데 **카운터는 빠져도 예외가 나지 않습니다.** 호출을 빠뜨리거나 태그에 오타가 있어도 0으로 남을 뿐이라, 나중에 대시보드의 «충돌 0건»이 진짜 0건인지 계측이 고장 난 것인지 구분할 수 없습니다. 관측성이 주제인 PR에서 관측 장치를 검증하지 않는 것은 앞뒤가 맞지 않아 채웠습니다.

| 기록 지점 | 검증 |
|---|---|
| `ExerciseAnalysisService` 서킷 OPEN | FAILED/`circuit-open` 1건, **세션이 이미 끝났으면 0건**(조건 분기까지) |
| `ExerciseAnalysisService` gRPC `onError` | FAILED/`grpc-error` 1건. 목 스텁이 `onError`를 직접 호출 |
| `SessionService` 낙관적 락 충돌 | 1회 충돌 → `retry` 1건 / 3회 모두 실패 → `retry` 2 + `exhausted` 1 후 예외 전파 |
| `PoseDataService.savePoseDataBatch` | 7프레임 → `received` 7 / `stored` 2 (실제 저장한 행 수와 같은지) |

> 당시에는 `ExerciseAnalysisService` 앱 콜백(COMPLETED/`app-callback`)과 그쪽 낙관적 락 충돌도 검증했지만, 그 경로가 이슈 #179에서 없어지면서 함께 지웠습니다. 낙관적 락 충돌 검증은 지금도 쓰는 `SessionService`(`ai-callback`) 쪽에 남아 있습니다.

정한 것은 세 가지입니다.

- **목이 아니라 실제 `SimpleMeterRegistry`를 씁니다.** `verify(metrics).sessionTransition(...)`는 지표 **이름·태그**의 오타를 잡지 못합니다. 실제 레지스트리에서 그 이름과 태그로 조회해 값이 나와야 통과합니다.
- **단위 테스트로 원객체를 직접 부릅니다.** 낙관적 락 충돌과 gRPC `onError`는 통합 컨텍스트에서 매번 똑같이 재현하기 어렵습니다(앞의 것은 실제 동시 커밋, 뒤의 것은 죽은 AI 서버와 테스트 트랜잭션 밖의 콜백 스레드가 필요합니다). 프록시를 거치지 않으면 `@Async`/`@Transactional` 없이 그 분기만 실행할 수 있습니다. `self`는 `ReflectionTestUtils`로 바꿔 넣습니다.
- **올라가지 않아야 할 때도 검증합니다.** 이미 끝난 세션과 멱등 재전송에서 **0건**인지 함께 확인합니다. 실제보다 부풀려진 지표는 없는 것보다 나쁩니다.

`savePoseDataBatch`만 통합 테스트에 뒀습니다. 다운샘플 뒤 실제 저장한 행 수와 지표가 같은지가 핵심이라 실제 DB를 거쳐야 의미가 있기 때문입니다. 컨텍스트를 함께 쓰므로 절대값이 아니라 **증가량**으로 봅니다.

## 6. 하지 않은 것 (2026-07-28 기준)

| 하지 않은 것 | 이유 |
|---|---|
| **JSON 구조화 로깅** | 수집기(ELK/Loki)가 없어 읽어 줄 대상이 없음. 지금 얻는 것은 «수집기를 붙이면 바로 쓸 수 있는 준비»뿐이라 1차에서 제외 |
| **분산 추적**(Micrometer Tracing / Zipkin) | 인프라(컨테이너)가 늘어나는데 이 규모에서는 도입 근거를 측정으로 보이기 어려움. [`redis-introduction.md`](./redis-introduction.md)의 «측정 전에 도입하지 않는다»와 같은 기준 |
| **로그 수집기** | 인스턴스 하나의 콘솔 로그라 과함 |
| HTTP(REST) 경로의 sessionId MDC | 해당 메서드들(`endSession`/`deleteSession`)에 로그 호출이 없어 얻는 것이 없음. cid만으로 요청을 찾을 수 있음 |

> **2027-01-01 측정**: 분산 추적의 근거를 시험 서버에서 쟀습니다([결과](../../loadtest/results/ops-lab-d2-log-trace-link-2027-01-01/README.md), #1215). 앱 코드를 고치지 않고 요청 번호로 로그와 추적이 이어졌고, 느린 요청 63건의 원인을 모두 찾았습니다. 추적만 켜고 잇지 않으면 번호로 찾은 추적은 36건 중 0건입니다. 비용은 백엔드 메모리 약 100MB, 기동 4~7초, CPU 코어 하나의 3~6%p 입니다.
> 🔶 **운영에 붙일지는 미결정입니다.** Claude 추천은 «지금은 붙이지 않고, 원인을 모르는 지연이 생기거나 서버를 늘릴 때 다시 본다» 입니다.

> 위 세 가지는 못 한 것이 아니라 **규모에 맞춰 뺀 것**입니다. 그래도 면접에서 자랑거리로 쓰지는 않습니다. 물어보면 «필요한 규모가 아니라 하지 않았고, 붙일 자리는 만들어 뒀다»고 답합니다.

---

## 7. 남은 것

- [ ] JSON 구조화 로깅: 로그 수집기를 도입할 때 함께(→ 운영 프로파일에는 적용됨, 위 안내)
- [ ] 남은 보강 작업의 순서: **outbox vs 회복탄력성** ([`portfolio-narrative.md §7`](../portfolio/portfolio-narrative.md)). 관측성을 끝내 두 가지가 남음
- [x] ~~Spring→AI gRPC 호출 지연 Timer~~ → **완료(2026-11-23)**, §8. (AI→Spring **콜백 처리 시간** Timer는 아직 하지 않음)
- [ ] AI 쪽 HTTP 엔드포인트(`pose.py`)의 cid 전파. 이번에는 gRPC 경로만 함
- [x] ~~신규 메트릭 3곳의 `SimpleMeterRegistry` 카운트 검증 테스트~~ → **완료(2026-07-28)**, §5-1

---

## 8. AI 구간 지표: 결함 ④에서 남은 부분 (2026-11-23)

회고([`architecture-review-2026-08-11.md`](./architecture-review-2026-08-11.md) 결함 ④ «병목이 AI 인데 AI 구간을 못 본다»)는
«전체 분산 추적은 과하니 AI 처리 시간과 큐 대기만 구간 지표로 붙이자»고 했습니다. 시작하기 전에 `origin/main`을 확인하니
**절반은 이미 있었습니다.** #582(applicationTaskExecutor 지표)는 #667로 닫혔고, AI 쪽 `/metrics`(#151)와 프레임 구간 계측(`frame_path.py`)도 있었습니다.
**남은 것은 두 가지**였습니다.

| 빠진 것 | 상태 | 이번에 한 것 |
|---|---|---|
| AI 구간 시간이 **시계열이 아니었음** | `frame_path`는 기본으로 꺼져 있고(요청당 락 4회라 재려는 GIL과 같은 자원을 씀) 스냅샷 JSON으로만 나옴. `metrics.py`에는 Counter·Gauge뿐이라 Grafana에서 AI 처리 시간 p95를 볼 수 없음 | `shadowfit_ai_frame_stage_seconds{stage=wait\|lease\|infer}` 히스토그램. **항상 켜 둠.** 요청당 `perf_counter` 4번 + 컨텍스트 변수 1번 + `observe` 3번(`observability/frame_stage.py`) |
| Spring → AI 호출 지연을 **재는 Timer가 없었음** | 결과 카운터(`ai.stop.result` 등)만 있어 어떻게 끝났는지는 보여도 얼마나 걸렸는지는 보이지 않음. 서킷이 열리기 전에 느려지는 중인지 알 수 없음 | `shadowfit.ai.call.latency{rpc=start\|stop\|reattach, outcome}`. 서킷브레이커에 기록(`cb.onSuccess/onError`)하기 **전에** 구한 경과 시간(`elapsedNanos`)을 CB와 Timer에 함께 넘김. `cb.onError`는 상태 전이 리스너(재부착 큐에 넣기)를 동기로 부를 수 있어, 그 뒤에 시간을 읽으면 Spring의 DB 지연이 AI 호출 지연에 섞임 |

### 8-1. correlation id는 라벨이 아니라 로그로 붙입니다
Prometheus 라벨에 cid를 넣으면 시계열 수가 지나치게 많아집니다. 그래서 `FRAME_SLOW_LOG_MS`(기본 **0 = 끔**)를 넘긴 프레임만 구간별 시간을 WARNING 한 줄로 남기고,
cid는 기존 로그 레코드 팩토리가 붙입니다. 그 cid로 Spring 로그와 이을 수 있습니다.
**기준값을 기본으로 넣지 않은 이유**: «몇 ms부터 느린가»는 [`slo-baseline.md`](./slo-baseline.md)에서도 아직 정하지 않았습니다. 근거 없는 숫자를 기본값으로 두면 출처 없는 기준이 됩니다.

### 8-2. `frame_path`와는 역할이 다릅니다
두 계측은 같은 시계(`perf_counter`)를 쓰지만 **구간의 정의가 다릅니다.** `frame_stage`의 `lease`에는 디코드가 포함되고 `frame_path`는 디코드와 리스를 나눕니다.
**비교할 때는 구간 정의부터 맞춥니다.** `frame_path`는 원인을 나눠 볼 때 쓰고(켜는 것 자체가 측정에 영향을 줍니다), `frame_stage`는 운영에서 항상 켜 둡니다.

### 8-3. 함께 고친 것: 기본 구성에서 게이지가 0으로 고정되던 문제
`main.py`에서 `bind_active_sessions`·`bind_complete_callback_pool`이 `if settings.FRAME_PATH_METRICS:` 블록 **안**에 있었습니다.
계측을 끈 기본 구성에서는 `shadowfit_ai_active_sessions`·`..._complete_callback_pending`·`..._in_flight`가 연결되지 않아 **0으로 고정**됐고, «세션 0 · 큐 0»으로 잘못 읽혔습니다.
기존 테스트(`test_active_sessions_reads_the_registry`)는 이름이 보이는지만 확인해 이 문제를 잡지 못했습니다. 블록 밖으로 옮겼고(지표를 수집할 때 읽는 값이라 요청 처리에는 비용이 없습니다),
**고친 것을 되돌리면 새 회귀 테스트 2건이 실제로 실패하는 것도 확인했습니다.**

### 8-4. 검증하지 않은 것
- **켰을 때와 껐을 때의 처리량은 비교하지 않았습니다.** 이 프로젝트에서는 «계측 자체가 GIL을 쓴다»는 의심을 비교 측정으로만 풀기로 했습니다. 아래 마이크로벤치는 **호출 비용**이지 처리량이나 p99에 미치는 영향이 아닙니다.
  재려면 `frame_stage.record`를 아무 일도 하지 않게 바꾼 조건과 ABBA로 비교해야 합니다(c7i에서 함께 돌리는 측정 환경, 조건마다 반복). 로컬에서는 하지 않았습니다. 물리 코어가 2개인 PC에서 다른 워크트리의 Gradle이 돌고 있어 상대 비교도 믿을 수 없었습니다.

### 8-5. 호출 비용 마이크로벤치 (2026-11-23, 로컬 · 절대값 인용 금지)
`stamp_arrival()` + `record()` 한 쌍의 CPU 시간입니다. 같은 PC에서 **다른 JVM들이 돌고 있었으므로** 절대값은 실제보다 크고, 항목끼리의 상대 크기만 의미가 있습니다.

| 항목 | 값 | 비고 |
|---|---:|---|
| `stamp_arrival` | ~1.4~1.8µs | 컨텍스트 변수 1회 |
| `labels(stage=…)` + `observe` | ~16~19µs | 호출마다 라벨 검증·해시·락 |
| 캐시한 자식의 `observe` | ~6.7~9µs | |
| `record()` 전체, 자식 캐시 **전** | ~42µs | `observe` 3번이 거의 전부 |
| `record()` 전체, 자식 캐시 **후** | ~25µs | `_stage_children` (metrics.py) |

1차 구현은 `labels()`를 매번 불러 42µs였고, 자식을 미리 만들어 두어 약 40% 줄였습니다. **이 결과가 «항상 켜 둬도 된다»를 증명하지는 않습니다.** 프레임당 추론이 수십 ms인 것에 비하면 작지만(≈0.1%대, 추정),
전체 시간에 대한 비율이라 «GIL이 병목인 서버에서 얼마나 차지하나»에는 답하지 못합니다.
`prometheus_client`의 `observe`는 지표마다 락 1개를 잡습니다. 여러 스레드가 같은 지표를 쓰면 락 경합 비용이 더해질 수 있습니다. 4스레드로도 돌려 봤지만(요청당 실제 시간 ~44µs, 1스레드 ~66µs, 1차 구현 기준) PC가 바쁜 상태라 경합의 영향을 따로 떼어 보지 못했습니다. **경합 비용은 측정하지 못했습니다.**
- 히스토그램 버킷(AI 1ms~2s, Spring 1ms~10s)은 **해상도를 고른 것**이지 판정 기준이 아닙니다.
- Grafana 패널은 `monitoring/grafana/dashboards/shadowfit-backend.json`의 «AI 구간» 행에 3개 있습니다(프레임 구간 p95 · Spring→AI 호출 p95 · 세션 수와 콜백 풀). 패널이 **실제 데이터로 그려지는지는 확인하지 못했습니다.** 전체 스택을 띄우지 않았고, `SessionMetricsExportNamesTest`가 이름만 확인합니다.

---

## 결정 로그
- 2026-07-28: 보강 작업 세 가지(관측성·outbox·회복탄력성) 가운데 **관측성을 먼저 해서 끝냈습니다.** 당시 Actuator·Resilience4j·gRPC deadline이 이미 있어 회복탄력성은 사실상 갖춰져 있었고, 관측성만 비어 있어 들인 노력에 비해 얻는 것이 가장 컸습니다. 범위는 correlation id 5단계 + 커스텀 메트릭 3종이고 분산 추적과 JSON 구조화는 뺐습니다(§6).
- 2026-07-28: PR #54의 CodeRabbit 리뷰를 반영했습니다. **Python 백그라운드 스레드 경계를 빠뜨린 것을 고쳤습니다**(§3-3-1). 지적은 «재시도마다 id가 달라진다»(Minor)였지만, 확인해 보니 `threading.Thread`가 컨텍스트를 상속하지 않아 `CompleteAnalysis` 콜백 전체가 원래 요청과 끊겨 있던 더 큰 문제였습니다. §3-6에서 «cid가 다르고 sessionId가 같으면 경쟁의 증거»라고 쓴 것도 **과했으므로 «단서»로 낮췄습니다.** 충돌은 낙관적 락 충돌 지표로 확인합니다(Java javadoc과 logback 주석도 같이 고쳤습니다). `install_log_record_factory()`를 여러 번 불러도 괜찮게 하라는 지적은 기동할 때 한 번만 부르므로 적용하지 않았습니다.
- 2026-07-28: 미뤄 뒀던 **메트릭 검증 테스트도 끝냈습니다**(§5-1). 1차에는 `SessionTimeoutSchedulerTest` 하나만 지표를 검증했는데, 관측성이 주제인 PR에서 관측 장치를 검증하지 않는 것은 앞뒤가 맞지 않는다고 봤습니다. 12건을 추가했습니다(백엔드 총 181건).
- 2026-11-23: **결함 ④에서 남은 부분을 처리했습니다**(§8). 회고가 권한 3순위 작업은 `origin/main`을 확인해 보니 절반이 이미 끝나 있어(#582 → #667, AI `/metrics` #151, `frame_path`) 범위를 «구간 시간의 시계열화 + Spring→AI 호출 지연 Timer»로 줄였습니다. 함께 기본 구성에서 AI 게이지 3종이 0으로 고정되던 문제도 고쳤습니다. **항상 켜 두는 계측의 비용은 측정하지 않았습니다.** 켰을 때와 껐을 때를 비교하기 전에는 비용이 작다고 말하지 않습니다.
- 2027-01-01: 분산 추적의 효과와 비용을 시험 서버에서 쟀습니다(§6, #1215). 운영 도입은 정하지 않았습니다.
