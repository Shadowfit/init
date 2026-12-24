# `applicationTaskExecutor` 큐 길이를 수집하는 방법

작성일: 2026-08-28
상태: **해결됨.** `/actuator/prometheus`에서 `executor_queued_tasks{name="applicationTaskExecutor"}`를 볼 수 있습니다. 아래 §2~§5의 방법 비교는 해결 전에 쓴 기록입니다
갱신: 2026-09-07. **수집 문제는 이미 해결돼 있었는데 문서가 늦었습니다.** 이 문서에서 비교한 "①JMX
②디버그 엔드포인트 ③`@Lazy` 제거" 중 **③이 다른 목적의 PR(#667, `ca1ae4f2`,
2026-09-04)에 이미 들어가 있었습니다.** `AsyncConfig.java`에서 `applicationTaskExecutor`를 non-lazy
빈으로 직접 정의하도록 고쳤고 회귀 테스트(`ApplicationTaskExecutorMetricsTest`)도 있습니다.
그래서 §2~§5의 "수집 방법을 새로 골라야 한다"는 전제는 **이제 맞지 않습니다**(2026-09-07 측정으로 확인).
이 지표로 원래 실험(H1)을 다시 측정했고 결과는
[`../../loadtest/results/async-pool-2026-09-07/README.md`](../../loadtest/results/async-pool-2026-09-07/README.md)에 있습니다.
**6회 모두 큐 길이가 0이었고, `@Async`가 이 executor를 아예 쓰지 않는다는 새 결함을 찾았습니다.**
①JMX와 ②디버그 엔드포인트 비교는 새 결함과 관련이 없어 참고 자료로만 남깁니다.
갱신: 2026-12-11. **«@Async가 이 풀을 쓰지 않는다»는 결함도 해결했습니다.** `ExerciseAnalysisService`의 `@Async("applicationTaskExecutor")`
로 풀을 지정하고, 큐 상한(100)과 넘칠 때 쓰는 CallerRuns, `shadowfit.async.caller_runs` 카운터를 넣었습니다(문서 38 D6, 2026-12-02).
대시보드에는 `shadowfit-backend`의 «스레드 풀 · 캐시 · DB TPS» 줄에 «@Async 풀»·«@Async 큐 넘침» 패널을 추가했습니다(#679).
대상: `applicationTaskExecutor`(Boot 자동 구성 `@Async` 풀)의 큐 길이·워커 수 계측
관련 문서: [`./async-pool-backpressure-experiment.md`](./async-pool-backpressure-experiment.md)(지표가 없어 H1을
판정하지 못한 원래 실험) · 이슈 [#582](https://github.com/Shadowfit/init/issues/582) ·
[[feedback_no_arbitrary_threshold_values]] · [[feedback_user_decides_not_claude]]

---

## 0. 이 문서를 쓴 이유

`async-pool-backpressure-experiment.md`의 2026-08-28 본실험에서 H1(큐 상한 없음)을 재려고 했지만
큐 길이를 볼 방법이 없었습니다. 세션을 시작해 `@Async` 빈을 만든 뒤에도
`applicationTaskExecutor`가 `/actuator/prometheus`·`/actuator/metrics`에 **한 번도 나오지 않았습니다**
(이슈 [#582](https://github.com/Shadowfit/init/issues/582)). 그 실험의 §8에 "H1을 다른 채널로
다시 잴지"가 미결정으로 남아 있어 이 문서에서 수집 방법을 설계합니다.

---

## 1. 원인

`AsyncConfig.java`(1~29줄 전체)에는 `@Bean ThreadPoolTaskExecutorCustomizer`
하나만 있고 `applicationTaskExecutor` 빈은 정의하지 않습니다(주석에도
"Boot가 자동 구성하는 `applicationTaskExecutor`를 커스터마이즈하는 방식"이라고 적혀 있습니다).
자동 구성 클래스(`TaskExecutorConfigurations$TaskExecutorConfiguration`)의 빈 정의에는
`@Lazy`가 붙어 있어 **첫 `@Async` 호출 전까지 빈이 만들어지지 않습니다.** Micrometer의
executor 바인더는 컨텍스트 리프레시 시점에 있는 `Executor` 빈을 찾아 등록하는
것으로 보입니다(코드로 확인하지 않은 추정이고 async-pool 문서에도 추정이라고 적었습니다).
그 시점에 빈이 없으면 나중에 만들어져도 등록되지
않습니다. **요약하면 `@Lazy` 때문에 Micrometer가 이 풀을 자동으로 수집하지 못합니다.**

---

## 2. 수집 방법 후보 셋

### ① JMX로 `ThreadPoolExecutor` 직접 노출

`applicationTaskExecutor` 빈을 주입받아(`@Qualifier("applicationTaskExecutor")`)
`ThreadPoolTaskExecutor.getThreadPoolExecutor()`로 `java.util.concurrent.ThreadPoolExecutor`를
꺼낸 뒤 `MBeanExporter`나 `ManagementFactory.getPlatformMBeanServer().registerMBean(...)`으로
MBean을 등록합니다.

| | |
|---|---|
| 장점 | 표준 JMX 도구(JConsole·VisualVM)로 실시간으로 볼 수 있음. Micrometer를 거치지 않아 `@Lazy`의 영향을 받지 않음 |
| 단점 | **이 프로젝트에는 원격 JMX 접근이 없음.** `application.yml`에서 관리 포트(9090)를
       내부망에만 연 이유(외부에 지표가 새는 것을 막음, §[6] 주석)와 반대로 JMX 원격
       포트를 새로 열어야 함. SSH 터널을 쓸 수는 있지만 **측정 한 번을
       위해 배포 구성에 포트를 더 여는 것**이라 이 실험(짧은 폴링, 6회)에 비해 부담이 큼 |
| 코드 변경량 | 새 `@Configuration` 클래스 하나(빈 주입 + MBean 등록), 수 줄 |

### ② 임시 디버그 엔드포인트

기존 관리 포트(9090)에 새 액추에이터 엔드포인트나 일반 `@RestController`를 하나 추가해
`((ThreadPoolTaskExecutor) applicationTaskExecutorBean).getThreadPoolExecutor()`의
`getQueue().size()`·`getActiveCount()`·`getPoolSize()`를 JSON으로 반환합니다.

| | |
|---|---|
| 장점 | 기존 9090 포트와 화이트리스트를 그대로 씀(새 포트·새 인프라 없음). `curl`로 폴링하면
       되므로 rig을 거의 바꾸지 않음. async-pool 실험의 서킷브레이커 폴링(`/actuator/circuitbreakers`)과
       같은 방식 |
| 단점 | **운영 코드에 "임시" 진단용 엔드포인트가 남음.** 실험이 끝난 뒤 지우지
       않으면 아무도 모르는 디버그 경로가 되고, 지우면 다음에 필요할 때 다시 만들어야 함.
       인증도 새로 정해야 함. 화이트리스트에 넣으면 인증 없이 큐 길이가
       드러나고, 기존 Bearer 인증을 쓰면 async-pool rig처럼 토큰을 매번
       넣어야 함 |
| 코드 변경량 | 컨트롤러 클래스 하나(또는 기존 액추에이터 엔드포인트에 커스텀 `@Endpoint` 추가),
       10~20줄. **가장 적음** |

### ③ `@Lazy` 제거 (원인 수정)

`TaskExecutorConfigurations$TaskExecutorConfiguration`은 Boot 내부 클래스라 직접 고칠 수 없습니다.
대신 `AsyncConfig`에서 `applicationTaskExecutor`라는 이름으로 **빈을 직접 정의**하고(지금의 커스터마이저
방식 대신) `@Lazy`를 붙이지 않으면 Micrometer가 기동할 때부터 수집합니다.

| | |
|---|---|
| 장점 | Micrometer·`/actuator/prometheus`를 그대로 씀. 새 엔드포인트·새 포트가 없음. 회귀
       테스트와 모니터링에도 계속 남아 다음에도 쓸 수 있음 |
| 단점 | **다른 방법으로 돌아가는 것이 아니라 원인을 고치는 것**이라
       #582를 "다른 채널이 필요한 계측 결함"이 아니라 "고칠 수 있는 결함"으로 다시 분류해야
       함. 부작용도 있음. `@Lazy`는 쓰기 전까지 스레드 풀을 만들지 않으려는
       것이라, 없애면 **풀을 만드는 비용이 앱 기동 시점으로 옮겨 감**(async-pool
       문서 §3 1단계에도 첫 요청에서 풀 생성 비용이 든다고
       적혀 있음. 비용이 없어지지 않고 시점만 바뀜). 비용이 얼마인지는
       **측정하지 않음** |
| 코드 변경량 | `AsyncConfig`에 `@Bean(name = "applicationTaskExecutor") @Primary` 형태로
       executor를 직접 정의(Boot 기본값을 그대로 옮기면 동작은 같음). 수십 줄이고,
       **`AsyncConfig.java`의 주석**("별도 executor 빈을 새로 정의하지
       않는다")과 반대되는 변경이라 문서와 주석도 함께 고쳐야 함 |

---

## 3. 비교 요약

| | ① JMX | ② 디버그 엔드포인트 | ③ `@Lazy` 제거 |
|---|---|---|---|
| 새 인프라(포트 등) | 필요(원격 JMX) | 불필요 | 불필요 |
| 코드 변경량 | 적음 | **가장 적음** | 중간, 주석·설계 문서도 같이 |
| 실험 종료 후 정리 | MBean 등록 코드 제거 | 컨트롤러 제거 | **되돌리지 않음(계속 수집)** |
| 성격 | 우회 | 우회 | 원인 수정 |
| 측정하지 않은 부작용 | 없음(관찰만 추가) | 없음(관찰만 추가) | 기동이 늦어지는 정도를 모름 |

**추천은 ②(임시 디버그 엔드포인트)입니다.** 6회만 하는 단발 측정이라 ①의 새 인프라나
③의 영구적인 코드 변경(+ 기동 비용 이동)까지 할 이유가 약합니다. ②는 async-pool
rig에서 이미 하고 있는 "액추에이터를 짧은 간격으로 직접 폴링"(§4-2)에 항목 하나만
추가하면 됩니다. **다만 추천일 뿐 결정은 아닙니다.** 어떤 방법을 쓸지는 사용자가
확인한 뒤 적습니다([[feedback_user_decides_not_claude]]).

---

## 4. 재실험 계획 (수집 방법을 정한 뒤)

`async-pool-backpressure-experiment.md` §3 2단계(조건 A/B, 3회씩 순서를 바꿔 실행)를 그대로 씁니다.
새 판정 기준은 만들지 않고 큐 샘플러 하나만 추가합니다.

- 폴링 대상에 새 경로(②를 채택하면 `GET /internal/debug/executor` 같은 경로)를 추가합니다
- §4-2(프로메테우스 스크레이프 간격보다 짧은 변화는 볼 수 없음)의 주의가 그대로 적용됩니다. **액추에이터를
  짧은 간격으로 직접 폴링**해야 급격한 변화(H2에서 묻는 "서킷 OPEN 전 큐 성장")를 볼 수 있습니다. 간격은
  폴링이 측정에 영향을 주지 않는 수준에서 골라야 합니다(§4-2 "샘플러 자체가 부하다"). 구체적인
  숫자는 여기서 정하지 않고 새 rig을 만들 때 정합니다
- §4-1(물리 2코어)의 영향도 그대로입니다. 절대 큐 길이는 인용하지 않고 동작 방식과 조건 사이의
  차이만 봅니다
- rig의 로깅 경합 버그(§8 미결정 두 번째 항목, 회차별 동시 요청 수를 세지 못한 문제)는 이
  재실험과 **별개로 결정**합니다

---

## 5. 미결정 (당시 기록)

- [ ] **수집 방법 선택**: ①/②/③ 중 하나. §3의 추천은 ②지만 결정은 아닙니다
- [ ] **재실험 여부·시점**: 수집 방법을 정한 뒤에도 따로 확인이 필요합니다
- [ ] **rig 로깅 경합 버그 수정 여부**: §4에 적은 대로 수집 방법과 별개입니다

---

## 결정 로그

- 2026-08-28: 설계 초안. `AsyncConfig.java`를 다시 읽어 `@Lazy` 때문에 Micrometer가 이 풀을 자동으로
  수집하지 못하는 것을 확인하고, 수집 방법 셋(JMX·디버그 엔드포인트·`@Lazy`
  제거)을 비교했습니다. ②(디버그 엔드포인트)를 추천했지만 수집 방법과 재실험
  여부는 정하지 않았습니다.
