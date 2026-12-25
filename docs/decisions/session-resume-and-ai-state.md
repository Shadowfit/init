# 세션 이어하기와 AI 분석 상태의 유실

작성일: 2026-07-29 (최종 수정 2026-07-31, §7-4는 2026-12-25)
상태: **A+B 확정·구현·통합 검증 완료 (2026-07-31).** 정한 것은 §6-1, 남은 결정은 §6-2, 구현 후 남은 문제는 §7에 있습니다
대상: 기존 UX 기능의 정합성 결함 (백엔드 Spring)
관련 문서: [`outbox-reliable-messaging.md`](./outbox-reliable-messaging.md)(§3-2 AI 상태 한계), [`session-lifecycle-checklist.md`](./session-lifecycle-checklist.md), [`pose-ingest-downsampling.md`](./pose-ingest-downsampling.md), 이슈 [#59](https://github.com/Shadowfit/init/issues/59)

> **2026-12-26 코드 기준 안내:** 이슈 #59와 #75는 닫혔고, 앱도 `GET /sessions/active`와 `POST /sessions/{id}/reattach`를 부릅니다. 그래서 §2-3과 §7-2의 «앱에 이어하기가 없다»는 당시 상태입니다. 지금 앱은 사진 대신 관절 좌표를 `/pose/frames`로 보내므로 `pose.py`와 `/pose`에 대한 설명도 당시 기준입니다(#1127). 세션 정리에는 30분 버퍼와 별도로 10분 유휴 기준이 생겼습니다(`exercise.session.timeout.idle-minutes`). 줄 번호는 모두 작성 당시 기준입니다.

---

## 0. 목적

> **"앱을 나갔다 돌아오면 하던 운동을 이어서 한다"는 기능이, AI 프로세스가 한 번 재시작하면 아무 표시 없이 동작하지 않는 문제**를 고칩니다.

---

## 1. 의도한 설계

사용자가 운동 중에 앱을 나가도 세션을 이어갈 수 있어야 합니다. 그래서 다음과 같이 했습니다.

- 앱을 나갈 때 `endSession`을 **부르지 않습니다.** 세션은 `IN_PROGRESS`로 남습니다
- `SessionTimeoutScheduler`의 버퍼(기본 30분, `SessionTimeoutScheduler:39`)가 그 사이 세션이 정리되지 않게 합니다

이 버퍼는 «장애 대비 안전장치»로만 알려져 있었지만, **실제로는 이어하기 기능이 여기에 의존합니다.** 이 점이 문서에 없었습니다.

---

## 2. 문제: 이어하기는 DB만 보는데 실제 상태는 AI 메모리에 있습니다

이어하기는 «DB에 세션이 `IN_PROGRESS`로 남아 있다»만 봅니다. 그런데 분석 상태는 **AI 프로세스 메모리**에 있고 `StartAnalysis`에서만 만들어집니다(`exercise_servicer.py:84`, `session_state.py`. TTL도 영속화도 없음).

이어할 수 있는 시간 안에 AI가 재시작(배포·OOM·크래시)하면 이렇게 됩니다.

```text
사용자 복귀 → 포즈 프레임 전송 → pose.py:64-69
    → get_registry().get(session_id) 가 None
    → success=False "세션 N이 시작되지 않았습니다 (StartAnalysis 먼저 호출 필요)"
```

**DB는 `IN_PROGRESS`라 앱은 «이어서 할 수 있다»고 보고 들어오지만, AI는 프레임을 모두 거부합니다.**

### 2-1. 복구 경로가 없습니다

백엔드 API에 다시 연결하는 엔드포인트가 없습니다. `POST /exercises/sessions`(시작), `PATCH /sessions/{id}/end`(종료), `DELETE /sessions/{id}` 뿐이고, `POST /exercises/sessions`는 **새 세션 행을 만듭니다**(`ExercisesController:52-63`).

### 2-2. 버퍼 시간으로는 풀 수 없는 문제 (면접에서 말할 만한 점)

이어할 수 있는 시간을 길게 잡을수록 사용자는 편하지만 **AI 상태가 사라질 수 있는 시간도 길어집니다.** 30분 버퍼는 이어하기를 위한 것인데 그 30분이 곧 위험한 시간입니다. **같은 값에 두 목적이 반대로 걸려 있습니다.** 버퍼를 줄이면 이어하기가 불편해지고, 늘리면 유실될 수 있는 시간이 늘어납니다. 값을 조정해서는 풀 수 없고 **상태를 잃지 않게 해야만 풀립니다.**

### 2-3. ✅ 앱 확인 완료 (2026-07-29): 문제는 한 단계 더 앞에 있었습니다

이 문서의 이전 판에는 «앱이 돌아올 때 무엇을 부르는지 미확인»이라고 적혀 있었습니다. `frontend/`를 모두 확인해 보니 **이어하는 코드가 아예 없었습니다.**

| 확인한 것 | 결과 |
|---|---|
| `AppState` 리스너 | `frontend/` 전체 **0건** |
| `beforeRemove` / `blur` 리스너, `BackHandler` | **0건** |
| 운동 화면의 `useFocusEffect` | 없음 |
| `exercise.tsx` useEffect cleanup 3개 | 전부 세션과 무관 |
| `sessionId` 저장 | 없음. 사라지는 `useState`(`exercise.tsx:72`), `persist` 없음, `async-storage`는 의존성에만 있고 import 0건 |

- 앱을 나갈 때 `PATCH /sessions/{id}/end`가 **불리지 않습니다**(뒤로가기도 `router.back()`뿐. `exercise.tsx:288`)
- 돌아올 때 실행되는 코드도 없습니다. `startSession`은 **녹화 버튼을 누를 때만** 부릅니다(`exercise.tsx:89`)

**그래서 §2의 진단은 «AI가 재시작하면 이어하기가 깨진다»가 아니라 «이어하기를 구현한 적이 없다»로 고칩니다.** AI 상태가 사라지는 것은 그다음 문제입니다. 30분 버퍼가 DB의 행을 남겨 두지만 **그것을 이어받는 코드가 앱에도 서버에도 없습니다.**

→ **B의 비용이 달라집니다.** 서버에 엔드포인트만 추가해서는 끝나지 않고 **앱 작업이 꼭 필요합니다.** `AppState` 처리, `sessionId` 저장, 돌아올 때 다시 연결하는 호출입니다. §5의 «B가 가장 적은 비용»은 *서버 기준*이고 전체 비용은 그만큼 늘어납니다.

> 자세한 내용과 프론트 담당용 정리는 [`../handoff/frontend-session-lifecycle.md`](../handoff/frontend-session-lifecycle.md), 이슈 [#59](https://github.com/Shadowfit/init/issues/59) 댓글을 참고해 주세요. 이어하기와 관계없는 앱 결함 2건(탭을 바꿔도 폴링이 계속됨, pose 응답 `success:false` 무시)도 거기에 정리했습니다.

---

## 3. 확인한 사실: 복구에 필요한 데이터는 이미 DB에 있습니다

### 3-1. 상태의 절반은 다시 만들 수 있습니다

| 다시 만들 수 있음 (DB에 있음) | 실제로 사라짐 |
|---|---|
| `exercise_id`, `exercise_type`, `persona` | `completed_reps` |
| `reference_angles` — `exercise_references`를 다시 조회 | `rep_count`, `rep_state`, `frame_index`, `previous_smoothed_knee` 등 분석기의 진행 상태 |

왼쪽은 `startAnalysis`가 **DB에서 읽어 넣은 것**입니다(`ExerciseAnalysisService:190`). 언제든 다시 만들 수 있습니다.

### 3-2. rep 데이터는 세션이 진행되는 동안 이미 Spring으로 옵니다 ★

AI는 세션이 끝날 때가 아니라 **진행 중에**, rep이 하나 완성될 때마다 그 rep의 프레임 묶음을 Spring에 보냅니다.

```text
pose.py:106-116   rep 완성 → spring_client.report_pose_data_batch(session_id, 프레임들)
                  ↓ gRPC
PoseDataService.savePoseDataBatch:58  →  pose_data 배치 INSERT
```

**AI 메모리가 사라져도 그때까지의 rep 데이터는 Spring DB에 남아 있습니다.** 그래서 다시 연결하는 방법(B)을 쓸 수 있습니다.

### 3-3. 다만 rep 번호가 없습니다

proto `PoseDataRequest`(`exercise.proto:99-104`)에도 `pose_data` 스키마(`mysql/schema.sql:106-117`)에도 rep 번호 컬럼이 없었습니다.

한 rep의 모든 프레임이 같은 `sync_rate`를 공유하므로(`pose.py:111`) "같은 `sync_rate` 연속 구간 = 1 rep"으로 셀 수는 있습니다. 그러나 **인접한 두 rep의 `sync_rate`가 우연히 같으면 하나로 합쳐져 실제보다 적게 셉니다**(`DECIMAL(5,2)`). 정확한 값의 출처로 쓰기에는 부족합니다.

> 다운샘플(`PoseDataService:68`, window 5에서 sync가 가장 낮은 프레임만 저장)을 하지만 rep마다 최소 1행은 남으므로 **rep 수를 세는 데는 영향이 적습니다.** 대신 rep 안의 프레임은 대부분 버려져 프레임 단위 복원은 어차피 할 수 없습니다.
>
> 바로잡은 것: 처음에는 «리포트의 worst 구간 분석도 rep 경계를 추측할 테니 `rep_number`가 그것도 고쳐준다»고 봤지만 **아닙니다.** `WorstSectionCalculator:20-21`은 rep이 아니라 **고정 프레임 윈도우**를 쓰고, 그것이 의도한 설계입니다(«단일 프레임은 노이즈 영향이 커서»). `rep_number`는 기존 버그를 고치는 것이 아니라 **이어하기만을 위해 새로 넣는 것**입니다.

---

## 4. 대안 비교

| # | 방식 | 복원되는 정도 | 비용 | 평가 |
|---|---|---|---|---|
| A | **명시적 실패 안내** | 없음(이어할 수 없다고 알림) | 낮음 | **어차피 필요.** B·C를 해도 상태가 없는 순간은 있음 |
| B | **다시 연결하는(재부착) 엔드포인트** | 세션과 완료 rep 수는 이어짐. **분석기 내부 상태는 초기화**(§4-0) | 낮음~중간 | **⭐ 추천(A와 함께)** |
| C | AI 상태 저장(Redis 등) | 스냅샷에 담은 만큼만. **무엇을 담느냐가 중요**(§4-0) | 중간 | 2순위. 별도 작업 |
| D | Spring이 모든 상태를 가짐 | 완전 | 높음 | 프로토콜이 크게 바뀜. 지금 규모에는 과함 |

### 4-0. ⚠️ 어디까지 복원되는가: «rep 하나 분량»이 아닙니다

이전 판에는 B 이후 남는 손실을 «rep 하나 분량 프레임», C를 «거의 완전»이라고 적었습니다. **둘 다 과장입니다.** `SessionState`(`session_state.py:31-51`)에서 사라지는 항목을 실제로 나열하면 다음과 같습니다.

| 항목 | `initial_rep_count` 주입(B)으로 복원? | `completed_reps` 저장(C)으로 복원? |
|---|---|---|
| `rep_count` | ✅ | ✅ |
| `completed_reps` (통계 집계용) | ❌ (Spring이 대신 집계할 수 있음) | ✅ |
| `rep_state` (`waiting_for_standing` 등) | ❌ **초기 상태로 돌아감** | ❌ 별도로 담아야 함 |
| `frame_index` | ❌ 0부터 | ❌ 별도 |
| `last_rep_frame_index` | ❌ | ❌ 별도 |
| `previous_smoothed_knee`, `recent_raw_knees` (스무딩 이력) | ❌ | ❌ 별도 |
| `current_rep_frames` (진행 중이던 rep) | ❌ 사라짐 | ❌ 사라짐(스냅샷 이후의 것) |

**실제 영향**: 이어한 직후 분석기는 «방금 시작한» 상태로 동작합니다. `rep_state`가 초기값이라 사용자가 이미 앉아 있으면 rep 감지가 한 박자 늦을 수 있고, 스무딩 윈도우(`recent_raw_knees`)가 비어 있어 **처음 몇 프레임의 sync_rate가 흔들립니다.** 진행 중이던 rep은 어느 방식으로도 살릴 수 없습니다.

**그래서 정확히 말하면 다음과 같습니다.**
- **B**: «세션과 완료 rep 수를 이어 붙인다. 분석기는 초기화되고 진행 중이던 rep은 버린다.» 사용자가 느끼기에는 *«카운트는 이어지지만 그 순간의 자세 판정은 잠깐 부정확할 수 있다»*입니다
- **C**: «무엇을 스냅샷에 담느냐에 따라 달라진다.» `completed_reps`만 담으면 B와 별 차이가 없고, `rep_state`와 스무딩 이력까지 담아야 실제로 이어집니다. **C를 고를 때는 «어디까지 담을지»를 정해야 하며**, 이것을 §6 미결정에 추가합니다.

이 손실을 **받아들일지, «이어한 뒤 첫 rep은 집계에서 뺀다» 같은 보정을 할지**도 정해야 합니다.

### A. 실패를 분명히 알리기
당시 `pose.py:66-69`는 `success=False`를 돌려줬지만 **앱이 이것을 어떻게 처리하는지 몰랐습니다**(§2-3). «세션 상태가 사라져 이어할 수 없음, 새로 시작»을 사용자에게 보여 주는 약속을 정합니다. 데이터는 여전히 잃지만 **보이지 않던 실패가 보이게** 됩니다. B나 C를 골라도 상태가 없는 순간은 있으므로 A는 따로 필요합니다.

### B. 다시 연결하는(재부착) 엔드포인트 (추천)
돌아올 때 앱이 부르면 Spring이 **같은 `sessionId`로** AI에 `StartAnalysis`를 다시 실행합니다. §3-1의 왼쪽은 DB에서 그대로 복원되고 새 세션 행은 만들지 않습니다.

- ⚠️ **무조건 덮어쓰면 안 됩니다.** `SessionStateRegistry.create:69-78`은 `self._sessions[session_id] = state`라 같은 id로 다시 부르면 **기존 상태가 그대로 사라집니다.** 이전 판에는 이것을 «변경 없이 자연히 되는 장점»으로 적었지만 **반대입니다.** AI 상태가 남아 있는데 재부착 요청이 오면(중복 호출, 네트워크 재시도, 빠르게 나갔다 돌아옴) **진행 중이던 rep과 스무딩 이력을 모두 버리게 됩니다.** 재부착이 필요 없는 경우에 오히려 피해를 줍니다.
  → **여러 번 불러도 안전해야 합니다.** 재부착할 때는 `get()`으로 먼저 확인해 **상태가 이미 있으면 아무것도 하지 않고 성공을 돌려주고**, 없을 때만 만듭니다. `StartAnalysis`를 그대로 쓰려면 «기존 상태가 있으면 보존» 조건을 넣거나 재부착 전용 RPC를 따로 둬야 합니다(→ §6-1에서 전용 RPC로 확정).
- rep 수까지 살리려면 `rep_number`가 필요합니다(§3-3). `SELECT MAX(rep_number) WHERE session_id = ?`로 정확히 복원합니다.
- 비용: 엔드포인트 1개 + proto 2벌 동기화(`ai-server/`·`backend/`) + `pose.py` 한 줄 + `PoseDataService` INSERT 컬럼 1개 + `ALTER TABLE`.

> 파이썬에서 바꿀 곳: `pose.py`에 `rep_number=rep_event.rep_number` 한 줄입니다. ([[feedback_minimize_python_changes]]. 가장 작지만 변경은 변경이라 적어 둡니다)

### C. AI 상태 저장
프레임마다가 아니라 **rep이 끝날 때마다** 스냅샷을 저장하면 쓰기 횟수를 감당할 수 있습니다. Redis는 백엔드 채용에서 자주 보는 기술이라 포트폴리오에도 도움이 됩니다([[user_career_target]], [`redis-introduction.md`](./redis-introduction.md)와 함께 보세요).

다만 **§4-0대로 «무엇을 담느냐»가 곧 복원되는 정도**입니다. `completed_reps`만 담으면 B와 별 차이가 없고(둘 다 분석기는 초기화됩니다), `rep_state`·`frame_index`·스무딩 이력까지 담아야 실제로 이어집니다. 그러면 스냅샷 크기와 직렬화 비용이 늘고, **rep 중간에 재시작하면 어차피 진행 중이던 프레임은 잃습니다**(스냅샷 이후의 것). 그래서 C의 가치는 «얼마나 담을지»를 정한 뒤에야 평가할 수 있어 §6에 미결정으로 적었습니다.

### D. Spring이 모든 상태를 가짐
AI가 rep마다 중간 보고를 하고 AI는 상태를 갖지 않는 방향입니다. `pose_data`가 이미 Spring에 오고 있어 방향은 자연스럽지만, 분석기의 진행 상태(`rep_state`, `previous_smoothed_knee` 등)까지 넘기려면 프로토콜이 크게 바뀝니다. 지금 규모에는 과합니다.

---

## 5. 추천: A + B

사용자도 **A+B**를 원했습니다(2026-07-29). 근거는 다음과 같습니다.

- A는 어느 방법을 골라도 필요합니다(상태가 없는 순간은 늘 있습니다).
- B는 «이어하기가 전혀 안 됨»을 «이어서 됨»으로 바꾸는 **가장 비용이 적은 방법**이고, §3-2대로 rep 데이터가 이미 DB에 있어 복원할 수 있습니다.
- C는 Redis 도입이라는 별도 결정이 필요해 지금 묶으면 작업이 커집니다. B 이후에 남는 차이가 작으므로 **나중에 확장할 수 있는 방법**으로 둡니다.

### 5-1. ⚠️ B에서 정할 것: rep 수를 누가 이어 붙이나

| 항목 | AI에 넘김 | Spring이 더함 |
|---|---|---|
| 방법 | `AnalyzeRequest`에 `initial_rep_count` 필드 추가 | AI는 0부터 다시 세고, 최종 집계 때 Spring이 재부착 이전 rep을 더함 |
| rep 번호 연속성 | ✅ 연속 | ❌ 세션 안에서 중복 → offset 처리 필요 |
| proto·AI 변경 | 필드 1개 추가 + 초기화 로직 | **거의 없음** ([[feedback_minimize_python_changes]]에 부합) |
| 집계 정확성 | AI가 그대로 보고 | Spring이 정확히 더해야 함 |

어느 쪽도 분명히 낫지 않습니다. **`pose_data`에 `rep_number`를 저장하기로 하면 번호가 겹치는 것이 실제 문제가 되므로 «AI에 넘김»이 유리합니다.** 반대로 rep 번호를 저장하지 않고 수만 맞추면 «Spring이 더함»이 비용이 적습니다.

---

## 6. 결정 상태

### 6-1. ✅ 확정 (2026-07-31, 사용자 확인)

| 항목 | 결정 | 구현 위치 |
|---|---|---|
| **선행**: 앱이 돌아올 때 부르는 것 확인 | 완료(2026-07-29). 이어하는 코드가 아예 없었음 | 이슈 #59 댓글 |
| **A+B 채택** | 확정 | 아래 전부 |
| `rep_number` 추가 | **추가함.** proto `PoseDataRequest` + `pose_data` 컬럼 | `exercise.proto`, `mysql/migrations/2026-07-31-add-pose-data-rep-number.sql` |
| §5-1 rep 카운트 | **AI에 넘김** (`ReattachRequest.initial_rep_count`) | `ExerciseAnalysisService.reattachSession` → `SessionStateRegistry.create_if_absent` |
| 재부착하는 곳 | **전용 엔드포인트 + 전용 RPC**: `POST /sessions/{id}/reattach`, `rpc ReattachAnalysis` | `SessionController`, `ExerciseServicer.ReattachAnalysis` |
| 멱등 처리 | 전용 RPC 안에서 `create_if_absent`. 상태가 있으면 그대로 두고 `already_active=true` 반환 | `session_state.py` |
| 분석기 상태 손실 | **받아들이고 응답에 표시.** 보정(첫 rep 제외)은 제대로 한 rep을 버리게 되어 쓰지 않음 | `ReattachSessionResponseDto.analyzerStateReset` |
| 시간 상한 | **타임아웃 스케줄러와 같은 식.** 값만 함께 쓰면 예상 운동시간이 긴 종목에서 어긋남 | `Session.isTimedOutAt`, 양쪽이 공유 |

**확정한 뒤 구현하면서 더 정한 것** (같은 결정의 연장이라 따로 확인받지 않고 진행했고, 근거는 코드 주석에 적었습니다):

- **재부착에 실패해도 세션을 `FAILED`로 바꾸지 않습니다.** 시작할 때는 AI가 죽으면 바로 FAILED로 바꿔 사용자가 다시 시작할 수 있게 하지만 재부착은 반대입니다. 살릴 수 있는 rep이 `pose_data`에 있는데 일시적인 gRPC 실패로 세션을 정리하면, 이 기능으로 지키려던 것을 이 기능이 없애게 됩니다. `503 W009`를 돌려주고 세션은 그대로 둡니다(다시 시도해도 안전하고 타임아웃이 상한입니다).
- **기준 각도를 복원하지 못하면 재부착 실패로 처리합니다.** 시작할 때는 경고만 하고 진행하지만(`sync_rate` 0), 이미 rep을 쌓은 세션을 그렇게 이어 붙이면 사용자는 이어진 줄 알고 뒷부분 기록만 모르는 사이에 틀어집니다.

### 6-2. 🔶 남은 미결정

- [x] ~~C(AI 상태 저장)를 언제 볼지~~ → **당분간 보지 않습니다** (2026-08-26, [`ai-backend-coupling.md §11`](./ai-backend-coupling.md) 결정 로그). 판단 기준인 AI 재시작 빈도를 배포 전에는 잴 수 없습니다. 비용은 확실한데 이득은 장애 확률에 비례하고, 그 확률을 모릅니다. A+B로 이미 대부분을 적은 비용으로 얻어 남은 이득도 작습니다. 다시 볼 조건은 그대로 AI 재시작 빈도 측정(배포 이후)입니다
- [ ] C를 하게 되면 스냅샷에 **어디까지 담을지**: `completed_reps`만이면 B와 별 차이가 없고, `rep_state`와 스무딩 이력까지 담아야 실제로 이어집니다
- [ ] §2-2를 근거로 **타임아웃 버퍼 30분 자체를 다시 검토**할지
- [x] ~~§7에 남은 문제(싱크 통계 구간이 맞지 않음)를 고칠지~~ → 이슈 [#75](https://github.com/Shadowfit/init/issues/75)로 나눈 뒤 **ㄱ안(Spring이 `pose_data`를 직접 집계)으로 고쳤습니다**(2026-08-01, 커밋 `ca17ec0`). §7-1 참고

---

## 7. ⚠️ 구현 후 남은 문제 (2026-07-31)

### 7-1. ~~싱크 통계는 재부착 이후 rep만 반영한다~~ → ✅ 해결 (2026-08-01, `ca17ec0`)

> **결론**: `applyComplete`에서 AI가 보낸 통계를 쓰지 않고 **`pose_data`를 `GROUP BY rep_number`로 직접 집계**하도록 바꿔 해결했습니다. 재부착 전 rep의 `sync_rate`는 AI 메모리에는 없어도 `pose_data`에는 남아 있으므로 **데이터를 가진 쪽에서 계산하면 됩니다.** max/min이 저장되지 않던 문제와 «rep이 있는데 0.0 저장»도 함께 풀렸습니다. 자세한 내용은 이슈 [#75](https://github.com/Shadowfit/init/issues/75)와 [`../tasks/29-ai-code-verification.md`](../tasks/29-ai-code-verification.md) §2-1에 있습니다.
>
> 아래는 **당시(2026-07-31)의 기록**입니다.

구현하다가 알게 된 사실입니다. `total_reps`가 `state.rep_count`가 아니라 **`len(state.completed_reps)`로** 계산되고 있었습니다(`exercise_servicer.py`). `rep_count`만 넘겨서는 최종 집계가 이어지지 않아, `total_reps = state.rep_count`로 함께 고쳤습니다.

그러나 **싱크 통계(`avg`/`max`/`min`)는 여전히 `completed_reps` 기준**이고, 재부착 이전 rep의 `sync_rate`는 AI 메모리에 없습니다(Spring의 `pose_data`에는 남아 있습니다). 그래서 재부착한 세션의 리포트는 다음과 같습니다.

| 지표 | 정확도 |
|---|---|
| `total_reps` | ✅ 정확 (전체) |
| `avg_sync_rate` | ⚠️ **재부착 이후 구간만** |
| `max`/`min` sync | ⚠️ 재부착과 무관하게 **항상 NULL**(아래 정정) |

즉 "12회 / 평균 싱크 78%"에서 12는 전체지만 78%는 후반 4회 기준일 수 있습니다. 고치려면 Spring이 `pose_data`의 `sync_rate`로 직접 집계해야 하는데, 이는 리포트 집계 경로(precompute-on-write) 변경이라 이번 범위 밖으로 두었습니다.

**2026-08-01 정정**: 위 표의 `max`/`min` 행은 원래 "재부착 이후 구간만"으로 적혀 있었으나 **틀렸습니다.** AI가 계산해 proto로 보내지만(`exercise.proto:112-113`) `SessionService.applyComplete:232-234`가 `totalReps`·`avgSyncRate`·`caloriesBurned`만 `set`해서 **`exercise_sessions.max_sync_rate`/`min_sync_rate`는 재부착과 무관하게 항상 NULL**입니다. 읽는 코드가 없어 당시 드러나는 문제는 없지만, 이 절을 고칠 때 avg만 고치면 그대로 남습니다. 이슈 [#75](https://github.com/Shadowfit/init/issues/75) 문제 2.

### 7-2. 앱에서 부르지 않으면 사용자에게는 달라지는 것이 없습니다 (당시 상태)

서버는 완성됐지만 `exercise.tsx`가 `AppState` 감지 → `GET /sessions/active` → `POST /sessions/{id}/reattach`를 부르지 않으면 이 기능은 쓰이지 않습니다. [`../handoff/frontend-session-lifecycle.md`](../handoff/frontend-session-lifecycle.md) 참고.

### 7-3. ✅ 실 gRPC 왕복 검증 완료 (2026-07-31)

Docker(MySQL + Spring + FastAPI)로 띄워 `POST /sessions/{id}/reattach` → `ReattachAnalysis` 왕복을 실제로 실행했습니다. 확인한 것은 11가지입니다.

| # | 시나리오 | 결과 |
|:--:|---|---|
| A | AI 상태 살아있을 때 재부착 | `alreadyActive=true`, 상태 보존 |
| B | **AI 컨테이너 재시작 후 재부착** | `restoredRepCount=3`, `analyzerStateReset=true`. AI 로그에 "rep 3부터 이어서 셈" |
| C | 재부착이 만든 상태가 레지스트리에 남는지 (재호출) | `alreadyActive=true`. `pose.py`가 보는 `get_registry().get()`과 같음 |
| D | **DB를 5로 올린 뒤 멱등 재호출** | `3` 반환. 살아 있는 AI 상태를 쓰고 DB는 보지 않는 설계대로 동작 |
| E | 없는 세션 / 남의 세션(시드 601) | 둘 다 404라 구분할 수 없음 |
| F | `endTime` 있고 `status=IN_PROGRESS` | 404 |
| G | 시작 -60분 (기준 15+30=45분) | **410** |
| H | 시작 -40분 (기준 직전) | 200. 경계가 스케줄러 식과 같음 |
| I | **AI 컨테이너 중지 후 재부착** | 503, **세션은 `IN_PROGRESS` 유지**(FAILED로 안 바뀜) |
| J | AI 복구 후 재시도 | 200. 503이 회복할 수 있는 실패였다는 것을 확인 |
| K | 기준 좌표 없는 종목으로 재부착 | AI가 거절, 503. 로그에 "기준 각도 시퀀스가 비어 있음" |

**함께 확인한 것**: 마이그레이션 2건(`rep_number`, `analysis_supported`)을 기존 Docker 볼륨에 실제로 적용해 동작을 확인했습니다.

**검증하다가 고친 것**: `W009` 메시지가 «분석 서버에 연결할 수 없어…»였는데, 이 코드는 두 경우(연결 실패 / AI 거절)에 함께 쓰입니다. K에서 **사용자에게 틀린 원인**을 알려 주고 있어 원인을 단정하지 않는 문구로 바꿨습니다.

**검증하지 못한 것**: 재부착 직후에 실제 포즈 프레임을 받는지입니다. 당시 `/pose`가 base64 이미지를 받아 MediaPipe를 돌리는 구조라 사람이 찍힌 실제 이미지가 필요했습니다. C와 D로 «레지스트리에 상태가 있다»까지는 확인했고 `pose.py`가 보는 것도 정확히 그 값입니다.

### 7-4. 네트워크가 끊긴 채로 시작하거나 종료할 때 (2026-12-25)

운동 «중»에 끊기는 것은 이미 처리하고 있었습니다(배너·자동 재개·묶음 재전송). 빠져 있던 것은 세션을 시작하고 끝내는 요청과 앱을 켜는 순간입니다.

| 상황 | 전 | 후 |
|---|---|---|
| 종료를 눌렀는데 서버에 안 닿음 | «세션 처리 중 오류»를 띄우고 운동 중으로 되돌아감 | 종료 대기로 바꾸고 닿을 때까지 다시 보낸 뒤 리포트를 엶 |
| 종료 대기 중 앱이 꺼짐 | 다시 켜면 끝낸 운동을 이어 하게 됨 | 세션 번호만 폰에 남겨 두고, 켜면 종료를 마저 보냄 |
| 시작 요청의 응답만 받지 못함 | 실패라고 알리면서 이어하기도 함께 실행됨 | 만들어진 세션이 있으면 알림 없이 잇고, 없을 때만 알림 |
| «연결 끊김»으로 멈춘 뒤 다시 시작 | 옛 세션 번호가 남아 이어하기가 막히고 409가 반복됨 | 진행 중이던 운동을 이음 |
| 끊긴 채 운동 화면을 엶 | 연결이 돌아와도 이어할 운동을 다시 찾지 않음 | 돌아오면 다시 찾음 |
| 온보딩을 마친 회원이 끊긴 채 앱을 켬 | 온보딩 첫 단계로 감 | 완료 사실을 폰에 남겨 메인으로 감 |

- 종료를 다시 보내도 되는 이유: `SessionService.endSession`이 멱등입니다.
- ⚠️ Claude 선택(사용자 미확정): 다시 보내는 간격 1·3·7·15초(`frontend/lib/pendingEnd.ts`).
- **한계**: 종료 시각은 서버가 요청을 «받은» 때입니다. 끊긴 채 오래 기다리면 운동 시간이 그만큼 길게 남습니다. 10분을 넘기면 서버의 유휴 정리가 세션을 먼저 끝냅니다.
- 검증은 가짜 서버·카메라를 쓴 화면 테스트로 했습니다(`frontend/__tests__/exerciseNetworkLoss.test.tsx`·`restoreSessionOffline.test.tsx`). 실제 폰에서 네트워크를 끊어 보지는 않았습니다(#1220).

---

## 결정 로그
- 2026-08-26: §6-2의 «C(AI 상태 저장)를 언제 볼지»를 정리했습니다. **당분간 보지 않습니다.**
  근거와 전체 논의는 [`ai-backend-coupling.md §7·§11`](./ai-backend-coupling.md)(분기 D)에
  있습니다. 요약하면, 처음에 기준으로 삼은 동시 사용자 조건(N=5, `ai-load-budget.md`)은 이미 20배
  넘게 넘었지만, 실제 기준인 «AI 재시작 빈도»는 배포 전에는 잴 수 없습니다. 비용은 확실하고 이득의
  확률은 모르므로 지금 만들면 손해일 가능성이 큽니다.
- 2026-07-29: 문서를 썼습니다. [`outbox-reliable-messaging.md`](./outbox-reliable-messaging.md) §3-2를 살펴보다가 **«AI 상태가 메모리에만 있다»가 outbox의 한계일 뿐 아니라 이어하기 기능을 모르는 사이에 깨뜨리고 있다**는 것을 알게 돼 문서를 나눴습니다. 이슈 [#59](https://github.com/Shadowfit/init/issues/59)를 등록했습니다. rep 데이터는 세션 중에 이미 `pose_data`에 쌓이지만(§3-2) rep 번호가 없다는 것(§3-3)을 확인했고, 대안 A~D를 비교해 **A+B를 권했습니다.** 사용자도 이쪽을 원했지만 **확정은 아니었고** §6에 미결정 8건이 있었습니다.
- 2026-07-29(리뷰 반영): CodeRabbit 지적으로 **과장 2건을 고쳤습니다.** ① B/C의 복원 범위: `initial_rep_count`·`completed_reps`만으로는 `rep_state`·`frame_index`·스무딩 이력이 복원되지 않으므로 «C는 거의 완전, B 이후 손실은 rep 하나 분량»은 틀렸습니다(§4-0 추가). ② 재부착이 `SessionStateRegistry.create`로 **살아 있는 상태를 덮어쓰는 것**을 장점으로 적었지만 반대로 위험입니다. 여러 번 불러도 안전한 처리가 필요합니다(§4-B). 미결정 3건을 추가했습니다. **추천은 그대로 A+B이고 아직 확정 전이었습니다.**
- 2026-07-31(확정·구현): §6의 미결정 중 구현에 필요한 4건을 사용자 확인으로 확정하고(§6-1) 구현했습니다. 범위는 proto 2벌 + pb2 4개 + DB 2 + Spring 10 + ai-server 3 + 테스트 2 = 21 파일입니다. **구현하다가** `total_reps`가 `state.rep_count`가 아니라 `len(completed_reps)`로 계산돼 rep 수를 넘기는 것만으로는 최종 집계가 이어지지 않는다는 것을 알게 돼 함께 고쳤습니다. 싱크 통계는 재부착 이후 구간만 반영해 §7-1에 적어 뒀습니다(당시 미해결). 테스트는 Spring 12개를 추가했고(전체 212 통과) ai-server 5개를 추가했습니다.
- 2026-07-31(통합 검증): Docker 컨테이너 3개로 실제 gRPC 왕복 11가지를 확인했습니다(§7-3). `W009` 메시지가 두 경우(연결 실패 / AI 거절)에 함께 쓰이면서 «연결할 수 없어»라고 원인을 단정해 뒤의 경우에 틀린 안내를 하던 것을 고쳤습니다. 남은 것은 재부착 직후 실제 포즈 프레임을 받는지 하나였습니다(`/pose`에 실제 이미지가 필요).
- 2026-07-29(앱 확인): §2-3의 미검증 항목을 확인했습니다. **앱에 이어하는 코드가 전혀 없어** 진단을 «AI가 재시작하면 깨짐»에서 «처음부터 구현되지 않음»으로 고쳤습니다. B의 비용에 앱 작업이 추가됐습니다(§2-3·§5). §4-C에 남아 있던 «차이는 rep 하나 분량»이라는 과장도 §4-0에 맞춰 고쳤습니다. 프론트에 전달한 문서: `docs/handoff/frontend-session-lifecycle.md`(PR #62).
