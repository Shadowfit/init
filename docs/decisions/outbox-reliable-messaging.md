# 세션 종료 통보가 유실되지 않게 하기(E1)

> **2026-12-26 기준 안내** (코드로 확인했고 새로 측정하지는 않았습니다. 본문은 2026-06~09에 쓴 기록입니다)
>
> - **구현된 상태**: §4의 설계가 코드에 있습니다. §1·§3-2-1에서 «현재»라고 적은 것은 아웃박스를 넣기 전 코드이고, 줄 번호도 그때 기준입니다.
> - **이벤트 종류**: 지금은 6개입니다(`STOP_ANALYSIS`·`REATTACH_ANALYSIS`·`PUSH_NOTIFICATION`·`SESSION_COMPLETED`·`GENERATE_WEEKLY_REPORT`·`PURGE_MEMBER_DATA`). 우리 밖의 서비스를 부르는 `GENERATE_WEEKLY_REPORT`([`report-generation-llm.md`](./report-generation-llm.md) §5-2)와 `PUSH_NOTIFICATION`([#1664](https://github.com/Shadowfit/init/issues/1664), 2026-12-30)은 발행기가 따로 있습니다. 탈퇴 삭제 `PURGE_MEMBER_DATA`도 2027-01-01에 따로 뺐습니다. 이벤트 하나가 좌표 수만 행이나 사진 20여 장을 지워, 그동안 종료 알림과 재연결이 기다렸기 때문입니다.
> - **오래된 행 정리(§4-1-2)**: `OutboxRetentionCleaner`가 `SENT`는 7일, `FAILED`는 90일이 지나면 지웁니다(2026-11-19 확정, [`outbox-retention-cleanup.md`](./outbox-retention-cleanup.md)).
> - **스케줄러 중복 실행(§4-3의 T3)**: ShedLock을 넣어 `SessionTimeoutScheduler`와 `PoseDataPartitionScheduler` 등에 적용했습니다. 본문의 «현재 의존성 없음»은 지난 내용입니다.
> - **AI 재시작(§3-2)**: AI의 세션 상태는 지금도 메모리에만 있습니다. 다만 저장된 회차가 있으면 세션을 `COMPLETED`로 끝냅니다(`finishWithoutAi`).
> - **MySQL**: 지금 버전은 8.4입니다. §4-1-3의 EXPLAIN은 8.0.46에서 본 결과입니다.

작성일: 2026-06-12 / **전면 재작성: 2026-07-29**(실제 코드와 다시 비교 — §1 피해 설명 정정, 서킷 스킵 경로 추가, outbox의 한계 명시)
상태: **구현·측정 완료 (2026-07-29, PR #60·#63·#67)** — §7 미결정 8건 확정 → 구현 → §6 실측까지 마침. **"통보 유실 0"은 실측으로 확인했습니다. 단 네트워크 단절·서킷 OPEN 시나리오에 한하며, AI 프로세스 재시작 시엔 통보가 전달돼도 분석 결과는 유실됩니다(§3-2·§6-2)** ([[feedback_user_decides_not_claude]], [[feedback_decision_doc]])
대상: 백엔드(Spring) 신입 포트폴리오 — 대표 주제(세션 분산 정합성)와 직접 관련
관련: [`portfolio-narrative.md`](../portfolio/portfolio-narrative.md)(§1 헤드라인·§3 보강), [`failure-modes.md`](../portfolio/failure-modes.md)(E1·E2·C4·T3), [`observability-correlation-id.md`](./observability-correlation-id.md), [`db-portfolio-roadmap.md`](./db-portfolio-roadmap.md)

---

## 0. 목적

> **"사용자는 운동을 끝냈는데, 그 사실을 FastAPI에 알리는 통보가 유실되어 분석 결과를 끝내 받지 못하는 것"을 막습니다.**

유실 0(송신 at-least-once) + 멱등 수신(이미 있음) = **effectively exactly-once — 단, "통보의 전달"에 한해서입니다.**

> ⚠️ 이 보장의 범위는 좁습니다. **AI가 그 세션 상태를 갖고 살아 있는 동안**에만 분석 결과까지 받을 수 있습니다. AI 프로세스가 재시작하면 통보는 정확히 한 번 전달되지만 **분석 결과는 받지 못하고 세션은 FAILED로 남습니다**(§3-2). 즉 outbox가 보장하는 것은 *메시지 전달의 exactly-once* 이지 *분석 결과의 exactly-once* 가 아닙니다. 네트워크 장애와 AI 재시작은 결과가 다른 사건이므로 §6 측정에서도 구분합니다.

---

## 1. 문제: dual-write (실코드 기준, 2026-07-29 재대조)

`endSession` 한 번에 **두 곳에 씁니다**:

| | 쓰기 대상 | 수단 | 원자성 |
|---|---|---|---|
| write 1 | MySQL (`exercise_sessions.end_time`) | `@Transactional` commit | ✅ |
| write 2 | FastAPI (분석 중단 통보) | gRPC `StopAnalysis` | ❌ |

현재 흐름 (`SessionService.endSession:192-218`):

```text
endSession  @Transactional
  session.setEndTime(...); saveAndFlush()      // write 1 — :206-207
  registerSynchronization { afterCommit() {    // :210 — 커밋 확정 후. 순서는 잘 잡음
      analysisService.stopAnalysis(sessionId)  // write 2 (gRPC) — :214
  }}
```

### 1-1. ⚠️ 정정: endSession은 상태를 COMPLETED로 바꾸지 않습니다

이 문서의 이전 버전은 문제를 *"MySQL은 COMPLETED인데 FastAPI는 orphan IN_PROGRESS"* 로 적었습니다. **실코드와 다릅니다.** `endSession`은 `end_time`만 찍고 `status`는 **`IN_PROGRESS` 그대로 둡니다**(:206-207). `COMPLETED`로의 전이는 오직 AI의 `CompleteAnalysis` 콜백이 합니다(`SessionService.applyComplete`).

> 이 문서를 쓸 당시엔 앱이 직접 완료를 보고하던 두 번째 경로(`ExerciseAnalysisService.applyCompleteFromApp`)도 있었으나, 호출하는 곳이 없어 이슈 #179에서 제거했습니다. 아래 내용은 그대로 맞고, 전이 경로는 하나로 줄었습니다.

그리고 AI 쪽을 보면 **`CompleteAnalysis`를 일으키는 것은 `StopAnalysis`뿐입니다**(`ai-server/app/grpc/exercise_servicer.py:102-129` — Stop 수신 → 누적 rep으로 통계 산출 → 별도 스레드로 Spring 콜백). AI에는 자체 타임아웃도, 세션 상태 TTL도 없습니다(`session_state.py` — `remove()`는 Stop 경로에서만 불립니다).

**따라서 통보 1건이 유실되면 실제로 벌어지는 일은 "불일치"에서 끝나지 않습니다:**

```text
통보 유실
  → AI 는 세션이 끝난 줄 모름 → CompleteAnalysis 영영 안 옴
  → DB 세션은 IN_PROGRESS 로 방치 (end_time 만 찍힌 채)
  → 예상시간+30분 뒤 SessionTimeoutScheduler 가 FAILED 로 걷어감 (:54, markAsFailedIfStillInProgress:254)
  → 사용자가 실제로 한 운동이 "실패"로 기록되고 reps/sync 결과는 소실
  → AI 프로세스엔 SessionState 가 영구 잔류 (메모리 누수 = E2)
```

즉 E1의 실제 피해는 두 DB의 값이 다른 것이 아니라 **사용자 운동 결과가 영구히 사라지고 FAILED로 잘못 기록되는 것**입니다. `failure-modes.md`의 **C4와 같은 사건**입니다.

### 1-2. ⚠️ 유실 경로는 `onError` 말고 하나 더 있다 (서킷 스킵)

`stopAnalysis` (`ExerciseAnalysisService:248-278`):

```java
CircuitBreaker cb = aiCircuitBreaker();
if (!cb.tryAcquirePermission()) {                       // :257
    log.warn("AI 서버 서킷브레이커 OPEN — 중단 요청 스킵");  // :258  ← 아예 안 보냄
    return;                                             // :259
}
...
getAuthenticatedStub().stopAnalysis(request, CorrelationIds.preserving(new StreamObserver<>() {
    onError(Throwable t) {
        cb.onError(...);                                // :271 — 서킷브레이커에는 기록
        log.error("AI 서버 중단 실패: {}", t.getMessage()); // :272 — 여전히 로그만
    }
}));
```

유실 경로가 **둘**입니다:

| 경로 | 위치 | 현재 처리 | 심각도 |
|---|---|---|---|
| ① gRPC 실패/데드라인 | `onError:270-273` | 로그 + 서킷 기록만 | 복구 없음 |
| ② **서킷 OPEN → 송신 자체 스킵** | `:257-260` | `log.warn` 후 `return` | **복구 없음. 더 나쁨** |

②가 더 나쁜 이유: 서킷이 열려 있을 때는 **AI가 실제로 죽어 있어 통보가 가장 많이 쌓이는 때**입니다. 그때 통보를 모두 버립니다. 게다가 `startAnalysis` 쪽은 같은 서킷 스킵에서 `markAsFailedIfStillInProgress`로 **사용자 피드백을 앞당기는 보상 처리**를 하는데(`:206-215`), `stopAnalysis`엔 그 보상조차 없습니다. 알림 없이 사라지고 30분 뒤 타임아웃만 남습니다.

> 관측성 작업(2026-07-28)으로 이 로그들에 **cid가 붙게 됐지만**, 그건 실패를 더 잘 보이게 했을 뿐 **복구하지는 않습니다.** 문제는 그대로입니다.

### 1-3. 이미 갖춘 것

수신측 멱등성 — `SessionService.applyComplete`가 `if (status == COMPLETED) return`(first-write-wins). **중복 통보는 안전합니다. 그래서 송신만 보강하면 됩니다.**

> `afterCommit`을 쓴 것은 **맞습니다**(커밋 전에 보내면 "통보는 갔는데 DB 롤백"이 되어 더 나쁩니다). 순서는 맞고, **두 번째 write가 실패했을 때 복구하지 못하는 것**만 남았습니다.

---

## 2. 대안 비교 ★

| # | 방식 | 핵심 아이디어 | dual-write 해소 | 크래시 안전 | 비용 | 평가 |
|---|---|---|---|---|---|---|
| A | **트랜잭셔널 Outbox + 폴링 발행기** | 보낼 통보를 같은 트랜잭션에 행으로 INSERT, 별도 잡이 전달 보장 | ✅ | ✅ | 중 | **⭐ 추천** |
| B | 동기 재시도 (`@Retryable`/afterCommit 내 재시도) | gRPC 실패 시 바로 N회 재시도 | ❌ | ❌ | 저 | 부족함. 크래시 시 유실 |
| C | 상태기반 리컨실리에이션(sweep 잡) | 메시지를 안 적고 **어긋난 상태를 주기적으로 찾아 고침** | ✅(우회) | ✅ | 중 | 유력 2순위 |
| D | 영속 메시지 브로커(Kafka/SQS) | gRPC 대신 큐에 발행 | ❌(여전히 dual-write) | — | 고 | 단독으론 문제 그대로 |
| E | 2PC / XA 분산 트랜잭션 | DB+gRPC를 한 원자 단위로 묶음 | ✅(이론) | — | 고 | 교과서적 기각 |
| F | 현행 유지 (타임아웃 스케줄러 세이프티넷) | 아무것도 안 함 | ✗ | — | 0 | 비교 기준 |

### A. 트랜잭셔널 Outbox (추천)
- write 2를 "지금 gRPC"에서 → **"같은 트랜잭션 안 `outbox_events` INSERT"로** 바꿉니다. 둘 다 MySQL이라 원자적 커밋.
- 별도 `@Scheduled` 발행기가 `PENDING`을 폴링 → gRPC 송신 → 성공 시 `SENT`, 실패면 남겨 두고 다음에 재시도. **크래시해도 PENDING 행이 DB에 남아 재시작 후 이어 전달**(at-least-once).
- **§1-2의 두 경로를 모두 해결합니다.** 서킷 OPEN이면 `return` 대신 그냥 다음 폴링에 재시도. 서킷과 outbox가 서로 보완(서킷=빠른 실패, outbox=지연 후 전달).
- 단점: 테이블 1 + 발행기 1 추가. 폴링 간격만큼 통보 지연.

### B. 동기 재시도: 왜 부족한가
- `onError`에서 N회 재시도는 일시 장애에는 효과가 있지만 **재시도 중 인스턴스가 죽으면 "보낼 일"이 메모리에서 사라집니다**. 서킷 OPEN 구간(§1-2 ②)은 재시도해봐야 계속 거부라 애초에 못 풉니다.
- outbox의 핵심은 재시도가 아니라 **보낼 일을 DB에 남기는 것**입니다.

### C. 상태기반 리컨실리에이션: 유력한 2순위
- 보낼 메시지를 적지 않고 **"end_time은 찍혔는데 아직 IN_PROGRESS인 세션"을 주기적으로 쿼리해 다시 통보**. §1-1대로라면 이 조건은 **기존 컬럼만으로 판별 가능** — 이전 버전은 "플래그 컬럼이 필요하다"고 봤지만 필요 없습니다.
- 이미 있는 `SessionTimeoutScheduler`가 *비슷한 방식*이라 재활용할 수 있습니다.
- 단점: 통보 재시도 횟수·백오프를 세션 테이블에 넣게 되고(사실상 outbox-lite), 도메인 쿼리에 정합성 로직이 섞이며, 통보 타입이 늘면(향후 다른 이벤트) 확장이 안 됩니다.
- **차이**: outbox=**로그 기반**(보낼 것을 명시 기록, 순서·타입 확장 쉬움) vs 리컨실리에이션=**상태 기반**(현재 상태 차이를 역산, 테이블 안 늘지만 도메인에 결합).

### D. 메시지 브로커: 오해 주의
- Kafka/SQS를 써도 **dual-write는 풀리지 않습니다**. "DB commit + 브로커 enqueue"가 여전히 두 시스템. **브로커는 보통 outbox가 *공급*하는 하류**(outbox→Debezium→Kafka).
- **서로 다른 것(경쟁 관계 아님)**: outbox=*패턴*, Kafka=*인프라*. 본 프로젝트는 통보 대상이 **FastAPI 단일·팬아웃 소비자 없음** → 브로커 자리를 gRPC 직접 호출이 대신(이 규모에는 브로커가 필요 없습니다). **dual-write를 푸는 것은 브로커가 아니라 outbox입니다.**

### E. 2PC/XA: 왜 안 하나
- FastAPI/gRPC가 XA 참여자가 아니고, blocking·코디네이터 SPOF·운영 복잡도로 현업에서 잘 쓰지 않습니다. 채택하지 않습니다.

### F. 현행 유지: 비교 기준
- 타임아웃 스케줄러가 orphan을 FAILED로 **수렴은 시킵니다**. 하지만 §1-1대로 결과를 받는 것이 아니라 **포기로 처리**하는 것이라, 실제로 한 운동이 FAILED로 남습니다. E1은 해결되지 않습니다.

---

## 3. 추천: 순수 A(Outbox) + 내장 FAILED 처리. C는 확장 옵션

| | |
|---|---|
| **1차** | **A 트랜잭셔널 Outbox + 폴링 발행기만.** 대표 주제와 직접 관련 있고, 널리 쓰이는 패턴이며, exactly-once를 갖춥니다. **보내는 경로가 하나입니다.** |
| **내장** | 발행기가 `retry_count > N`이면 **`status=FAILED` + 로그/지표** 한 줄. 별도 잡 없이 독(poison) 메시지·영구 실패 처리. |
| 확장 옵션 | C(별도 리컨실리에이션 잡)는 **더 필요해질 때를 위해 문서에만**(§3-1). 구현 보류. |
| 안 함 | D(브로커)·E(2PC) — 도메인 규모 대비 과설계, 개념 언급만. |

### 3-1. 왜 A+C 결합을 *1차에서* 안 하나

- **책임 경계 흐려짐**: 발행기(A)와 리컨실리에이션(C)이 같은 세션을 동시에 통보 → 중복 폭증 위험.
- **기준이 되는 상태가 둘**: A는 `outbox_events.status`, C는 도메인 상태를 봅니다. 둘이 어긋나면 새로운 정합성 문제가 생깁니다.
- **코드·테스트 2배**: 이 규모에 비해 과한 설계입니다.

**C가 실제로 필요한 경우는 "독 메시지/영구 실패" 하나뿐**인데, 위의 *내장 FAILED 처리* 한 줄로 더 간단히 해결됩니다.

| 장애 상황 | A만으로 충분? |
|---|---|
| FastAPI 일시 장애(초~분) | ✅ 발행기 재시도로 해결 |
| **서킷 OPEN 구간**(§1-2 ②) | ✅ 스킵 대신 PENDING 유지 → 서킷 닫히면 전달 |
| FastAPI 장기 장애 | ✅ PENDING 누적 → 복구 시 전송 |
| 독 메시지(영영 실패) | ⚠️ *내장 FAILED+지표*로 처리. 별도 C 불필요 |
| **AI 프로세스 재시작**(§3-2) | ❌ **outbox로도 못 고침** |

### 3-2. ⚠️ outbox로 해결되지 않는 것

AI의 세션 상태는 **프로세스 in-memory**다(`session_state.py`, 무-TTL 무-영속). 그래서:

```text
endSession → outbox INSERT ✅   (신호는 안전하게 보존됨)
       ⋮   AI 프로세스 재시작 (배포·OOM·크래시)
발행기 재전송 → StopAnalysis 도착
       → get_registry().remove(sid) 가 None      (exercise_servicer.py:107)
       → StopResponse(success=false, "진행 중인 세션을 찾을 수 없습니다")
       → CompleteAnalysis 는 영영 안 옴 → 결과는 그대로 유실
```

**outbox는 "신호의 전달"을 보장할 뿐 "AI 분석 상태의 내구성"을 주지 않습니다.** outbox의 결함이 아니라 **원래 다루는 범위 밖**입니다(해결하려면 AI 쪽 상태를 저장해야 하며, 별도 작업입니다).

#### 3-2-1. ⚠️ 이미 알림 없이 유실되고 있습니다

`stopAnalysis`의 `onNext`(`ExerciseAnalysisService:265-267`)가 **`value.getSuccess()`를 보지 않는다**:

```java
public void onNext(StopResponse value) {
    cb.onSuccess(...);                         // :266 — success=false 인데 "성공"으로 기록
    log.info("AI 서버 응답: {}", value.getMessage());  // :267 — INFO 한 줄로 끝
}
```

~~AI가 재시작돼 세션을 잃은 상태에서 Stop이 도착하면 `success=false`가 오지만, Spring은 이걸 **정상 응답으로 처리하고 INFO 로그만 남깁니다**. 결과는 영영 안 오는데 경보는 어디에도 안 뜹니다.~~

> ✅ **2026-08-11 확인 — 이 설명은 지금과 다릅니다. §7-확정 ④의 선행 작업이 이미 반영돼 있습니다.**
> [`ExerciseAnalysisService.java:478-500`](../../backend/src/main/java/com/shadowfit/service/exercise/ExerciseAnalysisService.java)은 지금
> `success=false`를 **분기해서 다룹니다.** `sessionMetrics.aiStopResult("session-missing")`으로 **지표에 집계**하고
> `log.warn`으로 남깁니다(INFO 아님). 게다가 `possiblyRedelivered`를 구분해 «회수분 재송신»(첫 송신이 이미
> 처리됐을 수 있다)과 «진짜 유실»을 나눠 놓았습니다([#152](https://github.com/Shadowfit/init/issues/152)).
>
> 🔴 **보통은 문서에 됐다고 적혀 있는데 코드가 안 돼 있습니다.**
> 여기는 반대로 **코드는 고쳐졌는데 문서에 «아직 안 됐다»고 적혀 있었습니다.** 그래서 이 서술을 근거로
> «무증상 유실이 남아 있다»는 이슈를 올릴 뻔했습니다(2026-08-11). 끝난 일은 원래 설명을 지우지 말고
> 위처럼 취소선과 확인 근거로 남기는 편이 안전합니다.

여전히 유효한 것: §3-2의 한계 자체 — **outbox는 «통보의 전달»을 보장할 뿐 «AI 분석 상태의 내구성»을 주지 않습니다.**
지표로는 보이지만 결과를 받지 못하는 것은 그대로입니다.

---

## 4. 설계 (A 확정: 2026-07-29)

### 4-1. 테이블

프로젝트 스키마 컨벤션 준수: snake_case, **업무 시각은 `DATETIME`·`created_at`만 `TIMESTAMP DEFAULT CURRENT_TIMESTAMP`**(`schema.sql`의 `exercise_sessions:69-79` 패턴), BIGINT PK.

> 📌 **구현 완료(2026-07-29, PR #63).** 아래는 **실제 반영된 DDL**입니다. 초안에서 두 군데가 바뀌었고 둘 다 근거가 있습니다. `PROCESSING`·`locked_by`·`lock_expires_at` 추가(§4-3-1), 인덱스 2개 → 1개(§4-1-3 실측).

```sql
-- 11. 아웃박스 (트랜잭셔널 메시징 — 통보 유실 방지)
CREATE TABLE IF NOT EXISTS outbox_events (
    id              BIGINT AUTO_INCREMENT PRIMARY KEY,
    aggregate_type  VARCHAR(50)  NOT NULL,          -- 'SESSION'
    aggregate_id    BIGINT       NOT NULL,          -- session_id (FK 안 검 — §4-1-1)
    event_type      VARCHAR(50)  NOT NULL,          -- 'STOP_ANALYSIS'
    payload         JSON         NOT NULL,          -- { "sessionId": 42 }
    correlation_id  VARCHAR(64)  NULL,              -- §4-4 (1) — 시간·프로세스 경계를 건너는 cid
    status          ENUM('PENDING','PROCESSING','SENT','FAILED') NOT NULL DEFAULT 'PENDING',
    retry_count     INT          NOT NULL DEFAULT 0,
    next_retry_at   DATETIME     NULL,              -- 지수 백오프
    locked_by       VARCHAR(64)  NULL,              -- 선점한 발행기 (§4-3-1)
    lock_expires_at DATETIME     NULL,              -- 이 시각이 지난 PROCESSING 은 회수 대상
    sent_at         DATETIME     NULL,
    created_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_outbox_dispatch (status, next_retry_at)  -- 인덱스는 하나만 — §4-1-3
) COMMENT='트랜잭셔널 아웃박스 — 세션 종료 통보(STOP_ANALYSIS) 전달 보장';
```

#### 4-1-3. ⚠️ 인덱스를 2개 두려다 실측 후 1개로 줄인 기록

초안대로라면 폴링 쿼리 두 개에 각각 인덱스를 둬야 했습니다. `(status, next_retry_at)`과 `(status, lock_expires_at)`. **실제로 적용해 보니 반대로 동작했습니다.**

MySQL 8.0.46에 DDL을 적용하고 EXPLAIN으로 확인했습니다:

| | 인덱스 2개 | `(status, lock_expires_at)` 제거 후 |
|---|---|---|
| ① 신규·재시도 (`PENDING`) | `key_len 1`, filtered 40%, `ref` | **`key_len 7`, filtered 100%, `range`+ICP** |
| ② 유실 회수 (`PROCESSING`) | `key_len 1`, filtered 33% | 동일(개선 없음) |

**원인**: 두 인덱스의 **선두 컬럼이 같아서**(`status`) 옵티마이저가 둘을 같게 보고 아무거나 고릅니다. 그러면 두 번째 컬럼을 쓰지 못해 status로만 찾고 나머지는 필터링합니다. 데이터 분포를 바꿔(PENDING 30% → 0.8%) 다시 재도 **수치가 소수점까지 같아** 합성 데이터의 분포가 아니라 구조 때문임을 확인했습니다([[project_synthetic_data_distribution_limit]] 때문에 이 확인이 필요했습니다).

**②가 인덱스를 잘 쓰지 못하는 것은 감수합니다.** `PROCESSING` 행은 "지금 송신 중 + 크래시로 묶인 것"뿐이라 구조적으로 `배치크기 × 발행기수`(수십 건)를 넘지 않아 좁힐 대상이 애초에 없습니다. 반면 ①은 **AI 장애 시 수천 건까지 쌓이는** 쿼리라 인덱스가 실제로 필요합니다. 필요한 쪽만 고쳤고 쓰기 경로의 인덱스 유지 비용도 절반이 됐습니다.

> 이 프로젝트는 `session_feedback_logs`에서도 EXPLAIN 근거로 중복 인덱스를 제거한 적이 있습니다(2026-07-24). 같은 기준을 적용했습니다.

**더 필요해지면**: `PROCESSING` 적체가 관측되면 두 시각 컬럼을 `visible_at` 하나로 합쳐 `(status, visible_at)` 단일 인덱스로 가는 안이 있습니다(SQS visibility timeout 모델). 이 안도 EXPLAIN으로 확인해 뒀습니다(`key_len 6`, filtered 100%). 다만 컬럼 하나가 두 의미를 겸하게 되고 상태 전이마다 올바르게 갱신해야 해서, 지금은 채택하지 않습니다.

> **이 문제는 리뷰에서 발견되지 않았습니다.** `.coderabbit.yaml`의 `path_filters`가 `mysql/**`를 모두 제외하고 있어 DDL이 리뷰 대상이 아니었습니다. 직접 MySQL에 적용해 EXPLAIN을 보고 발견했고, 설정은 PR #64로 고쳤습니다.

#### 4-1-1. FK를 안 거는 이유와 단점

`aggregate_id`에 `exercise_sessions(id)` FK를 걸면 outbox가 **특정 애그리거트에 종속**되고(다른 이벤트 타입 확장 불가), `deleteSession`(`SessionService:231`) 시 CASCADE로 통보 이력이 함께 사라집니다. 그래서 outbox는 관례적으로 FK를 안 겁니다.

**단점 — 생각보다 드뭅니다**: 원래 걱정은 "세션이 삭제됐는데 PENDING 행이 남아 없는 세션에 stop을 보내는" 경우였습니다. 그러나 `deleteSession:230-233`이 **IN_PROGRESS 세션의 삭제를 막습니다**(`SESSION_DELETE_NOT_ALLOWED`). PENDING 행이 살아있는 세션은 정의상 아직 IN_PROGRESS라 삭제 자체가 불가능하고, 타임아웃으로 FAILED가 되거나 COMPLETED로 수렴한 **뒤에야** 삭제 가능해집니다. 즉 이 케이스는 "독 메시지가 30분 넘게 남아있는 동안 사용자가 그 세션을 지운" 드문 경우에만 생깁니다.

**결정(2026-07-29)**: 별도 처리를 넣지 않습니다. 발생해도 AI가 `success=false`를 돌려주므로 아래 §4-2-1의 터미널 처리로 해결됩니다. 전용 분기를 만들 필요가 없습니다.

#### 4-1-2. 테이블 성장·정리

`SENT` 행이 무한 누적됩니다. 세션당 1행 규모라 급하진 않지만 정리 정책은 필요합니다. 선택지는 (a) 주기 DELETE, (b) `created_at` 기준 파티션 + DROP PARTITION(`pose_data`에서 이미 검증된 패턴), (c) SENT 즉시 삭제(이력 포기).

**결정(2026-07-29): (a) 주기 DELETE로 시작.** 당시 **소량 반복 DELETE의 파편화 누적이 미검증**이었으므로 "DELETE로 충분하다"고 단정해 쓰지 않았고, 전환 조건을 *"파편화가 관측되면 (b) 파티션으로 전환"* 으로 뒀습니다. (b)는 방법만 기록하고 구현하지 않습니다. (c)는 실패 조사 시 이력이 없어 기각.

> ✅ **실측 (2026-08-09) — 결정은 유지하고, 전환 조건은 좁힙니다.**
> [`loadtest/results/delete-fragmentation-2026-08-09/`](../../loadtest/results/delete-fragmentation-2026-08-09/README.md)
> ([[project_pending_delete_fragmentation_experiment]]). 이 테이블의 행 모양으로 200,000행 고정 · 25,000행/사이클로 쟀습니다.
>
> | 삭제 모양 | 해당 | 결과 |
> |---|---|---|
> | FIFO (오래된 것부터 통째로) | `SENT`만 있을 때 | 누적 **없음** — 3회전 내내 1,348페이지, 재구축본보다 11% 조밀 |
> | 중간중간 삭제 (`FAILED`가 섞여 살아남음) | **실제 정책과 같은 방식** | **처음 한 번 +24%**(1,348→1,668) 늘고 그 뒤로 일정. 남는 행의 밀도를 **20배** 바꿔도 동일 |
>
> 🔴 **그래서 «파편화가 관측되면 전환»은 이제 쓸 수 없는 조건입니다.** 파편화는 **이미 관측됐다** —
> 실제 정책(FAILED 보존)이 중간중간 지우는 방식이라 +24%가 실제로 나타납니다. 그 문구를 그대로 두면 전환 조건이
> 항상 참이 되어 쓸모가 없습니다.
>
> **조건을 «누적이 관측되면»으로 좁힙니다.** 처음 한 번만 늘고 멈추며 최악값도 재구축본 대비 +11% 안이라
> 전환할 이유가 되지 않습니다. **점유 페이지가 행 수 대비 단조 증가하는 것**이 관측될 때 (b)로 갑니다.
>
> ⚠️ **확인이 부족한 것**: 더 늘지 않는다는 판단은 2회전(16사이클)의 두 점이 근거입니다. FIFO 쪽은 3회전까지 봤지만
> 중간중간 지우는 쪽은 더 길게 돌리지 않았습니다. 그리고 이 지표는 **익스텐트 단위**로만 변해 최소 단위가
> 64페이지(≈4.7%)이고, 그보다 작은 변화는 이 측정으로 알 수 없습니다.

**터미널 `FAILED` 행은 다르게 다룹니다(2026-07-29 추가).** `retry_count > 10`으로 포기했거나 `success=false`로 종결된 행은 **"사람이 봐야 할 사건"** 이라, SENT와 같은 주기로 지우면 조사할 근거가 사라집니다. 정책:

| 상태 | 보존 | 근거 |
|---|---|---|
| `SENT` | 짧게(예: 7일) 후 삭제 | 정상 처리 이력, 조사 가치 낮음 |
| `FAILED` | **길게(예: 90일) 보존 후 삭제** | 결과 유실 사건의 유일한 기록. 지표(`outbox.dispatch{outcome=failed}`)는 건수만 알려주고 **어느 세션이었는지는 이 행에만 남는다** |

FAILED가 무한 누적되는 건 아닙니다. 정상 운영에서 이 상태는 드물어야 하고, **꾸준히 쌓인다면 그 자체가 이상 신호**입니다(§4-4 (2)의 pending gauge와 같습니다).

### 4-2. 코드 변경점 (최소 침습)

| 위치 | 현재 | 변경 |
|---|---|---|
| `SessionService.endSession:206-217` | 트랜잭션 내 `saveAndFlush` + afterCommit `stopAnalysis(id)` | **트랜잭션 본문에서** `outboxRepository.save(STOP_ANALYSIS, id, cid)`. afterCommit 직접호출 제거(또는 best-effort 즉시발송 유지 — §7) |
| 신규 `OutboxPublisher` | — | `@Scheduled(fixedDelayString=...)` → PENDING 조회 → `stopAnalysis` 송신 → SENT / retry++ |
| `ExerciseAnalysisService.stopAnalysis:248-278` | 비동기 스텁 + 콜백, 서킷 스킵 `return`(:259), onError 로그만(:272) | **동기(blocking stub + deadline)로 교체** — 결과를 발행기에 반환값으로 돌려준다(§4-2-1) |

> 멱등 수신(`applyComplete`)은 **그대로** — at-least-once로 생기는 중복을 처리합니다. 바꾸지 않습니다.

#### 4-2-1. `stopAnalysis` 동기 전환 (확정) 및 결과 3분류

현재 stub은 async 하나뿐이라(`getAuthenticatedStub():78`, `ExerciseServiceStub`) 호출자가 성공/실패를 못 받습니다. **확정: `CompletableFuture`로 감싸지 않고 blocking stub + deadline을 씁니다.**

- 발행기는 `@Scheduled` 스레드라 **블로킹이 문제되지 않습니다**. 오히려 순차 처리가 재시도·상태전이를 단순하게 만듭니다. Future 병렬 발행은 지금 양에는 불필요하게 복잡합니다.
- afterCommit 직접호출이 사라지면(§7-확정 ③) **기존 async `stopAnalysis`를 남길 이유가 없다** → 두 버전 공존 없이 그냥 교체. `startAnalysis`의 async 경로는 그대로 둡니다(그쪽은 fire-and-forget이 맞습니다).
- 참고: 이전 버전은 이 전환을 "이 카드 최대 작업량"으로 적었지만 **과대평가였습니다**. `stopAnalysis`는 unary 호출이라 전환이 단순하고, 가장 큰 작업은 **발행기의 재시도·상태전이 로직**입니다.

발행기가 판단해야 할 결과는 셋입니다:

| 결과 | 조건 | outbox 행 처리 |
|---|---|---|
| 성공 | 응답 `success=true` | `SENT` + `sent_at` |
| 재시도 | gRPC 에러/데드라인, **서킷 OPEN 스킵** | `PENDING` 유지 + `retry_count++` + `next_retry_at` 백오프 |
| **터미널 실패** | 응답 `success=false`(AI에 세션 없음) | **`FAILED`**(재시도 안 함) + 지표 `outcome=ai-session-missing` |

> 2026-12-25: 위 `FAILED`는 **아웃박스 행**입니다. 세션은 저장된 회차(pose_data)가 있으면 그것으로 `COMPLETED`, 없을 때만 `FAILED`로 끝납니다(`ExerciseAnalysisService.finishWithoutAi`).

터미널 실패를 `SENT`로 찍지 않는 이유: **실제로는 결과가 유실됐는데 "전송 성공"으로 보이기** 때문입니다. 재시도하지 않는 이유: AI에는 그 세션이 더 이상 없으므로(§3-2) 재시도해도 소용없습니다.

### 4-3. 확장 방법 (함께 기록: [[feedback_industry_level_standard]])

| 단계 | 방식 | 한계 → 대응 |
|---|---|---|
| 1차 | 단일 인스턴스 폴링 | OK — **단, `FOR UPDATE SKIP LOCKED`는 1차부터 넣는다**(아래) |
| 수평 확장 | 발행기 다중화 | SKIP LOCKED로 **선점은 나뉘지만 그것만으로는 부족하다** — 소유권을 넘기는 방법이 필요(§4-3-1) |
| 고트래픽 | 폴링 빈조회·지연 | **CDC(Debezium)로 outbox binlog 스트리밍** → 폴링 제거. 운영 복잡도↑, 현 규모선 보류 |

> **2026-12-30 실험(#1455)**: 폴링의 한계는 초당 20건이고, `batch-size`를 200으로 늘리면 초당 100건까지 밀리지 않았습니다. **결정(2026-12-30, 사용자 확정)**: CDC를 넣지 않고, 이벤트가 초당 20건에 가까워지면 이 값을 먼저 늘립니다. 늘리기 전에 실제 전달 시간으로 60초 안에 다 보내지는지 확인합니다. [결과](../../loadtest/results/outbox-polling-vs-cdc-2026-12-30/README.md)

**결정(2026-07-29): SKIP LOCKED는 1차부터, T3(스케줄러 3개)는 별도 카드로 분리.**

이전 버전은 "발행기만 SKIP LOCKED로 막고 나머지 스케줄러를 방치하면 앞뒤가 안 맞으니 한 묶음으로 다루라"고 적었지만, **두 문제는 성격이 다릅니다**:

- 발행기의 `SELECT … FOR UPDATE SKIP LOCKED`는 *중복 실행 가드*가 아니라 **행 단위 작업 분배**입니다. 인스턴스가 늘면 서로 다른 행을 집어 **오히려 처리량이 늡니다**. 폴링 쿼리 한 줄 비용이고 MySQL 8이 지원합니다.
- 반면 `SessionTimeoutScheduler:52`·`PoseDataPartitionScheduler:55`·`JwtBlacklist:13`의 다중 인스턴스 중복 tick은 **ShedLock 의존성 추가 + 락 테이블**이 필요한 별개 결정입니다(현재 의존성 없습니다).

즉 **T3는 outbox가 새로 만드는 문제가 아니라 원래 있던 공통 문제**라는 진단은 맞지만, 해법이 달라 한 PR에 묶을 이유가 없습니다. T3는 별도 카드로 남깁니다.

#### 4-3-0. 두 번째 사용처: 푸시 통보 (2026-09-14)

`OutboxEventType.PUSH_NOTIFICATION`을 추가했습니다(`social-cheer-and-group-feed.md` §4-3). 상대가 AI가 아니라 Expo Push HTTP이고 애그리거트가 세션이 아니라 알림(`aggregate_type="NOTIFICATION"`)이라는 점만 다르고, 선점·lease·백오프·`DispatchOutcome` 3분류는 그대로 씁니다. 이 문서가 «타입 enum + 발행기 switch»로 확장할 수 있게 해 둔 것을 처음 사용했습니다.

이때 확인한 제약이 하나 있습니다. **lease 60초는 «서킷이 빠른 실패를 맡는다»는 전제로 정한 값입니다.** 발행기가 배치 20행을 순서대로 보내므로, 상대가 죽어 매번 타임아웃(5s)까지 기다리면 20×5s = 100s > 60s — 자기 행을 `claimStale`이 회수해 중복 송신이 납니다. AI 채널은 서킷 OPEN이 즉시 RETRY로 처리해 이런 일이 없었고, Expo에도 같은 이유로 Resilience4j 인스턴스 `expoPush`를 추가했습니다. **새 외부 서비스를 이 발행기에 추가할 때는 서킷(또는 타임아웃 × 배치 < lease)이 조건입니다.**

#### 4-3-0-1. 세 번째 사용처: 세션 완료 자동 글 (2026-09-14)

`OutboxEventType.SESSION_COMPLETED`를 추가했습니다(`social-cheer-and-group-feed.md` §4-4). 앞의 둘과 다른 점은 **대상이 외부 서비스가 아니라 같은 DB의 다른 애그리거트(그룹)라는** 것입니다. 같은 트랜잭션에 INSERT 하면 아웃박스가 필요 없어 보이지만, 그러면 세션 완료 트랜잭션이 그룹 N행의 `FOR UPDATE` 락과 seq 채번·멤버십 규칙까지 맡게 됩니다. 애그리거트 경계를 이벤트로 넘기는 쪽을 택했고, «1초 늦어도 안 깨지는 결과»라 at-least-once로 충분합니다.

이번에 처음 나온 문제는 **수신 쪽에 멱등성이 없다**는 것입니다. AI는 `already_active`·`not_found`로, Expo는 «두 번 울려도 된다»로 중복 전달을 처리했는데, `group_events`는 같은 글이 두 번 생기면 사용자에게 그대로 보입니다. 그래서 수신 쪽에 키를 만들었습니다. `group_events.source_id` + UNIQUE `(group_id, event_type, source_id)`(V19). 발행기는 exists로 거르고 UNIQUE는 동시에 다시 발행될 때를 막습니다. **아웃박스에 새 대상을 추가할 때는 «중복 전달을 어느 쪽이 처리하나»를 매번 정해야 하고**, 대상이 못 하면 이렇게 대상 쪽 스키마에 키를 둡니다.

또 하나: 한 행이 그룹 여러 개를 한 트랜잭션에 잠급니다(발행 단위 = 행 전체, 부분 커밋 없습니다). 발행기 안에서 그룹을 둘 이상 잠그는 첫 경로라 **group_id 오름차순** 규약을 뒀습니다. 다른 경로는 1개만 잠그므로 오름차순이면 순환이 없습니다. `SessionCompletedFeedFanoutRaceTest`(race 프로파일)가 이를 실 MySQL에서 확인합니다.

#### 4-3-1. ⚠️ 정정: SKIP LOCKED만으로 중복 송신이 막히지 않습니다

위 표의 이전 버전은 "SKIP LOCKED가 있어 중복 송신 없이 그대로 확장된다"고 적었습니다. **틀렸습니다.** SKIP LOCKED가 보장하는 것은 **"같은 행을 두 트랜잭션이 동시에 선점하지 않는다"까지이고**, 그 뒤는 보장하지 않습니다:

```text
발행기 A: SELECT ... FOR UPDATE SKIP LOCKED  → 행 42 선점
발행기 A: COMMIT (또는 트랜잭션 종료)         → 락 해제
발행기 A: gRPC 송신 시작 ... 그 도중 크래시    → 행 42 는 여전히 PENDING
발행기 B: 같은 행 42 를 집어 다시 송신          → 중복
```

락은 **트랜잭션이 끝날 때**까지만 유지되는데, 외부 호출(gRPC)은 그 트랜잭션 밖에서 일어납니다. 락을 송신 끝까지 잡고 있으면 DB 커넥션을 외부 I/O 시간만큼 붙잡게 되어 역시 좋지 않습니다.

**필요한 것: 상태로 표현되는 소유권 + 만료.**

| 단계 | 행 상태 | 비고 |
|---|---|---|
| 선점 | `PENDING` → **`PROCESSING`** (+`locked_by`, `lock_expires_at`) | SKIP LOCKED로 고른 뒤 **원자적으로 상태 전이하고 커밋**. 여기서 락을 놓는다 |
| 송신 | `PROCESSING` | 트랜잭션 밖. 다른 발행기는 이 상태를 가져가지 않는다 |
| 완료 | → `SENT` / `PENDING`(재시도) / `FAILED` | |
| **크래시** | `lock_expires_at` 경과 → 회수 대상 | 폴링 쿼리가 `PENDING` + **"만료된 `PROCESSING`"** 을 함께 가져와 재시도 |
| **송신이 예외를 던짐** 🆕 (#759) | → `PENDING`(재시도) / 상한 초과 시 `FAILED` | RETRY 결과와 같은 길 — `retry_count`를 올립니다. 전엔 «크래시» 행처럼 회수에 맡겼는데 회수는 `retry_count`를 안 올려 **영구 예외(독 메시지)가 §3-1의 «내장 FAILED 처리»에 걸리지 않았습니다.** 결과 기록 단계(DB) 예외는 여전히 «크래시» 행대로 |

즉 SKIP LOCKED는 **작업 분배** 도구이고, 중복 방지는 **PROCESSING + lease 만료**가 합니다. 둘은 서로 다른 일을 합니다.

> ✅ **반영됨(PR #63)**: §4-1 DDL에 `locked_by`·`lock_expires_at`이 추가되고 `status` ENUM에 `PROCESSING`이 들어갔습니다. 다만 "만료 조회용 인덱스도 함께 둔다"는 부분은 **실측 결과 역효과여서 채택하지 않았습니다.** §4-1-3 참고.
>
> **추가로 넣은 것 — 간단한 펜싱(PR #63 리뷰 반영)**: 상태 전이 쿼리(`markSent`/`markForRetry`/`markFailed`)에 `AND locked_by = :me AND status = 'PROCESSING'` 조건을 넣었습니다. lease가 만료돼 다른 발행기가 회수해 간 뒤 원래 발행기가 뒤늦게 결과를 쓰면 **새 소유자가 처리하던 상태를 덮어쓰기** 때문입니다(특히 아직 송신 중인 행을 `PENDING`으로 되돌리면 세 번째 발행기가 또 가져가 중복이 늘어납니다). 0행이 반환되면 발행기는 지표도 올리지 않고 끝냅니다.
>
> 이것으로 **중복 송신을 막지는 못합니다**(이미 보낸 뒤입니다). **상태가 잘못 바뀌는 것**을 막습니다. 아래 §3-2에 적은 "fencing token 없음" 한계가 사라진 건 아니지만, 조건부 갱신(CAS)으로 상당 부분 좁혔습니다.
>
> 그리고 at-least-once 특성이 여기서 다시 확인됩니다: 크래시 회수는 **"보냈는지 확실하지 않은 행"** 을 다시 보내는 것이므로 중복을 완전히 없앨 수 없습니다. 그래서 수신 쪽 멱등성(§1-3)이 꼭 필요합니다.

### 4-4. 관측성(2026-07-28 완료)과 함께 설계할 것

#### (1) correlation id를 outbox 행에 저장해야 한다 ⚠️

```text
[요청 스레드]  endSession(cid=a3f9c1d20b84)  →  outbox INSERT
       ⋮  (수 초~수 분 뒤, 인스턴스 재시작을 건널 수도 있음)
[발행기 스레드]  PENDING 조회 → stopAnalysis 송신     ← 여기 cid 가 없다
```

발행기는 `@Scheduled` 스레드라 MDC가 비어 있습니다. **이미 한 번 겪은 문제입니다.** Python `threading.Thread`가 ContextVar를 상속하지 않아 `CompleteAnalysis` 콜백이 원 요청과 끊겼던 것([`observability-correlation-id.md §3-3-1`](./observability-correlation-id.md)). outbox는 스레드 경계가 아니라 **시간·프로세스 경계**를 넘으므로 `CorrelationIds.wrap()` 같은 실행 중 캡처로는 **해결할 수 없고**, **행에 저장**해야 합니다.

→ 두 단계로 넣습니다(둘 다 기존 유틸을 쓰고, 새 인프라는 없습니다):

| 단계 | 무엇 | 재사용할 것 |
|---|---|---|
| tick | 발행기 1회 실행 = 하나의 흐름 | `CorrelationIds.startTask("outbox-dispatch")` — `SessionTimeoutScheduler:60`에서 쓰는 패턴 |
| 행 | 메시지별로 **원 요청의 cid 복원** | `CorrelationIds.withCorrelationId(row.correlationId)` + `withSession(aggregateId)` |

> outbox의 또 다른 장점입니다. 스레드에 묶인 MDC와 달리 **DB에 적힌 cid는 재시작해도 남습니다.**

#### (2) `SessionMetrics`에 발행기 지표를 추가합니다

`SessionMetrics`(`global/observability/SessionMetrics.java`)가 이미 있어 새 인프라 없이 추가됩니다. 지표가 없으면 PENDING이 쌓여도 아무도 모릅니다. outbox에서 흔히 생기는 문제입니다.

| 지표(안) | 왜 |
|---|---|
| `shadowfit.outbox.dispatch` (outcome: sent/retry/failed/**skipped-circuit-open**) | 발행 성공률. 서킷 스킵에 태그를 따로 달아야 §1-2 ②가 지표로 보인다 |
| `shadowfit.outbox.pending` (gauge) | **적체 감시.** 계속 증가 = 발행기가 죽었거나 독 메시지 |
| `shadowfit.outbox.lag` (timer, `created_at`→`sent_at`) | 폴링 간격이 실제 통보 지연에 얼마나 반영되는지(§6과 직결) |

#### (3) 검증 방식도 이미 있습니다

`SessionMetricsRecordingTest`(2026-07-28, `service/exercise/`)가 **진짜 `SimpleMeterRegistry`로 카운트를 assert하는 패턴**을 이미 쓰고 있습니다. outbox 지표도 같은 방식으로 검증하면 됩니다.

---

## 5. 포트폴리오에서 설명할 내용

- 면접 질문 "두 서비스 걸친 상태인데 통보 유실되면요?" → **"트랜잭셔널 outbox로 at-least-once 송신, 기존 멱등 수신과 합쳐 exactly-once. 2PC는 blocking·운영비용으로 기각, 브로커는 dual-write를 풀지 못해 그 앞에 outbox가 필요합니다."**
- **추가 설명**: "서킷브레이커가 열려 있는 동안 통보를 아예 버리고 있었고, 서킷(빠른 실패)과 outbox(나중에 전달)를 함께 써야 했다" — **직접 코드를 읽고 찾은 내용**입니다([[project_portfolio_benchmark]]).
- **한계**: "outbox로도 AI 프로세스 재시작 시 결과 유실은 못 막습니다(§3-2)"
- `failure-modes.md`의 **E1·E2·C4의 공통 원인(at-most-once 송신)을** 한 번에 없앱니다.

---

## 6. 측정 — ✅ 실측 완료 (2026-07-29)

> Docker로 전체 스택(MySQL + Spring + FastAPI)을 띄우고 실제 HTTP·gRPC로 세션을 돌려 측정했습니다.
> AI를 멈추는 방식에 따라 시나리오가 다릅니다. `docker pause`는 프로세스를 멈추되 **메모리 상태를 보존**하고
> (=네트워크 단절), `docker restart`는 **상태를 잃습니다**(=프로세스 재시작). §3-2의 한계를 이 차이로 확인합니다.

### 6-0. 결과 요약

| 시나리오 | AI 조작 | 아웃박스 행 | 세션 최종 | 판정 |
|---|---|---|---|---|
| **①-a 네트워크 단절** | `pause` (상태 보존) | 25초간 `PENDING` 유지 → 복구 후 **`SENT`** | **`COMPLETED`** | ✅ 유실 0 + 결과 회수 |
| **①-b AI 재시작** | `restart` (상태 소실) | **터미널 `FAILED`** (재시도 0회) | `FAILED` | ✅ 의도대로 — §3-2의 한계 확인 |
| **② 서킷 OPEN** | `pause` 후 서킷 개방 | `PENDING` 유지(**버리지 않음**) → 복구 후 `SENT` | `COMPLETED` | ✅ 이전 설계의 유실 경로 제거 확인 |

### 6-1. ①-a 네트워크 단절: 유실 0, 결과도 받음

세션 종료 요청은 **HTTP 200, 59~135ms**로 반환됐습니다. AI가 멈춰 있어도 사용자는 기다리지 않습니다(요청 경로에 외부 호출이 없습니다).

행이 즉시 생성됐고 **`correlation_id`에 원래 요청의 cid가 저장됐습니다**(`9f969c7c664a`). 이후 AI가 멈춰 있는 동안:

```text
 8초  PROCESSING  retry_count=3
16초  PENDING     retry_count=4   다음 시도 14초 뒤
24초  PENDING     retry_count=5   다음 시도 17초 뒤
40초  PENDING     retry_count=6   다음 시도 37초 뒤
```

**백오프가 8s → 16s → 32s로 정확히 2배씩** 늘었고 행은 한 번도 사라지지 않았습니다. AI 복구 후 **10초 안에 `SENT`**, 세션은 **`COMPLETED`로** 수렴했습니다.

### 6-2. ①-b AI 재시작: 결과가 다른 것이 정상

AI를 재시작해 세션 상태를 잃게 한 뒤 종료했더니, 발행기는 **재시도 없이(`retry_count=0`) 즉시 터미널 `FAILED`로** 종결했습니다. `success=false`는 재시도해도 소용없으므로 맞는 동작입니다.

세션도 **6초 만에 `FAILED`가** 됐습니다. 이전 설계라면 타임아웃 스케줄러(`시작시간+예상시간+30분`)를 기다려야 했습니다. PR #60의 즉시 실패 처리가 동작하는 것을 확인했습니다.

**①-a와 결과가 다른 이유가 §3-2에 적은 한계입니다.** 통보 전달은 **at-least-once**(크래시 회수 시 재전송이 남으므로 — §4-3-1)이고, 멱등 수신과 합쳐야 비로소 *처리*가 effectively-once가 됩니다. 그리고 그 어느 쪽도 **분석 결과의 내구성을 주지는 않습니다.** 전달과 결과 보존은 별개 문제입니다.

### 6-3. ② 서킷 OPEN: 이전 설계에서 통보를 버리던 구간

연속 실패로 서킷을 열었습니다(설정: `minimumNumberOfCalls=5`, `failureRateThreshold=50%`).

```text
 7초  CLOSED    failed=1   아웃박스 PROCESSING
14초  CLOSED    failed=2
21초  CLOSED    failed=3
28초  OPEN      failed=4   아웃박스 PENDING  ← 서킷 개방
```

서킷이 열린 뒤에도 행은 `PENDING`으로 살아 있었고(`retry_count=6`에서 정지), 백엔드 로그에는 이렇게 남았습니다:

```text
WARN [fit-scheduler-3] [41318f1afbd1|805] ExerciseAnalysisService :
  AI 서버 서킷브레이커 OPEN — 중단 요청 보류 (세션 ID: 805)
```

**이전 설계에서는 여기서 통보가 사라졌습니다.** `log.warn` 한 줄만 남기고 `return`했습니다. 지금은 "보류"이고, AI 복구 후 **10초 안에 `SENT` + `COMPLETED`로** 이어졌습니다.

> 로그에 cid(`41318f1afbd1`)와 sessionId(`805`)가 함께 찍힌 것도 확인됐습니다. 발행기가 행에 저장된 cid를 복원해 원래 요청과 연결합니다(§4-4).

### 6-4. ⚠️ 측정 중 발견한 다른 버그

첫 측정에서 아웃박스는 `SENT` 인데 세션이 `COMPLETED`로 가지 않았습니다. 원인은 아웃박스가 아니라 **`reports` 테이블에 `updated_at` 컬럼이 없어** 리포트 INSERT가 실패한 것이었습니다. 리포트 생성이 세션 완료와 같은 트랜잭션이라 세션 COMPLETED까지 롤백됐고, **모든 세션이 FAILED로 수렴하고 있었습니다**(이슈 #66, PR #67로 수정). 위 표의 결과는 그 수정 후 재측정한 값입니다.

> **E2E 측정을 실제로 돌려서 찾은 버그**입니다. 단위 테스트와 코드 리뷰로는 찾지 못했습니다.

### 6-5. 아직 안 한 것

- **지연 p99**: 폴링 간격별 통보 지연 분포. 단건 측정만 했고 분포는 안 냈습니다
- **중복 흡수**: 의도적 2회 송신 → 멱등 수신으로 COMPLETED 1회만 반영. 코드상 보장되지만 실측은 안 합니다
- **부하 상태에서의 동작**: 위는 전부 단일 세션 기준입니다. 다건 동시 적체·다중 발행기는 미측정

---

### 6-6. 원래 측정 계획 (참고)

- **유실 재현(경로 ①-a, 네트워크 단절)**: FastAPI **프로세스는 살려둔 채** 연결만 끊고 N세션 종료 → 현행은 통보 N건 소실 / outbox는 PENDING N건 적재 → 복구 후 **전건 SENT + COMPLETED 수렴** 관찰. AI가 세션 상태를 그대로 들고 있으므로 결과까지 회수됩니다.
- **유실 재현(①-b, AI 프로세스 재시작)**: FastAPI를 **재시작**한 뒤 종료 → outbox는 SENT가 아니라 **터미널 `FAILED`(`outcome=ai-session-missing`)로 수렴**하고 세션은 FAILED로 남습니다. **①-a와 결과가 다른 게 정상이며, 이 차이로 §3-2의 한계를 확인합니다.** 둘을 섞어 "전건 SENT"라고 적지 않습니다.
- **유실 재현(경로 ②, 서킷)**: 연속 실패로 서킷을 OPEN시킨 뒤 종료 → 현행은 `log.warn` 한 줄 남기고 끝(`:258`), outbox는 다음 폴링에 전달. **①보다 이쪽이 데모로 더 선명합니다.**
- **결과 회수율**: 유실 재현 후 **최종 세션 상태 분포**(COMPLETED vs FAILED) 비교 — §1-1대로면 현행은 FAILED로 수렴, outbox는 COMPLETED로 회수. E1의 실제 피해를 그대로 보여주는 지표.
- **지연**: 폴링 간격별 통보 p99(간격이 하한).
- **중복 흡수**: 의도적 2회 송신 → 멱등 수신으로 COMPLETED 1회만 반영.

---

## 7. 결정 완료 (2026-07-29 · 사용자 확인): 전건 확정

- [x] **① 방식 선택** → **순수 A(Outbox)**. C는 *기술적으로는* 이 단일 이벤트에 충분합니다(§2-C: 판별 조건이 기존 컬럼만으로 성립, 재통보도 멱등). 그래도 A를 고른 이유는 (a) 이벤트 타입이 하나만 늘어도 C는 도메인 쿼리를 또 짜야 하고, (b) "트랜잭셔널 outbox"는 널리 알려진 패턴이지만 "리컨실리에이션 잡"은 임시방편으로 보일 수 있습니다. **C가 기술적으로 부족하지 않다는 점은 문서에 남깁니다.**
- [x] **② `stopAnalysis` 전환 범위** → **blocking stub + deadline으로 동기 교체**(§4-2-1). Future 병렬 발행은 현 볼륨에 불필요. async 버전은 남기지 않고 교체(afterCommit 경로가 사라지므로 공존할 이유 없습니다). **이전 버전의 "최대 작업량" 평가는 과대평가라 정정** — unary라 전환이 단순하고, 가장 큰 작업은 발행기 재시도·상태전이 로직입니다.
- [x] **③ afterCommit 즉시 best-effort 송신** → **유지하지 않음(순수 outbox).** 유지하면 즉시송신과 발행기가 같은 행을 두고 경쟁해 결과 처리를 두 곳에 짜야 합니다. 지연은 `fixedDelay`를 **1초**로 두면 문제되지 않습니다. 사용자가 이 통보를 기다리지 않기 때문입니다.
- [x] **④ `StopResponse.success=false` 처리** → **터미널 `FAILED` + 지표 `outcome=ai-session-missing`**(재시도 안 함, §4-2-1). `SENT`로 기록하면 실제 유실이 전송 성공으로 보입니다. **추가 확정: outbox 이전부터 있던, 겉으로 드러나지 않는 버그**(§3-2-1 — `onNext`가 `getSuccess()`를 안 읽음)라 **작은 PR로 분리**해 먼저 고칩니다.
- [x] **⑤ 삭제 세션 PENDING / `SENT` 정리** → 삭제 세션은 **별도 처리 없음**(§4-1-1: `deleteSession`이 IN_PROGRESS 삭제를 막아 드문 경우이고, ④로 처리됩니다). `SENT`는 **주기 DELETE로 시작**하고 파티션은 필요할 때의 방법으로 기록(§4-1-2). ~~파편화 미검증을 이유로 "충분하다"고 단정하지 않음~~ → **2026-08-09 실측 완료**(§4-1-2 후속): 결정은 유지하되 전환 조건이 «파편화가 관측되면» → **«누적이 관측되면»** 으로 좁혀졌습니다. 처음 한 번의 증가(+24%)는 이미 관측됐고 전환할 이유가 아닙니다.
- [x] **⑥ 재시도 정책** → **지수 백오프**(`next_retry_at`, 1s→2s→4s…, **상한 5분**), **`retry_count > 10` → `FAILED` + 지표**. 서킷브레이커가 빠른 실패를 담당하므로 발행기는 간격을 길게 두는 백오프가 맞습니다. **별도 알람 채널은 만들지 않고 지표(⑧)로 대체** — 지금 알람 인프라가 없습니다.
- [x] **⑦ 다중 인스턴스 범위** → **`FOR UPDATE SKIP LOCKED`는 1차부터 포함, T3(스케줄러 3개)는 별도 카드로 분리**(§4-3). 발행기 SKIP LOCKED는 중복 가드가 아니라 행 단위 작업 분배(쿼리 한 줄, 확장 시 처리량 이득)이고, 스케줄러 중복 tick은 ShedLock 의존성이 필요한 별개 문제라 한 PR에 묶을 이유가 없습니다.
- [x] **⑧ §4-4 반영** → **`correlation_id` 컬럼 + 지표 3종 모두 1차부터.** 컬럼 하나만 추가하면 되고, MDC는 스레드와 함께 사라지지만 **DB에 적힌 cid는 재시작해도 남습니다**(관측성 작업 PR #54와 이어집니다). 셋 중 **`outbox.pending` gauge가 최우선** — 없으면 적체를 아무도 모릅니다.
- [x] ~~보강 착수 순서에서 이걸 1번으로 둘지 (vs 관측성)~~ → **관측성을 먼저 했습니다**(2026-07-28 완료, PR #54). 남은 비교 대상 회복탄력성은 Actuator·Resilience4j·gRPC deadline으로 실질 충족 — **보강할 세 가지 중 실제로 남은 것은 outbox뿐**입니다.

### 7-1. 구현 순서 (확정 결과 요약)

| 순서 | 내용 | 상태 |
|---|---|---|
| 0 (먼저 할 작은 수정) | `onNext`에서 `getSuccess()` 판별 → `log.warn` + 지표 + 즉시 FAILED | ✅ **PR #60** (이슈 #58) |
| 1 | `outbox_events` 테이블 + 엔티티/리포지토리 | ✅ PR #63 |
| 2 | `endSession` afterCommit 제거 → 트랜잭션 내 outbox INSERT(cid 포함) | ✅ PR #63 |
| 3 | `stopAnalysis` blocking 전환 + 결과 3분류 반환 | ✅ PR #63 |
| 4 | `OutboxPublisher`(폴링 1s · SKIP LOCKED · 지수 백오프 · 터미널 FAILED) | ✅ PR #63 |
| 5 | 지표 3종 + `SessionMetricsRecordingTest` 패턴 검증 | ✅ PR #63 |
| 6 | §6 측정(유실 재현 ①②, 결과 회수율) | ✅ **완료** — 결과는 §6 |

**0번에서 정정한 것**: "서킷 오분류 수정"으로 적어뒀으나 **`cb.onSuccess()`는 원래 맞는 동작**이었습니다. 서킷이 판단하는 건 "AI 서비스가 살아있나"이지 "이 세션이 있었나"가 아니고, 세션을 잃은 AI도 새 분석은 정상 처리하므로 여기서 서킷을 열면 신규 `startAnalysis`까지 막혀 더 나빠집니다. 실제로 한 건 `getSuccess()` 판별 + WARN + 지표 + 즉시 FAILED뿐입니다.

**구현하면서 실측으로 바꾼 것 2가지** — 둘 다 착수 전에는 몰랐습니다:
- 인덱스 2개 → 1개 (§4-1-3). 선두 컬럼이 같아 옵티마이저가 구분하지 못했습니다
- 상태 전이에 소유권 조건(CAS) 추가 (§4-3-1 하단). lease를 잃은 발행기가 새 소유자의 상태를 덮어쓰는 경로가 있었습니다

---

## 이벤트를 더하거나 바꿀 때 (배포·롤백, #1409)

겹쳐 교체 중이거나 롤백한 뒤에는 새 버전이 쓴 행을 옛 버전이 만납니다. `OutboxRollbackCompatibilityTest` 가 확인한 지금 동작입니다.

| 옛 버전이 만나는 것 | 결과 |
|---|---|
| 모르는 종류, `PENDING` | 선점 쿼리가 아는 종류만 집으므로 남아 있다가 다시 올리면 처리됩니다. 뒤의 이벤트는 계속 나갑니다 |
| 모르는 종류, `FAILED` | 관리자 실패 목록에서 빠집니다. 고치기 전에는 목록 전체가 예외로 끝났습니다 |
| 삭제 이벤트에 모르는 항목만 있음 | 예외 → 재시도 → 한도를 넘으면 `FAILED` 로 남습니다 |
| 삭제 이벤트에 아는 항목과 모르는 항목이 **섞여** 있음 | 아는 것은 지우고, `SENT` 로 넘기지 않고 재시도하다 `FAILED` 로 남습니다. 이 처리가 들어가기 전 버전으로 롤백하면 **모르는 것은 사라집니다** |
| 삭제 이벤트에서 아는 항목이 빠져 있음(`{}`) | 예외 → 재시도 → 한도를 넘으면 `FAILED` 로 남습니다 |
| 나머지 종류의 본문에 항목이 늘거나 빠짐 | 영향이 없습니다. 본문을 읽지 않고 `aggregate_id` 로 처리합니다. 세션 이벤트 3종은 시험으로, 푸시·주간 리포트는 코드로 확인했습니다 |

절차:

1. 새 종류는 `OutboxEventType` 과 차선(`OutboxPublisher.TYPES` 등)에 더하고, `src/test/resources/outbox/<종류>.json` 에 본문 예시를 둡니다.
2. 본문에 지울 대상 같은 새 항목을 더할 때는 **기존 항목과 섞지 말고 별도 행**으로 씁니다. 지금 `MemberPurgeService.enqueue` 가 그렇게 합니다.
3. 예시 파일은 지우거나 고쳐 쓰지 않습니다. 형식이 바뀌면 새 파일을 더해 옛 것도 읽히는지 봅니다.

형식 버전 필드는 넣지 않았습니다. 지금 버전은 모르는 항목을 조용히 버리지 않습니다. 그 전 버전으로의 롤백은 2번 규칙으로 막습니다.

## 결정 로그
- 2026-09-23(#759, 사용자 확인 — 이슈 후보 1): §4-3-1 표에 «송신이 예외를 던짐» 행 추가. `dispatch()` 예외를 RETRY로 세어 재시도 상한·`onGivenUp` 안으로 넣습니다. 결과 기록 단계 예외는 회수 대기 그대로(DB에 못 쓰는 상황이라 셀 수도 없습니다). 후보 2(회수 시 카운트)는 크래시 회수와 예외를 구분하지 못하고, 후보 3(지표만)은 무한 반복을 그대로 둬서 제외.
- 2026-09-14: §4-3-0 추가 — 두 번째 사용처(푸시 통보)와 lease·배치·타임아웃 제약.
- 2026-06-12: 문서 작성. 대안 6종(A~F) 비교, **A(Outbox) 추천·C 결합 옵션**. 방식·착수 **미결정**(§7).
- 2026-06-12: 추천 수정 — A+C 결합의 단점 검토 후 **순수 A + 내장 FAILED 처리**로 하향, C는 확장 옵션으로 변경(§3-1).
- 2026-07-29(1차): 줄 번호 갱신 + 관측성과 함께 설계할 것(§4-4) 추가.
- 2026-07-29(재작성): 실제 코드와 전부 다시 비교. **이전 버전의 사실 오류 정정** — ① `endSession`은 `status`를 안 바꿉니다(피해는 "불일치"가 아니라 **결과 유실 + FAILED 오분류**, §1-1), ② 유실 경로가 `onError` 말고 **서킷 OPEN 스킵**(`:257-260`)까지 둘입니다(§1-2), ③ AI 상태가 in-memory 무-TTL이라 **outbox로도 못 고치는 한계**가 있습니다(§3-2). 추가: DDL 컨벤션(DATETIME) 정정, FK·정리 정책(§4-1-1·4-1-2), `stopAnalysis` 콜백→Future 전환이 최대 작업량(§4-2), T3는 기존 스케줄러 3개와 공통 문제(§4-3). 미결정 2건 추가. **새 결정 아님 — 방식·착수는 여전히 미결정.**
- 2026-07-29(**결정**): 착수 전 실제 코드를 다시 확인하면서 **문서에 없던 사실 3건** 확인 — ⓐ `onNext:265-267`이 `getSuccess()`를 안 읽어 `success=false`가 **지금도 알림 없이 유실되고 있습니다**(§3-2-1 추가), ⓑ `deleteSession:230-233`이 IN_PROGRESS 삭제를 막아 **삭제 세션 PENDING이 문서에 적은 것보다 훨씬 드뭅니다**(§4-1-1 정정), ⓒ `stopAnalysis`가 unary라 **동기 전환은 단순합니다** — "최대 작업량"은 과대평가였고 실제로 큰 작업은 발행기 로직입니다(§4-2-1 정정). 이를 바탕으로 **§7 미결정 8건 모두 확정**(사용자 확인): 순수 A / blocking 동기 전환 / best-effort 미유지 / `success=false`는 터미널 FAILED / 삭제세션 무처리·SENT 주기 DELETE / 지수 백오프·retry>10 FAILED·알람은 지표로 대체 / SKIP LOCKED 1차 포함·T3 분리 / cid 컬럼·지표 3종 1차 포함. **구현 순서는 §7-1**, 작은 수정(ⓐ)을 0번으로 분리. 상태: 분석/추천 → **결정 완료·착수 전**.
- 2026-07-29(**구현 완료**): PR #60(선행) → PR #63(본체) 머지. 문서를 실제 코드 기준으로 동기화 — §4-1 DDL을 반영본으로 교체, §4-1-3(인덱스 실측 기록) 추가, §4-3-1에 간단한 펜싱(CAS) 추가, §7-1 진행 상태 갱신. **착수 전 설계에서 실측으로 바뀐 것 2건**: ① 인덱스 2개는 역효과라 1개로(선두 컬럼 중복), ② 상태 전이에 `locked_by` 조건을 걸어 lease를 잃었을 때 상태가 잘못 바뀌는 것을 막음. 남은 것은 §6 측정뿐이며, 그 전까지 "유실 0"은 **설계상 주장이지 실측이 아닙니다**.
- 2026-07-29(**측정 완료**): Docker로 전체 스택을 띄워 §6 실측. ①-a 네트워크 단절(`docker pause`, 상태 보존) → 25초 적체 후 `SENT`+`COMPLETED`, 백오프 8→16→32s 확인. ①-b AI 재시작(상태 소실) → 재시도 0회로 터미널 `FAILED`(§3-2의 한계 확인). ② 서킷 OPEN → 이전 설계에서 버리던 통보가 행으로 남아 복구 후 전달. **측정 중 다른 버그 발견** — `reports.updated_at` 누락으로 모든 세션 완료가 롤백되고 있었습니다(#66, PR #67). 단위 테스트·리뷰로는 찾지 못했던 것입니다. 아직 안 잰 것: 지연 p99 분포, 중복 처리 실측, 다건·다중 발행기 동작(§6-5).
- 2026-07-29(리뷰 반영): PR #65 CodeRabbit 지적 3건 수정. **문서가 자기 내용과 모순되던 곳 2건** — ① 헤더의 "유실 0"이 모든 장애를 포함하는 것처럼 읽혔습니다(①-b 에선 분석 결과가 실제로 유실됩니다). ② "통보 전달은 exactly-once"라고 썼는데 §4-3-1 대로 크래시 회수 시 재전송이 남으므로 **at-least-once**가 맞고, 멱등 수신과 합쳐야 *처리*가 effectively-once가 됩니다. ③ §4-1 DDL 스니펫에 실제 스키마의 테이블 COMMENT 누락. **새 결정 없습니다 — 표현 정확도 수정.**
