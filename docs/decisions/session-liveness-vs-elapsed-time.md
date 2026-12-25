# 세션 생존 판정: 경과 시간인가 마지막 활동인가

상태: **✅ 확정: ㄷ 채택·구현 (2026-08-03)**
작성: 2026-08-03
관련 문서: [#92](https://github.com/Shadowfit/init/issues/92) (휴식 중 프레임 전송), [#98](https://github.com/Shadowfit/init/issues/98) · [PR #100](https://github.com/Shadowfit/init/pull/100) (타임아웃 세션의 AI 통보), [#77](https://github.com/Shadowfit/init/issues/77) (재부착 창)
관련 문서: [`./session-lifecycle-checklist.md`](./session-lifecycle-checklist.md), [`./session-end-trigger.md`](./session-end-trigger.md), [`./ai-load-budget.md`](./ai-load-budget.md)

> **2026-12-25 코드 기준 안내:** 유휴 기준은 권고대로 10분(`idle-minutes: 10`)이 들어가 있습니다. 회원 탈퇴 판정도 2026-08-22(#317)에 `last_active_at`으로 옮겼습니다. 앱은 이제 330ms 간격 사진이 아니라 관절 좌표를 초당 15장 목표로 보내고, 스키마는 `mysql/schema.sql`이 아니라 Flyway 마이그레이션에 있습니다. #92도 닫혔습니다. 아래 본문은 2026-08-03 당시 코드를 설명합니다.

> **✅ 결정 (2026-08-03): ㄷ 채택** — `last_active_at`을 신설하고 타임아웃·재부착 판정의
> 기준을 "시작 이후 경과 시간"에서 "마지막 활동 이후 경과 시간"으로 바꿉니다.
>
> ㄱ·ㄴ은 증상 하나만 가리지만, ㄷ은 §3의 세 증상을 모두 없앱니다. 초안에서 "바꿀 곳이 많다"고
> 본 근거 두 가지도 **확인해 보니 맞지 않았습니다**(§5-ㄷ 정정 참고).
>
> **아직 안 정한 것**: 유휴 기준 시간 `N`. §5-ㄷ에 근거와 권고를 적었고, 구현을 시작할 때 확정합니다.
>
> **반영한 코드 (2026-08-03)**:
> - `mysql/schema.sql` — `exercise_sessions.last_active_at DATETIME` 신설
> - `Session.lastActiveAt` + `timeoutThreshold(idleMinutes, bufferMinutes)` — 활동이 있으면
>   `last_active_at + idleMinutes`, 없으면 **기존 식을 그대로 사용**(아래 정정 참고)
> - `PoseDataService.savePoseDataBatch` — 기존 `JdbcTemplate` 경로에 `last_active_at` 갱신 추가
> - `SessionTimeoutScheduler` · `SessionService.findReattachableSession` — 같은 식을 그대로 공유(현행 유지)
> - `application.yml` — `exercise.session.timeout.idle-minutes: 10` 신설,
>   `default-buffer-minutes`는 **첫 rep 전 준비 구간에만** 쓰도록 의미 축소
> - 통계는 별도로 손대지 않았습니다. 기준 시각이 바로잡히면 `getWeeklyActivity`가 부풀려지는 문제도 함께 사라집니다

---

## 1. 요약

세션이 살아 있는지를 **활동이 아니라 시작 이후 경과 시간**으로 판단하고 있습니다. 서버는 "지금 프레임이 오고 있다"는 사실을 알면서도 생존 판정에 쓰지 않습니다.

증상 세 가지가 모두 여기서 나옵니다. 통계가 부풀려지고, 그만둔 세션이 방치되고, 운동 중인 세션이 끊깁니다.

---

## 2. 현재 코드 (2026-08-03, `cf5b843` 기준)

### 2-1. 타임아웃 식은 `start_time` 기준입니다

```java
// Session.isTimedOutAt / timeoutThreshold
타임아웃 = start_time + expectedDurationMinutes + defaultBufferMinutes
```

스쿼트(`expectedDurationMinutes=15`) + 버퍼 30분 = **시작 후 45분**. `SessionTimeoutScheduler`가 1분마다 훑어 이 기준을 지난 `IN_PROGRESS`를 `FAILED`로 바꿉니다.

**이 식에는 활동이 들어가지 않습니다.** 프레임이 지금 들어오고 있든, 끊긴 지 40분이 지났든 결과가 같습니다.

### 2-2. 세션 행에는 "마지막으로 살아있던 시각"이 없습니다

`exercise_sessions`가 가진 시각은 둘뿐입니다.

| 컬럼 | 채우는 주체 | 뜻 |
|---|---|---|
| `start_time` | `createSession` | 시작 시각 |
| `end_time` | `endSession` | **운동이 끝난 시각** |
| `end_time` | `markAsFailedIfStillInProgress` | **세션이 죽은 시각** |

`end_time` 한 컬럼에 두 가지 뜻이 있습니다. [#98](https://github.com/Shadowfit/init/issues/98)과 **같은 문제**입니다. 그때는 `endSession`의 중복 처리 방지 코드가 두 뜻을 구분하지 못해 AI 통보를 빠뜨렸습니다.

### 2-3. 활동 신호는 있지만 세션이 보지 않습니다

앱은 `intervalMs = 330`(당시 [`exercise.tsx` 149행](https://github.com/Shadowfit/init/blob/cf5b843/frontend/app/(tabs)/exercise.tsx#L149))으로 **초당 약 3회** 프레임을 보냅니다. 앱이 닫히면 그 흐름이 끊깁니다. 즉 **"멈췄다"는 신호는 서버에 실시간으로 도착합니다.**

그 흔적은 `pose_data.created_at`에 남습니다(DB `DEFAULT CURRENT_TIMESTAMP`, `PoseDataService`). 다만 **그 값을 세션 판정에 쓰는 코드가 없습니다.**

---

## 3. 증상 셋, 원인은 하나

### 3-1. 주간 통계 부풀림

`getWeeklyActivity`는 status를 가리지 않습니다.

```java
// SessionRepository.findWeeklySessionsWithExercise — status 조건 없음
"SELECT s FROM Session s JOIN FETCH s.exercise " +
"WHERE s.member.id = :memberId AND s.startTime BETWEEN :start AND :end"

// SessionService.getWeeklyActivity
Duration.between(s.getStartTime(), s.getEndTime()).toMinutes()
```

FAILED 세션이 그대로 합계에 들어가고, 그 `end_time`은 **운동이 끝난 시각이 아니라 타임아웃 처리된 시각**입니다.

**경우 A: 종료를 눌렀는데 덮어써짐**

```
09:00  운동 시작                    status=IN_PROGRESS, end_time=null
09:10  사용자가 "종료" 누름          end_time=09:10   ← 실제 10분 운동
       (status 는 IN_PROGRESS 유지 — 전환은 applyComplete 몫)
       ...AI 결과가 끝내 오지 않음...
09:46  스케줄러 → FAILED, end_time=09:46   ← 덮어쓴다
```
→ 실제 **10분**이 통계엔 **46분**.

**경우 B: 종료를 아예 안 누름 (더 흔합니다)**

```
09:00  운동 시작
09:10  앱을 그냥 닫음 / 배터리 나감    end_time 계속 null
09:46  스케줄러 → FAILED, end_time=09:46
```
→ 덮어쓸 값조차 없지만 결과는 똑같이 **46분**. 종료를 누르지 않고 나가기만 하면 생기므로 경우 A보다 자주 일어납니다.

> **⚠️ 실측하지 않았습니다.** 위 내용은 코드를 읽고 추론한 시나리오입니다. 운영 데이터로 FAILED 세션의 `end_time - start_time` 분포를 본 적이 없습니다.

### 3-2. 방치: 그만뒀는데 45분간 IN_PROGRESS

09:03에 앱을 닫아도 09:46까지 `IN_PROGRESS`입니다. 그동안 다음 문제가 생깁니다.

- `createSession`이 `SESSION_ALREADY_IN_PROGRESS`(409)로 막아 새 운동을 시작할 수 없습니다
- AI 메모리의 `SessionState`도 그대로 남습니다

[#59](https://github.com/Shadowfit/init/issues/59) 1·2단계(활성 세션 조회 + 재부착)로 **우회**할 길은 생겼지만, **막히는 원인 자체**는 그대로 남아 있습니다.

### 3-3. 운동 중인데 끊김

반대 방향입니다. 45분 넘게 운동하면 **프레임이 지금 들어오고 있는데도** 스케줄러가 `FAILED`로 바꿉니다. 서버는 세션이 활성이라는 증거를 받고 있으면서도 경과 시간만 보고 종료합니다.

[PR #100](https://github.com/Shadowfit/init/pull/100) 이후 그 순간 AI에 `StopAnalysis`가 나가므로, **운동 중에 분석이 끊깁니다.** #100 이전에는 AI가 모르고 계속 돌았습니다. #100의 수정은 옳지만, 이 경로에서는 증상이 더 눈에 띄게 됐습니다.

> **⚠️ 미확인.** 45분 이상 운동이 실제로 얼마나 되는지 모릅니다. `expectedDurationMinutes`가 종목별로 다르고 버퍼가 30분이라 여유가 있어 보이지만, 세트 사이 휴식이 길면 도달할 수 있습니다.

---

## 4. 왜 "빼면 되지 않나"가 안 되는가

`end_time`에서 45분을 빼서 복원하자는 접근은 **성립하지 않습니다.** 45분은 지연이 아니라 **상한**이라, 스케줄러 발동 시각이 사용자가 멈춘 시각과 무관하게 `start_time`에 매달려 있기 때문입니다.

| 실제로 멈춘 시각 | 스케줄러 발동 | 45분 뺀 값 | 맞나 |
|---|---|---|---|
| 09:10 (10분 운동) | 09:46 | 09:01 | ❌ |
| 09:40 (40분 운동) | 09:46 | 09:01 | ❌ |
| 09:03 (3분 운동) | 09:46 | 09:01 | ❌ |

언제 멈췄든 `start_time + 1분`쯤이 나옵니다. **"항상 과대"가 "항상 약 0분"으로 바뀔 뿐**이고, 40분 운동한 사용자의 기록이 1분이 됩니다. 게다가 45분은 상수도 아닙니다. `expectedDurationMinutes`가 종목마다 다릅니다.

**없는 정보를 계산으로 되살릴 수는 없습니다.** 세션 행에 "언제 멈췄나"가 없다는 점이 문제의 핵심입니다.

---

## 5. 선택지

| 안 | 무엇을 바꾸나 | 3-1 | 3-2 | 3-3 | 바꿀 곳 |
|---|---|---|---|---|---|
| **ㄱ** | 통계에서 FAILED 제외 | ✅ | ❌ | ❌ | 최소 |
| **ㄴ** | `pose_data.MAX(created_at)`를 종료 시각으로 | ✅ | ❌ | ❌ | 작음 |
| **ㄷ** ← 채택 | `last_active_at` 컬럼 신설 + 타임아웃 기준 교체 | ✅ | ✅ | ✅ | **중간** (초안 "큼"에서 정정) |
| **ㄹ** | 현행 유지 | — | — | — | 0 |

### ㄱ. 통계에서 FAILED 제외

`findWeeklySessionsWithExercise`에 status 조건을 넣습니다.

- **장점**: 한 줄만 고치면 됩니다. 부풀려지는 문제가 바로 사라집니다
- **단점**: **실제로 운동한 세션이 통째로 사라집니다.** [PR #100](https://github.com/Shadowfit/init/pull/100) 이후 대부분의 타임아웃 세션은 AI 콜백으로 COMPLETED가 되므로 해당 범위가 줄긴 했습니다. 다만 AI가 세션을 잃은 경우(`success=false` → `TERMINAL_FAILED`)는 FAILED로 남고, 그 세션의 `pose_data`에는 rep이 있습니다
- 3-2·3-3은 그대로라 **증상 하나만 가립니다**

### ㄴ. `pose_data`에서 실제 종료 시각을 읽습니다

```sql
SELECT MAX(created_at) FROM pose_data WHERE session_id = ?
```

- **장점**: 추정이 아니라 **실제로 일어난 일의 기록**입니다. 쓰기 경로를 전혀 건드리지 않아 아래 ㄷ의 락 문제가 없습니다
- **단점**
  - 프레임이 0개인 세션(시작하자마자 이탈)은 여전히 답이 없습니다
  - 다운샘플(R=5, [`./pose-ingest-downsampling.md`](./pose-ingest-downsampling.md))로 마지막 프레임이 실제 종료보다 **앞설 수 있습니다.** 최대 몇 초 수준으로 보이나 **미측정**
  - 조회 비용 미측정. `pose_data`는 파티셔닝돼 있고 세션당 ~750행 규모
- 타임아웃 판정을 바꾸지 않으므로 3-2·3-3은 그대로입니다

### ㄷ. `last_active_at` 신설 + 타임아웃 기준 교체 ← **채택**

세 증상을 모두 해결하는 유일한 안입니다. 초안에서는 "바꿀 곳이 많다"고 봤지만 **그 근거 두 가지가 확인해보니 성립하지 않았습니다.**

#### 정정 1: `@Version`이 계속 올라가는 일은 생기지 않습니다

초안에는 *"프레임마다 세션 행을 UPDATE 하면 version이 초당 3회 올라가 낙관적 락 경쟁이 상시화된다"* 고 적었습니다. **틀렸습니다. Spring은 개별 프레임을 받지 않습니다.**

`exercise.proto` 기준 AI → Spring 방향 RPC는 셋뿐입니다.

| RPC | 호출 시점 |
|---|---|
| `SavePoseDataBatch` | **rep 완성 시** |
| `ReportFeedbackBatch` | 피드백 묶음 |
| `CompleteAnalysis` | 세션 종료 시 |

프레임은 앱 → `ai-server`로만 흐릅니다. Spring의 활동 신호는 **처음부터 rep 단위**이고, 프레임 단위로 쓰려면 새 RPC(하트비트)부터 만들어야 하는데, 그럴 이유가 없습니다.

따라서 쓰는 곳은 한 군데로 정해집니다.

```java
// PoseDataService.savePoseDataBatch — 이미 JdbcTemplate 배치가 도는 곳
jdbcTemplate.update("UPDATE exercise_sessions SET last_active_at = ? WHERE id = ?", now, sessionId);
```

- **rep 당 1회** — 몇 초에 한 번이라 한 행에 쓰기가 몰리지 않습니다
- **`JdbcTemplate`이라 `@Version`을 건드리지 않습니다.** AI 콜백과 스케줄러의 경쟁을 막는 기존 동작은 그대로입니다
- 그 메서드가 이미 `JdbcTemplate` 배치를 쓰고 있어 넣기에 자연스러운 위치입니다

#### 정정 2: [#92](https://github.com/Shadowfit/init/issues/92)를 먼저 끝낼 필요는 없습니다

초안에는 *"#92가 휴식 중 프레임 전송을 줄이면 생존 신호가 함께 사라지므로 두 이슈를 같이 결정해야 한다"* 고 적었습니다. **과장이었습니다.** 신호가 나오는 곳이 프레임이 아니라 **rep 완성**이므로, #92가 휴식 중 전송을 줄여도 rep은 그대로 완성되고 갱신도 그대로 일어납니다.

다만 완전히 독립은 아닙니다. 아래 `N`을 정할 때 "휴식 중 갱신이 멈추는 구간"의 길이가 #92의 구현에 따라 달라질 수 있습니다. **함께 보되, 서로 기다리지는 않습니다.**

#### 남는 제약: 신호가 rep 단위라 촘촘하지 않습니다

휴식 동안에는 rep 이 안 나오므로 갱신이 멈춥니다. 그래서 유휴 기준 시간 `N`을 **휴식보다 넉넉히** 잡아야 합니다.

- 세트 사이 휴식은 90초까지 관측됐습니다([#91](https://github.com/Shadowfit/init/issues/91) 재현)
- **권고: `N = 10분`** — 90초 휴식에 여유가 크고, 이탈한 세션이 45분이 아니라 10분 만에 정리됩니다. `N`이 무엇이든 현행 45분보다 낫다는 것이 이 결정의 핵심이라, 값 자체는 구현을 시작할 때 확정합니다
- rep이 아직 하나도 없는 세션(준비·자세 잡는 중)은 `last_active_at`이 null이므로 **기존 식(`start_time + 예상 운동시간 + 버퍼`)을 그대로 씁니다**

> **📌 구현 중 정정 (2026-08-03)** — 이 문단은 처음에 *"`COALESCE(last_active_at, start_time)`로
> 대신 쓰면 현행과 같은 동작이라 안전하다"* 고 적었습니다. **부정확했습니다.** `COALESCE`로 기준 시각만 바꾸면
> 활동이 없는 세션은 `start_time + N`(=10분)이 되어, 자세를 잡거나 워밍업하느라 첫 rep이 늦는
> 사용자의 세션을 **시작 10분 만에 끊습니다.** 종전(45분)보다 오히려 이릅니다.
>
> "현행과 같은 동작"이 되려면 활동이 없을 때 **기존 식 전체**를 써야 합니다. 그래서 구현은 두 구간으로
> 나뉩니다. 첫 rep 전에는 종전과 완전히 동일하고, 첫 rep이 들어오는 순간 유휴 판정으로 넘어갑니다.
> `default-buffer-minutes`를 지우지 않고 **준비 구간 전용으로 남긴** 이유가 이것입니다.

#### 영향: 재부착 판정도 함께 바뀝니다 (의도한 것)

`SessionService.findReattachableSession`은 스케줄러와 **같은 식**(`Session.isTimedOutAt`)을 일부러 공유합니다. 두 기준이 어긋나면 "재부착은 됐는데 곧 끊기는" 세션이 생기기 때문입니다(당시 `SessionService` 78~80행 주석).

그래서 ㄷ를 하면 재부착 가능 여부도 **"45분 지났나" → "최근에 활동했나"** 로 바뀝니다. 이쪽이 더 맞습니다. 40분 쉬다 돌아온 사람은 이어서 할 상황이 아니고, 5분 전까지 운동하던 사람은 이어서 하는 것이 맞습니다.

### ㄹ. 현행 유지

- 3-2·3-3은 사용자에게 드러나는 빈도가 아직 측정되지 않았습니다
- 3-1은 드러나지만 **얼마나 부풀었는지 실측이 없습니다**
- 유지한다면 그 근거(빈도 미측정)를 남기고, 측정 결과가 나오면 재개하는 조건부 결정이어야 합니다

---

## 6. 왜 ㄷ 인가

**ㄷ만 원인을 고칩니다. ㄱ·ㄴ은 증상을 하나씩 가립니다.**

원인은 §1 그대로 "생존을 활동이 아니라 경과 시간으로 판단한다"이고, 그 기준을 바꾸는 것은 ㄷ뿐입니다. ㄱ·ㄴ은 통계(3-1)만 손대고 방치(3-2)·조기 종료(3-3)는 그대로 남깁니다.

- **ㄱ을 안 쓰는 이유** — FAILED를 통계에서 빼면 부풀림은 사라지지만 **실제로 한 운동도 같이 사라집니다.** 고치는 것이 아니라 가리는 것입니다
- **ㄴ을 안 쓰는 이유** — `pose_data.MAX(created_at)`는 근거가 실재하고 쓰기 경로도 안 건드려 매력적이지만, **읽는 시점에만 답합니다.** 타임아웃 판정을 바꾸지 못하므로 3-2·3-3이 남습니다. ㄷ를 하면 같은 정보를 세션 행이 이미 들고 있어 이 조회가 불필요해집니다. 즉 ㄴ은 ㄷ의 하위집합이고, 먼저 하면 두 번 손대게 됩니다
- **ㄷ은 초안 평가보다 바꿀 곳이 적습니다**(§5-ㄷ 정정 1·2 참고). 쓰는 곳이 `savePoseDataBatch` 한 곳으로 정해지고, `@Version` 경쟁도 없고 #92를 기다릴 필요도 없습니다

ㄷ는 부수적으로 **재부착 판정까지 옳은 기준으로** 바꿉니다(§5-ㄷ 영향).

---

## 6-1. 같은 문제를 이미 따로 우회한 곳이 있습니다 (구현 중 발견)

**회원 탈퇴 가드가 이 판정을 이미 자기 방식으로 하고 있습니다.** 당시 `MemberService` 171행이
`poseDataRepository.countSince(inProgressIds, since)`로 "최근 `active-workout-idle-seconds`(180초)
동안 `pose_data` 유입이 있었나"를 보고, 없으면 죽은 세션으로 간주해 탈퇴를 허용합니다([#87](https://github.com/Shadowfit/init/issues/87)).

설정 주석의 근거가 이 문서의 진단과 같습니다.

> *"상태값만 보면 좀비 세션 때문에 운동 중이 아닌 사용자가 최대 ~45분간 탈퇴하지 못한다"*
> *"휴식 중에는 rep이 완성되지 않아 AI가 콜백을 안 보내므로 Spring이 보기엔 죽은 세션과 구분되지 않는다"*

즉 **같은 원인(§1)을 한 곳에서만 우회한 전례**가 있고, 이번 ㄷ은 그것을 전체 기준으로 넓힌 것입니다.

**지금 통합하지 않습니다.** 탈퇴 가드는 동작 중이고 기준 시간도 다릅니다(180초와 10분). 각자 근거가 있는데,
180초는 세트 휴식 90초의 2배이고 10분은 유휴 판정에 여유를 둔 값입니다. `last_active_at`으로 바꾸면 `countSince` 조회가
사라지지만, 그건 **후속 정리**이지 이 변경의 일부가 아닙니다. 별도 이슈로 남깁니다.

---

## 7. 구현 전에 정하거나 재야 할 것

이 문서의 근거는 **모두 코드를 읽고 추론한 것**입니다. 결정(ㄷ)은 "어느 방향이 원인을 고치는가"로 내렸고, 아래는 그 방향 안에서 남은 값·수치입니다.

**정할 것**

1. **유휴 기준 시간 `N`**: 권고 10분(§5-ㄷ). 세트 사이 휴식 90초 관측치보다 넉넉해야 한다는 것이 하한 근거입니다. 상한 근거(너무 길면 방치가 남는다)는 재보지 않았습니다

**잴 것**

2. **rep 간격의 실제 분포** — `N`의 하한을 90초 하나가 아니라 분포로 잡을 수 있습니다. `pose_data.created_at`으로 사후 계산 가능
3. **`savePoseDataBatch`에 UPDATE 한 번을 추가하는 비용** — rep 당 1회라 작을 것으로 보나 재지 않았습니다. 같은 트랜잭션 안 배치 INSERT 뒤에 붙습니다
4. **`last_active_at` 인덱스 필요 여부** — 스케줄러가 `findByStatus(IN_PROGRESS)`로 전체를 훑은 뒤 애플리케이션에서 거르는 현재 구조라 당장은 불필요해 보입니다. 훑는 대상이 커지면 재검토

**여전히 미측정 (결정을 바꾸지는 않음)**

5. **FAILED 세션의 `end_time - start_time` 분포** — 3-1의 실제 크기
6. **45분 이상 운동의 빈도** — 3-3이 실제로 얼마나 일어나는가

5·6은 운영 데이터가 필요합니다. 값이 작더라도 ㄷ가 원인을 고친다는 판단은 바뀌지 않으므로 **결정의 전제가 아니라 우선순위의 근거**입니다.

부하 관련 수치는 [`./load-test-glossary.md`](./load-test-glossary.md)의 환경 한계(i3-6100 2물리코어에 MySQL과 백엔드를 함께 돌림)가 그대로 적용되므로 **절대값이 아니라 상대값·차이로만** 읽어야 합니다.
