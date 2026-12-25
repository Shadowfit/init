# Decision: 운동 목표(Goal) 도메인 설계 (BE-06)

상태: **✅ 확정 (2026-08-30 사용자 확인)**. §3·§4·§5·§7 추천안을 그대로 채택했습니다(rolling window). 구현할 때 §2(갱신 위치)·§6(마이그레이션 번호)을 따릅니다
작성: 2026-08-30
배경: BE-07·BE-08을 하기로 하면서 BE-06(목표 CRUD)도 함께 할지 물었습니다. 기술적으로 연결된 부분이 없어 따로 하기로 했습니다. 다만 처음 문서(`22-backend-tasks-detail.md`)에 "goalType 정의가 비개발자 합의 필요"라고 적혀 있어, 구현 전에 정할 내용을 이 문서에 정리했습니다.
관련 문서: [`../tasks/22-backend-tasks-detail.md`](../tasks/22-backend-tasks-detail.md) §BE-06(처음 정한 범위), [`../tasks/24-semester2-plan.md`](../tasks/24-semester2-plan.md) Week3-4(처음 일정), [`../PRD.md`](../PRD.md) §5-3, [[project_squat_first]]

> 결정 ✅는 사용자가 확인한 뒤 적습니다. 이 문서는 분석과 추천입니다.

---

## 1. 이미 정한 범위 (22-backend-tasks-detail.md 기준)

| 항목 | 내용 |
|---|---|
| 엔티티 | `Goal` — `id`, `member`(FK), `goalType`, `targetValue`, `currentValue`, `periodStart`, `periodEnd`, `status`(IN_PROGRESS/ACHIEVED/FAILED) |
| Endpoint | `POST/GET/PATCH/DELETE /goals` |
| MVP 권장 | `goalType` 1종(`WEEKLY_SESSIONS`)부터 |
| 진척 갱신 | "세션 종료 콜백 시점에 `currentValue` 자동 증가". 어디서 갱신할지는 처음 문서에 구체적으로 적혀 있지 않음 |

처음 추정은 5h입니다. §2에서 진척을 실제로 어디서 갱신할지, §3~5에서 나머지 미결정 항목을 다룹니다.

---

## 2. 처음 문서에 적힌 갱신 위치가 지금 코드와 다름

`22-backend-tasks-detail.md`·`PRD.md`에는 "세션 종료 콜백(`CompleteAnalysis` 핸들러)"에서 진척을 갱신한다고 적혀 있지만 그런 이름의 핸들러는 없습니다. 코드를 확인한 결과입니다.

- 세션 완료는 `SessionService.applyComplete(request)`(`backend/src/main/java/com/shadowfit/service/Exercise/SessionService.java:280-309`) 한 곳에서 처리합니다. AI의 gRPC `CompleteAnalysis` 콜백이 `completeSession`을 거쳐 `self.applyComplete()`를 호출합니다.
- 이 메서드는 이미 **같은 트랜잭션에서 두 가지를 함께 갱신합니다.** `dailyLogService.accumulateStats(...)`(:303-304)와 `precomputeReport(session)`(:306, precompute-on-write 패턴)입니다. `saveAndFlush(session)`(:300) 다음, `sessionMetrics.sessionTransition(...)`(:308) 이전입니다.
- `session.complete(...)`가 `transitioned=false`를 돌려주면(AI 재전송 등을 막는 멱등 처리) `applyComplete`는 바로 `return`하고 아무것도 갱신하지 않습니다(:296-298). **Goal 갱신을 이 검사 뒤에 두면 따로 멱등 처리를 만들지 않아도 중복으로 늘지 않습니다.**
- `applyComplete`를 호출하는 `completeSession`은 낙관적 락 충돌이 나면 최대 3회 재시도합니다(:262-277). 재시도할 때마다 `applyComplete`를 처음부터 다시 실행하므로 Goal 갱신도 반복 실행해도 문제가 없어야 합니다(위 멱등 처리로 해결됩니다).

→ **추천**: Goal 갱신은 `applyComplete`에서 `dailyLogService.accumulateStats`·`precomputeReport` 다음에 세 번째로 호출합니다(같은 트랜잭션). 세션 종료를 AI에 알릴 때는 아웃박스(비동기 at-least-once)를 쓰지만, 세션이 **완료될 때 함께 바뀌는 데이터**(dailyLog·report)는 모두 같은 트랜잭션에서 동기로 처리해 왔습니다. Goal도 같은 방식이 맞고, 별도 이벤트나 아웃박스는 과한 설계입니다.

---

## 3. goalType 범위

| 후보 | 세션 이벤트로 자동 갱신 가능? | squat-first와 충돌 | 비고 |
|---|:--:|:--:|---|
| **`WEEKLY_SESSIONS`** (추천) | ✅ `applyComplete` 1회당 +1 | 없음 (운동 종목과 무관한 총량) | 처음 문서에서 추천, 가장 단순 |
| **`WEEKLY_MINUTES`** (추천, 함께) | ✅ `exerciseMinutes`가 이미 `applyComplete`에서 계산됨(:302) | 없음 | `WEEKLY_SESSIONS`와 같은 곳에서 함께 처리할 수 있어 추가 작업이 거의 없음 |
| `TARGET_WEIGHT` 등 신체 지표 | ❌ 세션 완료와 무관한 별도 트리거(체중 기록 API 등) 필요 | 없음 | 이번 범위에서 빼기를 추천. 갱신 시점을 따로 설계해야 하는 별도 작업 |
| 운동 종목별 목표 (예: "스쿼트 주 3회") | ✅ | **충돌**. 지금은 스쿼트뿐이라 종목별로 나눌 의미가 없음 (BE-08 B안과 같은 이유) | 2학기 운동 확장 후 |

→ **추천**: `WEEKLY_SESSIONS` + `WEEKLY_MINUTES` 2종으로 시작합니다(둘 다 세션이 완료될 때 한 곳에서 갱신하므로 드는 시간이 같습니다). `TARGET_WEIGHT`·종목별 목표는 이번에 하지 않습니다.

---

## 4. 주간 기간을 정하는 방법

`periodStart`/`periodEnd` 컬럼을 어떻게 채우고 다음 주로 넘길지 정해야 합니다.

| 후보 | 설명 | 장단점 |
|---|---|---|
| (a) 스케줄러로 자동 갱신 | 매주 월요일 등 새 period 레코드 생성 + 이전 period status 확정 | `SessionTimeoutScheduler` 등과 같은 방식. 새 스케줄러 1개 추가, 타임존/기준 요일 정의 필요 |
| (b) 사용자 수동 설정 | 목표 생성 시 사용자가 `periodStart/End` 지정, 끝나면 갱신 안 함(끝난 목표는 그대로 종료) | 구현은 단순하지만 매주 자동으로 반복될 것이라는 사용자의 기대와 다름 |
| **(c) rolling window** (추천) | `periodStart/End` 컬럼을 없애고 조회할 때 "최근 7일"을 계산 | 스케줄러·컬럼·다음 주로 넘기는 로직이 필요 없어 작업이 크게 줄어듦. 다만 "이번 주(월~일) 목표"가 아니라 "최근 7일 누적"이 되어 처음 정한 것과 의미가 조금 다름. 괜찮은지 확인 필요 |

→ **추천**: (c). 스케줄러를 새로 만들지 않아 처음 추정(5h) 안에 끝낼 수 있습니다. `applyComplete`에서의 갱신도 "최근 7일 COMPLETED 세션 재집계" 또는 "currentValue 단순 +1, 매 조회 시 7일 넘은 값은 자동 제외" 중 하나로 단순하게 구현할 수 있습니다. 처음 정한 내용이 바뀌므로 사용자 확인이 필요합니다.

---

## 5. status(ACHIEVED/FAILED) 판정 시점

- (c) rolling window를 고르면 `status`를 저장하지 않고 조회할 때 `currentValue >= targetValue`로 계산할 수 있습니다. 배치가 필요 없습니다.
- (a)/(b)를 고르면 기간이 끝날 때 status를 확정하는 배치/스케줄러가 필요합니다.

→ §4에서 (c)를 고르면 이 항목도 함께 단순해집니다.

---

## 6. 마이그레이션 번호

- 지금 워킹트리에 `V11__add_trainer_assignments_table.sql`(커밋 전, 다른 작업)이 있습니다. `goals` 테이블은 구현을 시작할 때 워킹트리를 다시 확인하고 `V12` 이후 번호로 정해야 겹치지 않습니다.

---

## 7. 결정 항목 (✅ 2026-08-30 확정)

| 결정 | 후보 | 확정 | 비고 |
|---|---|:--:|---|
| goalType 범위 | `WEEKLY_SESSIONS`만 / `+WEEKLY_MINUTES` / `TARGET_WEIGHT` 포함 | ✅ **WEEKLY_SESSIONS + WEEKLY_MINUTES** | §3 |
| 진척 갱신 위치 | `applyComplete` 내 동기 / 별도 이벤트·아웃박스 | ✅ **`applyComplete` 동기** (기존 precomputeReport와 같은 곳) | §2 |
| period 정책 | (a) 스케줄러 / (b) 수동 / (c) rolling window | ✅ **(c) rolling window** | §4 |
| status 판정 | 조회 시 계산 / 배치 확정 | ✅ **조회 시 계산** | §5 |
| 마이그레이션 번호 | — | 시작할 때 다시 확인, V12+ | §6 |

---

## 결정 로그

- **2026-08-30 (초안)**: BE-06 분석 문서 작성. 처음 문서에 적힌 갱신 위치("CompleteAnalysis 콜백 핸들러")가 지금 코드와 다르다는 것을 확인. 세션 완료는 `SessionService.applyComplete()` 한 곳에서 처리하고, 이미 `dailyLogService.accumulateStats`·`precomputeReport`를 같은 트랜잭션에서 실행합니다(§2). Goal 갱신도 같은 곳에 추가하기를 추천. goalType은 WEEKLY_SESSIONS+WEEKLY_MINUTES로 줄이기를 추천(§3), 기간은 rolling window로 단순하게 하기를 추천(§4, 처음 정한 컬럼을 없애므로 사용자 확인 필요).
- **2026-08-30 (확정)**: 사용자가 rolling window(§4 (c)안)로 확정. §3·§5·§7 추천안도 그대로 채택. `periodStart`/`periodEnd` 컬럼은 빼고 `goals` 테이블을 설계할 때 반영. BE-06은 BE-07·BE-08 다음에 시작([[결정은 사용자가, Claude 는 추천만]]).
- **2026-12-25 (변경)**: 측정된 것이 없는 세션(0회이고 점수도 없음)은 목표에 세지 않기로 사용자가 결정. 출석과 같은 규칙(`Session.isMeasured`)이며 주간 요약의 세션 수와 운동한 날에도 똑같이 적용합니다.

---

## 관련 문서

- [`../tasks/22-backend-tasks-detail.md`](../tasks/22-backend-tasks-detail.md): BE-06을 처음 정한 문서
- [`../tasks/24-semester2-plan.md`](../tasks/24-semester2-plan.md): Week3-4 처음 일정(참고용, 위 정정은 반영하지 않음)
- [`../../backend/src/main/java/com/shadowfit/service/Exercise/SessionService.java`](../../backend/src/main/java/com/shadowfit/service/exercise/SessionService.java): 갱신 위치의 근거인 `applyComplete`(:280-309), `precomputeReport`(:372-392)
- [`./recommendation-algorithm.md`](./recommendation-algorithm.md): 같은 형식으로 작성한 BE-08 분석 문서("결정은 사용자가" 원칙도 같음)
