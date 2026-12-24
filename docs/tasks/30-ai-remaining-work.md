# AI 서버의 남은 작업

작성: 2026-08-07 · ✅ **재확인: 2026-08-08. §1의 내용이 코드와 일치**

> 2026-08-08에 저장소 문서를 모두 점검하면서 §1을 코드와 비교했습니다. **내용이 정확합니다.** `ai-server/` 전체에서 `FeedbackBatch`와 `feedback_batch`를 쓰는 코드는 0건이고, `spring_client.py`가 호출하는 RPC는 `report_pose_data_batch`와 `report_complete_analysis` 둘뿐입니다. Spring의 수신 코드(`ExerciseGrpcService.java:120`)와 proto(`exercise.proto:34`)는 있습니다. *"이미 만든 것을 쓰지 않고 있다"* 는 설명이 맞습니다.
>
> 🔴 **시작하기 전에 알아야 할 문제 2건을 새로 찾았습니다.**
>
> | | 내용 |
> |---|---|
> | [#132](https://github.com/Shadowfit/init/issues/132) | 생성된 파일이 `ai-server/` **최상위 폴더**와 `app/proto/` 두 곳에 있고, `import exercise_pb2`가 실제로 읽는 것은 **최상위 폴더의 파일**입니다(`find_spec`으로 확인). **`.proto` 옆(`app/proto/`)에만 다시 만들면 실행할 때는 이전 형식을 그대로 씁니다.** §1의 "pb2 재생성"에서 바로 겪게 되는 문제입니다 |
> | [#134](https://github.com/Shadowfit/init/issues/134) | 앱이 AI 서버를 직접 호출하면서 **내부 서비스 토큰이 앱 번들에 들어갑니다.** 프론트에 TTS 음성 안내를 붙이면 같은 방식을 씁니다 |
>
> 📌 이 문서에는 «남은 일»만 적습니다. 끝낸 일은 [`../architecture/ai-backend-monthly-log.md`](../architecture/ai-backend-monthly-log.md)(2026-06~08 절, 2026-08-08 추가)에 있습니다.

범위: `ai-server/`(FastAPI + gRPC + MediaPipe). **Spring 백엔드는 [`28-remaining-work-plan.md`](./28-remaining-work-plan.md)** 에서 다룹니다. 그 문서의 범위가 백엔드로 정해져 있어 AI 서버의 남은 일을 모은 곳이 없었습니다. 그래서 이 문서를 만들었습니다.

> ⚠️ **예상 시간**: AI-01~03의 예상 시간은 [`21-task-assignment.md`](./21-task-assignment.md) §3에 있습니다(아래 §0-1). 나머지는 근거가 없어 시간을 적지 않고 **"추정 없음"** 으로 두었습니다. 기존 시간도 **측정값이 아니라 예상**이며, AI 작업에 실제로 걸린 시간을 기록한 데이터는 없습니다.

> 📌 이 문서는 **현재 상태를 정리한 것이고 계획이 아닙니다.** §6의 우선순위는 추천이며 확정은 사용자가 합니다.

---

## 0. 요약

AI 서버에서 가장 크게 빠진 것은 **자세 오류를 분류해 백엔드로 보내는 기능**(§1)입니다. proto와 Spring 수신 코드는 이미 있지만 **AI 서버가 이 RPC를 한 번도 호출하지 않습니다.** 기준 좌표 추출, 부하 측정, 종목 추가, 서버 확장은 그다음입니다.

---

## 0-1. 이미 목록에 있던 AI 작업 3건 (AI-01~03)

[`21-task-assignment.md`](./21-task-assignment.md) §3에는 AI 작업이 **"거의 없음"** 으로 적혀 있고 3건이 **모두 🟦 보류**입니다. *"현재 시연용 동작에는 추가 작업 없음"* 이 이유였습니다.

| ID | 작업 | 예상 | 이 문서에서 |
|---|---|:--:|---|
| **AI-01** | `ExtractReferenceData` 실제 구현: YouTube 다운로드 + MediaPipe 추출 | 6h | **§1-1 추가**(아래) |
| **AI-02** | 런지·플랭크 분석기 추가 | 운동당 4h+ | §4 종목 추가 |
| **AI-03** | 운동 세트 자동 구분 분석 | 4h | §1의 세트 구분과 같은 작업 |

> ⚠️ **"보류"는 오래된 판단입니다.** *"시연용 동작에는 추가 작업 없음"* 을 전제로 했지만 이후 요구사항이 바뀌었습니다. 2학기 계획에서 **종목 추가를 Week 3~4로 정했고**(§4), TTS 피드백은 시연용 가짜 데이터로만 동작합니다(§1). AI-01~03은 **보류할 일이 아니라 순서를 정해야 할 일**입니다.

---

## 1. 🔴 자세 오류 분류 → `ReportFeedbackBatch` 전송: 전부 구현 전

**받는 쪽은 있지만 보내는 쪽이 없습니다.**

| 구분 | 상태 | 확인한 내용 |
|---|:--:|---|
| proto | ✅ 있음 | [`exercise.proto:34`](../../proto/exercise.proto): `rpc ReportFeedbackBatch (FeedbackBatchRequest) returns (FeedbackBatchResponse)` |
| Spring 수신과 저장 | ✅ 있음 | `session_feedback_logs` 테이블 + 시연용 초기 데이터 |
| **AI 분류 코드** | ❌ **없음** | `ai-server/app/` 어디에도 `feedback_type`이나 `KNEE_OUT` 문자열이 없습니다 |
| **AI 전송 코드** | ❌ **없음** | [`spring_client.py`](../../ai-server/app/grpc/spring_client.py)에는 `report_pose_data_batch`와 `report_complete_analysis` **둘만** 있습니다 |

`mysql/dev-seed.sql`(구 `data.sql`)의 세션 801 주석에도 *"AI 측 분류·송신 로직 완료 전 L1 백엔드 단독 시연용."* 이라고 적혀 있습니다. **작성 시점에도 이 상태 그대로입니다.**

### 함께 해야 할 것

- **BT-SET 전송 단위**: [`tts-design.md`](../decisions/tts-design.md) §2.A.BT에서 *"세트 경계 batch + 세션 종료 final"* 을 추천안으로 정했습니다. 세트 카운터와 재시도는 AI 서버에서 구현해야 합니다.
- **`target_reps_per_set`**: 같은 문서 `:206`에서 세션을 시작할 때 받도록 설계했지만 구현하지 않았습니다. **[#92](https://github.com/Shadowfit/init/issues/92)(휴식 중 프레임)를 해결하는 데도 먼저 필요합니다.** 세트가 어디서 끝나는지 알아야 휴식 구간을 알 수 있습니다.

> 1순위로 보는 이유: **이미 만든 것을 쓰지 못하고 있습니다.** proto, 테이블, 초기 데이터가 모두 있지만 AI 서버가 호출하지 않아 TTS 피드백 기능 전체가 시연용 가짜 데이터로만 동작합니다.

---

## 1-1. 🔴 `ExtractReferenceData`는 **구현하지 않았는데 성공을 반환합니다** (AI-01)

§1과 비슷한 문제라 함께 적습니다. 기능이 없는데도 **있는 것처럼 응답한다**는 점에서 더 위험합니다.

[`exercise_servicer.py:199-215`](../../ai-server/app/grpc/exercise_servicer.py):

```python
def ExtractReferenceData(self, request, context):
    """실제 YouTube 다운로드/MediaPipe 추출은 별도 작업으로 분리.
    현재는 빈 응답을 돌려주어 인터페이스 호환만 유지한다."""
    logger.info("... ExtractReferenceData 수신 (exercise=%s, url=%s) — 미구현", ...)
    return exercise_pb2.ExtractResponse(
        success=True,            # ← 성공이라고 답한다
        extracted_poses=[],      # ← 그런데 좌표는 0개다
    )
```

**`success=True`를 반환합니다.** Spring이 새 운동의 기준 좌표를 요청하면 **오류 없이 빈 결과**를 받습니다. 호출한 코드가 `success`만 확인하면 정상으로 처리하고, **나중에 "기준 좌표가 없어 비교할 수 없는" 문제로 나타납니다.**

> 🔶 **확인하지 않은 것**: `extracted_poses`가 비었을 때 Spring이 어떻게 처리하는지(0건을 저장하고 넘어가는지, 따로 막는 코드가 있는지) **확인하지 않았습니다.** 실제로 문제가 되는지는 확인한 뒤에 말할 수 있습니다.

§4(종목 추가)보다 먼저 해야 합니다. 런지와 플랭크 분석기를 만들어도 **기준 좌표는 이 기능으로 넣어야 합니다.** [`24-semester2-plan.md`](./24-semester2-plan.md)의 Week 3~4 종목 등록도 *"기준 좌표 등록 endpoint 호출"* 을 전제로 합니다.

---

## 2. 부하 측정: 계획만 있고 한 번도 하지 않았습니다

[`ai-load-budget.md`](../decisions/ai-load-budget.md)의 상태는 **`OPEN — 측정 미실시`** 이고, §7 결과표는 모두 `TBD / 미실시`입니다.

| 측정 | 상태 |
|---|:--:|
| 사용자 1명 5분(기준값) | 미실시 |
| 동시 사용자 2명 | 미실시 |
| 동시 사용자 5명 | 미실시 |

§5에 측정 계획이 있으므로 **실행만 하면 됩니다.**

### 중요한 이유

그 문서에는 *"MediaPipe 추론이 AI CPU의 95%+를 점유하고, `session_state`가 in-memory라 수평 확장이 막혀 있어, **단일 인스턴스 CPU가 곧 동시 사용자 한계**"* 라고 적혀 있지만 **측정으로 확인하지 않았습니다.** [#92](https://github.com/Shadowfit/init/issues/92)의 "절감 폭 수십 %"도 같은 이유로 계산한 값일 뿐입니다.

> 🔶 **확인하지 않은 값**: 95%와 절감 폭은 원래 문서에 적힌 값이며, 이 문서를 쓰면서 다시 측정하지 않았습니다.

---

## 3. `session_state`를 메모리에 두어 서버를 늘릴 수 없습니다

[`session_state.py:100`](../../ai-server/app/grpc/session_state.py)이 `self._sessions: dict[int, SessionState]`로 **프로세스 메모리에 상태를 보관합니다.** 그래서 다음 문제가 있습니다.

- AI 서버를 2대로 늘리면, **프레임이 다른 서버로 갔을 때 세션 상태가 없습니다.**
- 서버가 죽으면 진행 중이던 세션 상태가 사라집니다.

해결 방법은 `ai-load-budget.md` §6.2(우선순위 2)에 있습니다.

> ⚠️ **지금 고쳐야 하는지는 따로 판단해야 합니다.** [[현 서버 AI 구조 유지]] 결정에 따라 온디바이스나 갠플로 옮기지 않기로 했고, 지금은 **면접에서 설계를 설명하는 소재**로 쓰는 것이 맞습니다. §2를 측정해 "서버 1대로 어디까지 되는지" 확인한 뒤 판단합니다.

---

## 4. 종목 추가: 분석기가 스쿼트뿐입니다

`ai-server/app/core/`에는 `squat_analyzer.py` **하나만** 있습니다. 그래서 `exercises` 초기 데이터의 런지와 플랭크는 `analysis_supported = FALSE`이고, 세션을 만들면 `W007`로 거부합니다.

[`24-semester2-plan.md`](./24-semester2-plan.md)에도 적혀 있습니다.

| 주차 | 백엔드가 진행하지 못하는 부분 |
|---|---|
| Week 3~4 | **AI-02 런지·플랭크 분석기.** 종목을 등록해도 실제로 분석할 수 없습니다. Week 5까지 늦어지면 발표에서 "운동 종류 확장"을 보여 주기 어렵습니다 |

플랭크는 **횟수가 아니라 hold_seconds**(버틴 시간)를 재므로 세는 방식이 다릅니다. 분석기를 새로 만드는 것에 가깝습니다.

### proto도 함께 바꿔야 합니다

Week 2의 BE-09(세트 도입)에서 `PoseDataRequest.set_index` 등을 추가합니다. **proto는 양쪽 파일을 함께 바꿔야 합니다.** 계획 문서에도 *"proto 변경은 항상 양쪽 동시 PR."* 이라고 적혀 있습니다. 두 파일이 다르면 CI의 `proto-sync-check.yml`에서 알 수 있습니다.

---

## 5. 그 밖의 작업

| 항목 | 상태 | 비고 |
|---|:--:|---|
| **[#92](https://github.com/Shadowfit/init/issues/92)** 휴식 중에도 프레임을 처리하는 문제 | ❌ | **프론트에서 할 작업**입니다. 프레임을 보내지 않으면 되므로 AI 서버는 바꾸지 않아도 됩니다. 다만 낭비되는 것이 AI 서버의 CPU라 여기에 적습니다. §1의 세트 구분이 먼저 필요합니다 |
| **선택할 수 있는 스타일 기준** | ❌ 구현 전 | [`reference-style-and-caching.md`](../decisions/reference-style-and-caching.md). 상태는 *"분석/추천(일부 결정, 일부 열림)"* 입니다. 추출은 백그라운드 작업, 저장은 리샘플 + 앞뒤 자르기로 방향을 정했습니다 |
| **ai-server 테스트 보강** | 🔶 | 현재 파일 10개. [`28-remaining-work-plan.md`](./28-remaining-work-plan.md) §2의 "코드 검증 잔여"에 `ai-server 테스트`가 있습니다 |

### 이미 만든 것 (다시 하지 않아도 되는 것)

남은 일만 적으면 아무것도 없는 것처럼 보일 수 있어 함께 적습니다. `InternalAuthMiddleware` 인증, correlation-id 전달, 세션 재부착(`test_session_reattach`), 횟수 세기와 깊이 판정 스트리밍 테스트, pose 필터, DTW와 각도 계산, YouTube 기준 좌표 추출을 만들었습니다. CI도 있습니다([`ai-server-test.yml`](../../.github/workflows/ai-server-test.yml), 이슈 #96).

---

## 6. 추천 순서 (결정 아님)

> ⚠️ **추천이며 결정이 아닙니다.** 사용자가 확정하면 §7에 기록합니다([[결정은 사용자가, Claude 는 추천만]]).

1. **§1 자세 오류 분류와 전송**(AI-03 포함): 이미 만든 proto, 테이블, 초기 데이터를 쓰지 못하고 있습니다. 가장 크게 빠진 부분이고, 끝내면 효과가 바로 보입니다.
2. **§1-1 `ExtractReferenceData`**(AI-01, 6h): 구현하지 않은 것보다 **`success=True`로 성공했다고 잘못 응답하는 것**이 더 나쁩니다. §4보다 먼저 필요하기도 합니다.
3. **§2 부하 측정**: 계획이 있어 실행만 하면 됩니다. 이 결과로 §3과 §4를 판단합니다. **측정하기 전에 §3을 고치면 순서가 바뀝니다.**
4. **§4 종목 추가**(AI-02, 운동당 4h+): 2학기 Week 3~4 일정이고, AI 작업 중 유일하게 백엔드 진행을 막습니다.
5. **§3 서버 확장**: 측정 결과 필요하다고 나온 뒤에 합니다(지금 방침으로는 설명 소재로만 쓸 수도 있습니다).

### 지원하는 직무와의 관계

[[백엔드 포지션 지원]] 기준으로 보면 **AI 작업은 채용에 큰 도움이 되지 않습니다.** 다만 §1은 gRPC 양방향 통신, 모아 보내기, 재시도를 설계하므로 **백엔드 경험으로 설명할 수 있습니다.** §4(분석기 작성)는 운동 판정 코드라 백엔드 서류에서는 거의 쓸 수 없습니다.

→ 백엔드의 남은 일([`28-remaining-work-plan.md`](./28-remaining-work-plan.md))과 함께 진행해야 한다면 **§1만 먼저 하고 나머지는 뒤로 미루는 것**이 맞습니다.

---

## 7. 결정 기록

- 2026-08-07: 문서 작성. AI 서버의 남은 일을 처음으로 한곳에 모았습니다. **§6은 추천이며 결정 전입니다.**
