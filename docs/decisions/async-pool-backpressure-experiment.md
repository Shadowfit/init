# `@Async` 풀과 서킷브레이커: AI가 멈추면 Spring에는 무엇이 쌓이는가

작성일: 2026-08-11 · 갱신: 2026-09-07
상태: **측정 완료 (2026-08-28 본 실험, 2026-09-07 H1 재측정). 큐는 자라지 않았고, 이유는 `@Async`가 그 풀을 쓰지 않고 있었기 때문입니다.**
- 2026-08-11(0-a): Boot 기본값(core 8 · 큐 무제한)을 바이트코드로 확정했습니다.
- 2026-08-13(0-b): `applicationTaskExecutor`가 `@Lazy`라 첫 `@Async` 호출 전에는 지표가 없었습니다. §2의 «Micrometer 자동 계측»은 틀렸습니다.
- 2026-08-28(본 실험, 로컬): 빈이 만들어진 뒤에도 Micrometer에 잡히지 않아(이슈 [#582](https://github.com/Shadowfit/init/issues/582)) 큐 길이(H1)는 답하지 못하고 서킷브레이커와 세션 FAILED 전이(H2·H3)만 쟀습니다. 결과 문서 `../../loadtest/results/async-pool-2026-08-28/README.md`는 저장소에 없습니다.
- 2026-09-07(H1 재측정): #667이 `applicationTaskExecutor`를 non-lazy로 고쳐 지표가 나오게 된 뒤 다시 쟀습니다. 6회 모두 큐가 한 번도 자라지 않았습니다. **`@Async sendAnalysisRequestToFastApi`가 `applicationTaskExecutor`를 아예 쓰지 않았기 때문입니다**(실제 실행 뒤에도 `executor_completed_tasks_total`이 0이고, 스레드 이름 `TaskExecutor-N`의 번호가 계속 올라감). 큐 상한보다 **스레드가 무제한으로 만들어지는 것**이 실제 위험이었습니다. [결과](../../loadtest/results/async-pool-2026-09-07/README.md)

> **2026-12-26 코드 기준 안내:** 스레드가 무제한으로 만들어지던 문제는 이슈 [#684](https://github.com/Shadowfit/init/issues/684)로 등록해 2026-09-07에 닫았습니다. 지금 `application.yml`의 풀은 core 8 · max 16 · 큐 100이고, 큐가 차면 작업을 맡긴 스레드가 직접 실행합니다(`CallerRunsPolicy`, 2026-12-02 결정). 그 횟수는 `shadowfit.async.caller_runs`로 셉니다. 아래 본문의 줄 번호와 설정은 측정 당시 기준입니다.

대상: Spring 쪽에서 아직 측정하지 않은 것 중 1순위. **FastAPI 실험이 아닙니다.** AI를 멈추는 것은 자극이고 관측 대상은 Spring의 큐입니다
관련 문서: [`./four-axes-depth-experiments.md`](./four-axes-depth-experiments.md) §3-4·§4,
[`./architecture-review-2026-08-11.md`](./architecture-review-2026-08-11.md) 결함 ⑥,
[`./outbox-reliable-messaging.md`](./outbox-reliable-messaging.md) §6,
[`../tasks/32-deferred-items.md`](../tasks/32-deferred-items.md) P3,
[[feedback_measure_design_needs_repeats]], [[project_loadtest_env_constraint]]

---

## 0. 왜 이것을 재나

`AsyncConfig.java:15-16`의 주석에 이렇게 적혀 있었습니다.

> *"Boot가 자동 구성하는 `applicationTaskExecutor`를 커스터마이즈하는 방식이라
> **기존 풀 설정·기본값을 그대로 둔다**(별도 executor 빈을 새로 정의하지 않는다)."*

그리고 `application.yml`에 `spring.task.execution`이 **없었습니다**(전부 확인, 2026-08-11).
`spring.threads.virtual`도 없으므로 플랫폼 스레드입니다.

즉 이 프로젝트에서 **AI 분석 요청이 지나가는 풀의 크기를 정한 적도, 측정한 적도 없었습니다.**
다른 숫자들(pool=15, batch_size=25, 다운샘플 R≈5)에는 모두 측정 근거가 있는데 «기본값을 그대로 둔다»에는
거의 유일하게 근거가 없었습니다.

여기에 두 가지 사실이 더해집니다.

| 사실 | 근거 |
|---|---|
| AI 분석 요청이 `@Async` 다 | `ExerciseAnalysisService.java:226` — `sendAnalysisRequestToFastApi` |
| 그 안의 gRPC 데드라인이 5초다 | 같은 파일 `:79` — 주석에 *"빠른 ack 성격의 제어 호출"*이라고 적힘 |

**AI가 멈추면 워커 하나가 5초씩 잡힙니다.** 그다음에 무슨 일이 생기는지가 이 문서의 질문입니다.

---

## 1. 가설과, 무엇이 나오면 틀린 것인지

### H1. 큐는 상한이 없습니다

Boot 기본 `applicationTaskExecutor`는 **core 8 · 큐 무제한**이고, `ThreadPoolExecutor`는
**큐가 가득 찼을 때만** core를 넘겨 스레드를 만듭니다. 큐가 무제한이면 그 조건이 영영 오지 않으므로
`max-size`는 사실상 효과가 없습니다. **워커는 8개로 고정되고 넘치는 작업은 끝없이 쌓입니다.**

> ✅ **확인됨 (2026-08-11, 정적).** 초안에서는 널리 알려진 이야기일 뿐이라 미검증으로 적었지만, **§3의 0-a 단계를
> 앱을 띄우지 않고 끝냈습니다.** 이 프로젝트가 실제로 컴파일하는
> `spring-boot-autoconfigure-3.5.16.jar`의 `TaskExecutionProperties$Pool` 생성자 바이트코드입니다.
>
> ```
> queueCapacity          = 2147483647   (Integer.MAX_VALUE)
> coreSize               = 8
> maxSize                = 2147483647
> allowCoreThreadTimeout = true
> keepAlive              = 60s
> ```
>
> 그리고 **Boot의 프로퍼티 설명에도 동작이 그대로 적혀 있습니다.** 추론이 아닙니다.
>
> - `max-size` — *"**Ignored if the queue is unbounded.**"*
> - `queue-capacity` — *"An unbounded capacity does not increase the pool and therefore **ignores the max-size property**."*
>
> 덮어쓴 설정이 없다는 것도 전부 확인했습니다. `application.yml`·`application.properties`에
> `spring.task.execution`이 없고, executor 빈을 다시 정의하지 않았으며(`AsyncConfig`는 `ThreadPoolTaskExecutorCustomizer`로
> `TaskDecorator`만 넣습니다), `spring.threads.virtual`도 없습니다(플랫폼 스레드).
>
> ⚠️ **다만 이것은 «설정이 그렇다»이지 «런타임에서 그렇다»가 아닙니다.** 런타임은 0-b에서 확인합니다.

### H2. 그런데 서킷브레이커가 먼저 개입할 것입니다

H1만 보면 큐가 끝없이 커질 것 같지만, 그 앞에 이미 장치가 하나 있습니다. `application.yml:184-192`:

```
slidingWindowSize: 10 · minimumNumberOfCalls: 5 · failureRateThreshold: 50
waitDurationInOpenState: 10s · permittedNumberOfCallsInHalfOpenState: 3
```

AI 정지 → `DEADLINE_EXCEEDED`가 실패로 집계 → **5건 만에 서킷 OPEN** → 그 뒤 호출은
`:250-259`에서 즉시 반환. **큐가 끝없이 자라기 전에 비우는 속도가 빨라집니다.**

다만 서킷은 **큐로 들어오는 것을 막지 않습니다.** OPEN 판정은 이미 큐에 들어간 작업이
워커에 올라온 뒤에야 일어납니다(`:249`). 즉 서킷이 하는 일은 «쌓이지 않게»가 아니라
**«빨리 비우게»입니다**. 이 구분이 이 실험의 핵심입니다.

> **진짜 질문은 «큐가 터지는가»가 아니라 «두 장치가 함께 있으면 어떻게 되는가»입니다.**
> 서킷이 열리기 전에 큐가 얼마나 자라고, `waitDurationInOpenState=10s` 뒤
> half-open 3건이 다시 실패할 때마다 큐가 **톱니 모양으로 다시 자라는가**를 봅니다.

### H3. 세션 FAILED 전이가 큐 대기만큼 밀립니다

서킷이 OPEN일 때든 gRPC 오류일 때든 `markAsFailedIfStillInProgress`로 세션을 바로 정리합니다
(`:255`·`:290`). 그런데 그 코드는 **워커에 올라온 뒤에** 실행됩니다. 큐에서 기다린 시간만큼
사용자는 «응답 없는 IN_PROGRESS 세션»에서 기다립니다.

### 가설이 틀렸다고 볼 조건 (먼저 적습니다)

| 무엇이 나오면 | 무엇이 틀린 것인가 |
|---|---|
| 큐 길이가 자라지 않는다 | **H1이 틀렸습니다.** 설정은 0-a로 확정됐으므로 큐에 **닿기 전에** 무언가가 막고 있다는 뜻 |
| 워커가 8을 넘어 늘어난다 | H1의 «max-size는 효과가 없다»가 틀림 |
| 서킷 OPEN 뒤에도 큐가 계속 자란다 | **H2가 틀렸습니다.** 서킷이 이 경로를 비우는 속도를 올리지 못함 → 🔴 결함, 이슈 |
| FAILED 전이 지연이 큐 길이와 무관하다 | H3이 틀렸다 |
| 서킷이 5건이 아닌 곳에서 열린다 | 설정 다섯 개 중 최소 하나가 의도대로 동작하지 않는다 → 🔴 결함, 이슈 |

**어느 쪽으로 나와도 얻는 것이 있습니다.** 맞으면 «측정으로 확인한 주장»이고, 틀리면 **결함을 찾은 것**이므로
[[feedback_troubleshooting_to_issues]]대로 이슈를 등록합니다.

---

## 2. 실험 환경: 새로 만들 것이 거의 없습니다

| 필요한 것 | 이미 있는 것 |
|---|---|
| AI 정지 수단 | `docker pause` — 아웃박스 §6 ①-a에서 **이미 쓴 방법** |
| 큐·워커 지표 | ⚠️ **틀린 내용(0-b 참고).** Micrometer가 자동 계측하는 것은 맞지만 `applicationTaskExecutor`가 `@Lazy`라 **첫 `@Async` 호출 전에는 지표가 아예 없습니다.** 그리고 `/actuator/metrics`는 401이라 **`/actuator/prometheus`로** 읽어야 함 |
| 서킷 상태 | `/actuator/circuitbreakers` · `/actuator/circuitbreakerevents` — `application.yml:170`에 **이미 노출돼 있음** |
| 디스크·OS 샘플러 | `_rig.sh`의 `start_disk_sampler` (`:315`) — four-axes §4가 CPU·컨텍스트 스위치 확장을 권고 |
| 결과 디렉터리 관례 | `loadtest/results/<축>-<날짜>/` |

새로 만들 것은 **큐 샘플러 하나**뿐입니다(§4-2 참고).

---

## 3. 단계

### 0-a단계: 설정 확인 ✅ **완료 (2026-08-11)**

**앱을 띄우지 않고 끝냈습니다.** 근거는 §1 H1의 인용문입니다(jar 바이트코드, Boot 프로퍼티 설명,
덮어쓴 설정이 없다는 전체 확인).

> **이 단계만으로도 얻은 것이 있습니다.** `AsyncConfig.java:15-16`의
> *"기존 풀 설정·기본값을 그대로 둔다"*가 실제로 어떤 값인지 알게 됐습니다.
> «core 8 · 큐 2147483647 · max-size는 효과 없음»이라는 뜻입니다.
>
> 함께 알게 된 것: **`max-size`를 올려도 아무 일도 일어나지 않습니다.** 큐가 무제한이면 무시되기 때문입니다.
> 나중에 완화 방법을 고를 때 «스레드를 늘린다»는 **선택지가 되지 않고**,
> 바꿔야 할 것은 `queue-capacity`입니다. 모르고 튜닝했다면 효과 없는 값을 바꿨을 것입니다.

### 0-b단계: 런타임 확인 ✅ **완료 (2026-08-13)**, 🔴 **예상과 달랐습니다**

원래 계획은 «`executor.pool.core`·`executor.pool.max`·`executor.queued`를 한 번 읽어 0-a와
일치하는지만 본다»였습니다. 부하가 없으므로 다른 세션과 충돌하지 않습니다.
(문서가 «`shadowfit-backend`가 떠 있지 않다»고 적은 것은 **사실이 아니었습니다.** 2026-08-13에 확인하니 4시간째 떠 있었습니다.)

**결론: 런타임에 `applicationTaskExecutor` 지표가 없습니다.**

읽은 지표입니다(`/actuator/prometheus`):

```
executor_pool_core_threads{name="taskScheduler"}     5.0
executor_pool_max_threads{name="taskScheduler"}      2.147483647E9
executor_queued_tasks{name="taskScheduler"}          5.0
executor_completed_tasks_total{name="taskScheduler"} 15239.0
```

`name=` 태그를 모두 뽑아 보면 계측된 executor는 **`taskScheduler` 하나뿐**이고,
`applicationTaskExecutor`는 응답 전체에서 **0 회** 등장합니다.

**원인도 0-a와 같은 방법(바이트코드)으로 확인했습니다.**
`TaskExecutorConfigurations$TaskExecutorConfiguration`의 빈 정의에 `@Lazy`가 붙어 있습니다.

```
ThreadPoolTaskExecutor applicationTaskExecutor(ThreadPoolTaskExecutorBuilder)
  @Bean(value=["applicationTaskExecutor"])
  @Lazy                                          ← 이것
  @ConditionalOnThreading(...)
```

즉 **첫 `@Async` 호출 전까지 빈이 만들어지지 않습니다.** 빈이 없으면 Micrometer가 감쌀 대상도 없고
지표도 생기지 않습니다. `taskScheduler`만 보이는 것도 같은 이유입니다. 그쪽은 lazy가 아니라 기동할 때
스케줄을 등록하면서 바로 만들어집니다(완료 15,239건이 그 증거입니다).

| 확인한 것 | 내용 |
|---|---|
| ✅ 액추에이터로 executor 지표를 읽는 **경로**는 있음 | 단 `/actuator/metrics`는 **401**. 9090 화이트리스트가 `/actuator/health`·`/actuator/prometheus`뿐이라 샘플러는 **`/actuator/prometheus`를 폴링**해야 함 |
| 🔴 0-a의 «core 8 · queue 2147483647»이 **런타임에도 그런지는 아직 모름** | 비교할 런타임 객체가 없음. 0-b에서 알아낸 것은 «다르다»가 아니라 **«아직 만들어지지 않았다»** |

**본 실험 절차에 미치는 영향 3건입니다.**

1. **큐 샘플러가 폴링할 지표가 부하 전에는 없습니다.** §3의 1단계 앞에
   «첫 `@Async` 호출로 빈을 만들고 지표가 나오는지 확인»하는 단계를 넣어야 합니다
2. **측정 사이 초기화의 «`executor.queued`가 0인 것을 확인»도** 빈이 만들어진 뒤에만 할 수 있습니다
3. **`@Lazy` 자체가 결과에 영향을 줍니다.** 첫 요청이 풀을 만드는 비용을 냅니다. 버리는 측정에서 이 비용을 치러야 하고,
   실제로 치렀는지 확인할 방법도 필요합니다

> 📌 **부하 없는 확인 하나로 실험 절차가 바뀌었습니다.** §2 «새로 만들 것이 거의 없습니다» 표의
> *«큐·워커 지표 → Micrometer가 `applicationTaskExecutor`를 자동 계측»*이 **틀렸습니다.**
> 자동 계측되기는 하지만 **그 전에 빈이 만들어져야 한다**는 조건이 빠져 있었습니다.

### 1단계: 버리는 측정 ✅ **완료 (2026-08-28)**, 🔴 큐를 볼 수 없어 목적이 바뀌었습니다

계획은 «큐 길이가 보이기 시작하는 최소 투입량»을 찾는 것이었지만, **큐 길이를 잴 방법 자체가 없다는 것을 이 단계에서 알게 됐습니다**(결정 로그 2026-08-28). 대신 세션 시작 API가 실제로 동작하는지(전용 계정 20개 + `preferred_url` 설정), 서킷브레이커와 세션 상태를 폴링할 수 있는지만 확인하고 다음 단계로 넘어갔습니다.

### 2단계: 본 실험 ✅ **완료 (2026-08-28, 로컬)**

**조건은 둘입니다.**

| 조건 | 자극 |
|---|---|
| **A** | AI 정상 (대조) |
| **B** | AI 정지 (`docker pause`). 데드라인 5초를 모두 쓰게 함 |

**조건마다 3회, 순서를 바꿔 가며** 잽니다. 한 번씩만 재면 조건의 영향과 순서의 영향을 나눌 수 없습니다([[feedback_measure_design_needs_repeats]]).
조건이 둘이라 라틴 방격 대신 순서만 뒤집으면 충분합니다.

```
판1: A B    판2: B A    판3: A B
```

각 조건이 첫 번째와 두 번째에 고르게 들어갑니다.

**측정 사이 초기화**: 앞 측정이 남기는 것이 셋 있습니다.

1. **서킷 상태**: 측정 전에 `/actuator/circuitbreakers`로 `CLOSED`인지 확인합니다. OPEN인 채로 시작하면 다른 실험이 됩니다
2. **이전 측정의 IN_PROGRESS 세션**: 남아 있으면 타임아웃 스케줄러가 중간에 끼어듭니다
3. **큐에 남은 작업**: `executor.queued`가 0인 것을 확인하고 시작합니다

### 3단계: 판정

§1의 «가설이 틀렸다고 볼 조건» 표를 그대로 씁니다. 여기서 새 기준을 만들지 않습니다.

---

## 4. 결과에 영향을 줄 수 있는 것 (미리 적음)

### 4-1. 🔴 물리 2코어

[[project_loadtest_env_constraint]]가 그대로 적용됩니다. **절대 처리량과 절대 큐 길이는 인용하지 않습니다.**
말할 수 있는 것은 **동작(큐가 자라는가, 서킷이 언제 여는가)과 조건 간 차이**뿐입니다.

관측 스택 3개가 같은 서버에 있다는 점(회고 ⑤)도 여기에 영향을 줍니다.

### 4-2. 🔴 프로메테우스 수집 간격보다 짧은 변화는 볼 수 없습니다

**이 실험에서 특히 조심할 점입니다.** 큐 길이는 초 단위로 변하는데 수집 간격이 그보다 길면
톱니 모양(H2)이 전혀 보이지 않습니다. 없는 것인지 보지 못한 것인지 구분할 수 없게 됩니다.

→ **프로메테우스 대신 액추에이터를 짧은 간격으로 직접 폴링하는 샘플러를 씁니다.**
`_rig.sh`의 `start_disk_sampler`와 같은 방식으로 붙이면 됩니다.

⚠️ 샘플러도 부하입니다. 2코어에서 폴링 간격을 너무 좁히면 그것이 결과에 영향을 줍니다.
간격을 고른 근거를 결과에 함께 적습니다.

### 4-3. 실험 중에 모으는 것과 끝난 뒤 집계하는 것을 나눕니다

- **실험 중에 모으는 것**: 큐 길이·워커 수·서킷 전이 시각. 시계열로 계속 수집합니다
- **끝난 뒤 집계하는 것**: 세션별 IN_PROGRESS→FAILED 전이 지연. 측정이 끝난 뒤 DB에서 집계합니다

둘을 한 가지 방법으로 얻으려 하면 둘 다 정확하지 않습니다.

### 4-4. 세션 시작 API의 응답시간은 변하지 않는 것이 정상입니다

`startAnalysis`는 세션 id를 바로 돌려주고 gRPC는 afterCommit 이후 비동기로 보냅니다(`:210-217`).
**그래서 AI가 멈춰도 API 응답시간은 변하지 않아야 정상**이고, 그것이 바로 문제이기도 합니다.
사용자는 성공 응답을 받았는데 세션은 시작되지 않았습니다. 이 지표를 «괜찮다»로 읽으면 안 됩니다.

---

## 5. 하지 않기로 한 것

| 하지 않을 것 | 이유 |
|---|---|
| **풀 크기별 측정**(core 8→16→32) | 튜닝은 병목을 안 뒤에 할 일. 물리 2코어에서는 워커를 늘려도 CPU가 없음 |
| **가상 스레드 전환** | 별개 문제이고 비용이 더 큼. 이 문서는 **지금 설정이 어떻게 동작하는지**만 다룸 |
| **AI 응답을 느리게 하는 조건(C)** | «느리지만 응답» 조건이 «정지»보다 현실적이지만, `tc netem`은 NET_ADMIN이 필요하고 ai-server를 고치는 것은 [[feedback_minimize_python_changes]]와 맞지 않음. **다시 볼 조건**: A/B에서 서킷이 언제 여는지 확인한 뒤에도 «일부만 포화된 경우»가 질문으로 남을 때 |
| **완화 구현** | 이 문서는 **측정**만 함. 큐 상한과 거절 정책은 결과가 나온 뒤 따로 판단(§7) |

---

## 6. 프로젝트 종료 조건과의 관계

`four-axes-depth-experiments.md §6`과 같습니다. **이 실험은 E1~E4에 직접 해당하지 않습니다.**
목적지 기준으로는 꼭 필요한 일이 아니고, 하면 그만큼 도착이 늦어집니다. 당시 확정된 우선순위는 «한 장 먼저»였습니다.

다만 **결함이 나오면 E4에 해당합니다.** «예상 질문에 "모른다"로 답할 자리가 없다»는 조건 때문입니다.
결함일 확률도 낮지 않다고 봤습니다. 코드 주석에 **«기본값을 그대로 뒀다»고 적혀 있어**
검증한 적이 없는 것이 확실했기 때문입니다.

---

## 7. 결과별 다음 할 일 (미리 정함): 🔴 **예상한 네 가지에 없던 결과가 나왔습니다**

| 결과 | 다음 |
|---|---|
| 서킷이 큐가 자라는 것을 사실상 막음 | ✅ «서킷브레이커가 백프레셔 역할까지 한다»를 측정으로 확인. 회고 ⑥에 대한 서버 쪽 답 |
| 서킷 OPEN 뒤에도 큐가 자람 | 🔴 결함. 이슈 등록 |
| 서킷이 설정과 다른 지점에서 열림 | 🔴 결함. 이슈 |
| 큐가 처음부터 자라지 않음 | H1이 틀린 것. 그 자체로 결과 |
| 🆕 **큐 길이를 잴 방법이 없음** | **실제로 이렇게 나왔음(2026-08-28).** 위 네 가지는 모두 «큐 길이를 봤다»를 전제로 함. 이슈 [#582](https://github.com/Shadowfit/init/issues/582)로 등록(계측 결함) |

**실제 결과 (2026-08-28):**
- **H1(큐 상한 없음)**: 판정하지 못했습니다. 계측할 방법이 없었습니다(§3 0-b, 이슈 #582). → 2026-09-07 재측정에서 «이 경로가 그 큐를 쓰지 않는다»로 확인됐습니다.
- **H2(서킷이 비우는 속도를 올린다)**: 일부만 확인했습니다. 서킷은 설정대로(약 5~6초, `minimumNumberOfCalls=5`와 맞음) OPEN 됐고, 그 뒤 `notPermittedCalls`가 계속 늘어 즉시 거절되는 것을 확인했습니다. 다만 그 전에 큐가 얼마나 자랐는지는 보지 못했습니다.
- **H3(FAILED 전이가 큐 대기만큼 늦어진다)**: 지연 자체는 확인했습니다(AI 정지 후 **3.6~3.9초**, 5초 데드라인보다 먼저. `docker pause` 조건). **큐 길이와의 관계는 보지 못했습니다.**
- 🆕 **설계에 없던 관측**: AI가 실제로 회복된 뒤에도 서킷이 다시 `CLOSED`로 돌아오기까지 **~10~12초**가 걸립니다(`waitDurationInOpenState=10s` + half-open 시도). 그동안은 정상 요청도 거절될 수 있습니다.
- 🆕 `docker pause`(정지)는 SIGKILL과 달리 **컨테이너를 재기동시키지 않습니다**(`RestartCount` 계속 0). `ai-channel-pool-hardening.md §2-4`의 재기동 시나리오와는 다른 장애입니다.

상세: `../../loadtest/results/async-pool-2026-08-28/README.md` (저장소에 없음)

---

## 8. 정할 것

- [x] ~~**시작할지**~~: **2026-08-28에 시작해 끝냈습니다(로컬).**
- [x] ~~**0단계만 먼저 할지**~~: 0-a·0-b를 끝냈습니다.
- [x] ~~**결과 위치**~~: 관례대로 `loadtest/results/async-pool-2026-08-28/`.
- [x] ~~**H1(큐 길이)을 다른 방법으로 다시 잴지**~~: #667(2026-09-04)이 코드 원인(`@Lazy`)을 고친 뒤
      2026-09-07에 다시 쟀습니다. [`async-pool-2026-09-07/README.md`](../../loadtest/results/async-pool-2026-09-07/README.md).
- [x] ~~**측정 스크립트의 로그 경합 버그를 고쳐 다시 잴지**~~: 2026-09-07 재측정 때 파일을 나누는 방식으로
      고쳤고 15/15를 빠짐없이 기록했습니다(수치를 말할 수 있게 됨).
- [x] ~~**`@Async`가 `applicationTaskExecutor`를 쓰지 않는 원인을 찾아 고칠지**~~: 이슈 [#684](https://github.com/Shadowfit/init/issues/684)로 등록해
      2026-09-07에 닫았습니다.
- [x] ~~**완화책을 넣을지**~~: 2026-12-02에 큐 상한 100과 `CallerRunsPolicy`를 넣기로 정했습니다
      (`AsyncConfig`, `application.yml`).

---

## 결정 로그

- 2026-08-11: 설계 초안을 썼습니다. **실행은 아직 하지 않았습니다.** 가설 3개와 **틀렸다고 볼 조건 5개**를 먼저 정했습니다.
  설계 중에 방향이 한 번 바뀌었습니다. 처음에는 «큐가 끝없이 커진다»만 가설로 뒀지만,
  서킷브레이커가 **큐로 들어오는 양이 아니라 비우는 속도**에 영향을 준다는 것을 확인하고
  **«두 장치가 함께 있을 때»로** 질문을 바꿨습니다(§1 H2).
  H1(Boot 기본값)은 널리 알려진 이야기일 뿐이라 **미검증으로 표시**하고 0단계로 나눴습니다.
  §8 미결정 5건.
- 2026-08-11(**0-a 완료**): H1을 **앱을 띄우지 않고 확정**했습니다. jar 바이트코드에서
  `queueCapacity=2147483647 · coreSize=8 · maxSize=2147483647`을 읽었고, Boot 프로퍼티 설명에도
  *"Ignored if the queue is unbounded"*라고 적혀 있는 것을 확인했습니다.
  덮어쓴 설정이 없다는 것도 전부 확인했습니다(yml·properties·executor 빈·virtual threads).
  함께 알게 된 것: **`max-size`는 바꿔도 효과가 없습니다.** 큐가 무제한이면 무시되므로
  완화할 때 바꿀 것은 `queue-capacity` 하나입니다.
  남은 것은 0-b(런타임 비교, 부하 없음)와 §3의 2단계 본 실험입니다.
- 2026-08-13(**0-b 완료**): **런타임에 `applicationTaskExecutor` 지표가 없습니다.**
  계측된 executor는 `taskScheduler` 하나뿐이고 `applicationTaskExecutor`는 0회 나옵니다.
  원인은 빈 정의의 **`@Lazy`**(바이트코드 확인)로, 첫 `@Async` 호출 전까지 빈이 없습니다.
  **0-a의 설정값이 런타임에도 그런지는 아직 확인하지 못했습니다.** 0-b에서 알아낸 것은 «다르다»가 아니라
  **«아직 만들어지지 않았다»입니다**. `/actuator/metrics`는 401이라
  샘플러가 `/actuator/prometheus`를 폴링해야 한다는 것도 알게 됐습니다.
  **이 확인으로 §2 표의 한 줄이 틀린 것을 알았고 본 실험 절차가 세 군데 바뀌었습니다.**
  빈을 먼저 만드는 단계 추가, 초기화 절차의 전제 변경, `@Lazy`를 결과에 영향을 주는 것 목록에 추가입니다.
  📌 문서에 «`shadowfit-backend`가 떠 있지 않다»고 적은 것도 사실과 달랐습니다(실제로는 4시간째 떠 있었음).
- 2026-08-28(**본 실험 완료, 로컬**): 사용자 승인으로 시작했습니다. 계획한 큐 샘플러(§2)를 만들다가
  **0-b보다 더 나쁜 사실**을 확인했습니다. 세션을 실제로 시작해 `@Async` 빈을 만든 뒤(202,
  `IN_PROGRESS` 정상 생성)에도 `applicationTaskExecutor`가 `/actuator/prometheus`·
  `/actuator/metrics`에 **한 번도 나오지 않습니다**(동시 20개로 다시 확인해도 같음). 이슈
  [#582](https://github.com/Shadowfit/init/issues/582)로 등록했습니다.
  큐 길이를 잴 수 없어 대신 **서킷브레이커 상태**와 **세션 FAILED 전이**로 6회(A B/B A/A B)
  실험했습니다. AI 정지(`docker pause`) 후 세션이 **3.6~3.9초** 만에 FAILED로
  바뀌었고(5초 데드라인보다 먼저), 서킷은 **5~6초**에 OPEN 됐습니다(설정 `minimumNumberOfCalls=5`와 맞음).
  회복한 뒤 서킷이 다시 `CLOSED`로 돌아오기까지 **~10~12초**가 걸린다는 것도 새로 알게 됐습니다.
  `docker pause`는 SIGKILL과 달리 컨테이너를 재기동시키지 않습니다(RestartCount 계속 0).
  🔴 **측정 스크립트의 로그 경합 버그**로 측정마다 정확한 동시 요청 수는 세지 못했습니다(DB를 모두 확인해
  실제 요청은 다 들어간 것을 확인했고 서버 결함은 아닙니다). **H1(큐가 실제로 자라는가)은 여전히
  답하지 못했습니다.** 이번에 알게 된 것은 «이 방법으로는 잴 수 없다»는 것입니다.
  상세: `../../loadtest/results/async-pool-2026-08-28/README.md` (저장소에 없음).
  완화책을 넣을지는 정하지 않았습니다.
- 2026-09-07(**H1 재측정 완료**): #667(2026-09-04, `ca1ae4f2`)이 `applicationTaskExecutor`를
  non-lazy로 고쳐 계측 문제(#582)도 함께 풀린 것을 확인하고 다시 쟀습니다. 원래
  측정 스크립트(병합하지 않은 `measure/async-pool-backpressure-r2` 브랜치)를 `git show`로 꺼내 쓰되,
  로그 경합 버그를 고치고(파일 분리) 큐 폴러(확인된 지표명 `executor_queued_tasks` 등)를 추가했습니다.
  **결과: AI가 멈춘 상태에서도 6회 모두 큐·활성 스레드·풀 크기가 0.0에서 움직이지 않았습니다.** 직접 호출
  테스트로 원인을 더 살펴보니 **`@Async`가 `applicationTaskExecutor`를 아예 거치지 않고 있었습니다**
  (`executor_completed_tasks_total`이 실행 뒤에도 0이고, 로그의 스레드 이름이
  `TaskExecutor-77`→`92`로 코어 8개를 다시 쓰지 않고 계속 올라감. 무제한 대체 실행기가 쓰이는
  모습). H1은 «틀림»으로 판정하되, 원인은 «무언가가 큐를 막는다»가 아니라 «이 경로가 그 큐를
  쓰지 않는다»입니다. 무제한 큐보다 **무제한 스레드 생성**이 실제 위험일 수 있다는,
  설계할 때는 없던 새 결함입니다. H2(서킷 5~6초 OPEN)와 H3(FAILED 2.7~4.2초 전이)는 앞 측정과
  맞게 재현됐습니다. 상세: [`../../loadtest/results/async-pool-2026-09-07/README.md`](../../loadtest/results/async-pool-2026-09-07/README.md).
  원인 확인·이슈 등록·완화책은 미결정으로 남겼습니다.
- 2026-12-26(문서 정리): 이슈 #684가 닫히고 큐 상한과 `CallerRunsPolicy`가 들어간 것을 코드로 확인해 §8을 정리했습니다.