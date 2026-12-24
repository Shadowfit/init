# 세션 종료 신호를 누가 보낼지 (ET-A vs ET-B)

상태: **✅ 결정 완료. ET-H 채택 (2026-05-26).** 앱은 Spring에만 종료를 알리고 Spring이 AI에 전달합니다
작성: 2026-05-26
배경 문서: [`./tts-design.md`](./tts-design.md) §2.A.ET (2026-05-25 결정 박스), [`../REQUIREMENTS.md`](../REQUIREMENTS.md)
관련 문서: [`./tts-design.md`](./tts-design.md) 2026-05-26 gRPC 통일 결정 박스

> **✅ 결정 (2026-05-26)**: 옵션 B(ET-H, Spring이 종료 신호를 받아 전달)를 채택했습니다. 이유는 §5와 같습니다. ET-A의 장점은 ET-B에서도 보완할 수 있고, 코드·문서·운영 모두 ET-B/ET-H가 단순합니다.
>
> **반영한 코드 (2026-05-26)**:
> - `ExercisesController.stopSession` (`PUT /exercises/sessions/{id}/stop`) **삭제**
> - `SessionService.endSession`: endTime 기록 + `TransactionSynchronization.afterCommit` 안에서 `analysisService.stopAnalysis(sessionId)` 호출
> - `ExerciseAnalysisService.stopAnalysis` javadoc: "사용자 강제 중단" → "afterCommit 콜백"으로 정정
> - `SessionController` javadoc: "ET-A" → "ET-H"로 정정
> - `tts-design.md §2.A.ET` 결정 박스 갱신
> - `handoff/ai-tts-feedback-batch.md §2.F` 정정

---

## 1. 다시 검토한 이유

`tts-design.md` §2.A.ET에는 2026-05-25에 **ET-A 확정**으로 적었지만 그 뒤 전제가 두 가지 바뀌었습니다.

1. **2026-05-26 gRPC 통일 결정**: feedback batch 전송을 REST에서 gRPC `ReportFeedbackBatch`로 바꿨습니다. ET-A를 추천한 이유 ③("AI 가 batch 송신 주체이므로 trigger 도 AI 가 직접 받는 게 책임 일관")의 근거가 약해졌습니다. 모두 gRPC로 보내므로 누가 신호를 받아도 통신 비용은 같습니다.

2. **코드에는 ET-B와 ET-A가 절반씩 섞여 있었습니다.** 앱은 아직 구현하지 않았고 백엔드에만 두 endpoint가 모두 있었습니다. 어느 쪽으로 정리해도 *앱을 고칠 필요가 없어* 이전 결정에서 크게 본 비용이 없어졌습니다.

그래서 두 방법을 *처음부터 다시* 비교했습니다.

---

## 2. 당시 코드 (2026-05-26 기준)

### 백엔드: 두 endpoint가 함께 있음

| endpoint | 위치 | 동작 | ET 분류 |
|---|---|---|---|
| `PATCH /sessions/{id}/end` | `SessionController.java:25–32` → `SessionService.endSession()` (`SessionService.java:122–137`) | Session.endTime 기록만. AI 호출 **없음** | ET-A의 *Spring 절반* |
| `PUT /exercises/sessions/{id}/stop` | `ExercisesController.java:89–94` → `ExerciseAnalysisService.stopAnalysis()` (`ExerciseAnalysisService.java:172–191`) | gRPC `StopAnalysis` → AI. AI가 누적 결과로 `CompleteAnalysis` 콜백 (endTime 포함) | ET-B 흐름 (클라→Spring→AI) |
| `PUT /exercises/sessions/{id}/complete` | `ExercisesController.java:107–126` | `@Deprecated`. 이전 흐름 (프론트에서 센 결과를 직접 반영) | — |

### AI 측

- `exercise_servicer.py:98–122`의 `StopAnalysis` 핸들러는 Spring에서 gRPC를 받으면 누적 rep으로 `CompleteAnalysis` 콜백을 보냅니다. **AI는 Spring에서만 종료 신호를 받게 구현돼 있습니다.** 앱이 직접 부를 endpoint는 **없습니다**.

### 프론트엔드

- `frontend/services/` 안에 세션 종료를 부르는 코드가 **없습니다**. *두 endpoint 모두 아직 호출하지 않습니다*.

### 맞지 않는 점

- `SessionController` javadoc에는 ET-A라고 적혀 있지만 AI를 호출하지 않아 주석과 동작이 다릅니다
- 앱이 두 endpoint 중 어느 것을 불러야 하는지 적힌 곳이 없습니다
- 문서에서는 ET-A로 결정했는데 코드는 ET-B가 90%, ET-A가 50% 구현돼 있습니다

---

## 3. 선택지

### ET-A. 앱이 Spring과 AI를 모두 직접 호출

```
사용자 "운동 종료" 버튼
      │
      ├─ PATCH /sessions/{id}/end     → Spring (endTime 기록)
      └─ gRPC ? or HTTP ?             → AI   (BT-SET final batch trigger)
                                            └─ gRPC ReportFeedbackBatch → Spring
```

**필요 변경**:
- AI: 앱이 직접 부를 endpoint 추가 (HTTP `POST /sessions/{id}/end`. 프론트에서는 gRPC를 쓰기 어려움). **새 endpoint 1개**
- Spring: `ExercisesController.stopSession` + `ExerciseAnalysisService.stopAnalysis` + AI `StopAnalysis` gRPC 핸들러를 **모두 삭제하거나 내부용으로만 남김**
- 앱: 2 endpoint 호출 (병렬), 한쪽만 실패할 때의 처리

### ET-B. 앱 → Spring → AI

```
사용자 "운동 종료" 버튼
      │
      └─ PATCH /sessions/{id}/end     → Spring
                                          ├─ Session.endTime 기록
                                          └─ gRPC StopAnalysis → AI
                                                                └─ gRPC ReportFeedbackBatch → Spring
                                                                └─ gRPC CompleteAnalysis → Spring (덮어쓰기)
```

**필요 변경**:
- Spring: `SessionController.endSession` 안에서 `analysisService.stopAnalysis(sessionId)` 호출 1줄 추가 (두 역할을 합침). `ExercisesController.stopSession` endpoint **삭제** (중복 제거)
- AI: **변경 없음** (`StopAnalysis` 핸들러가 이미 있음)
- 앱: 1 endpoint 호출만

### ET-H. 앱은 Spring만 호출하고 Spring이 전달

ET-B와 사실상 같습니다. 다른 점은 *endpoint를 1개만* 두기로 정한 것입니다.
- `PATCH /sessions/{id}/end`만 남기고 `PUT /exercises/sessions/{id}/stop`은 없앱니다
- Spring이 endTime 기록 + AI gRPC 호출 + 결과 콜백 대기 (또는 fire-and-forget)를 맡습니다

---

## 4. 비교

우선순위는 `tts-design.md §1.4`(돈 > 운동 중 끊기지 않음 > 인지)를 따르지만 **세션이 끝나는 시점이라 #2는 관계없습니다**. 여기서는 *한쪽이 실패해도 괜찮은지*, *코드 변경량*, *역할이 분명한지*를 봅니다.

| 항목 | ET-A | ET-B / ET-H |
|---|---|---|
| 앱의 호출 수 | 2개 (병렬) | 1개 |
| 한쪽만 실패할 때 | ✅ 한쪽이 다운돼도 다른 쪽은 진행 | ❌ Spring이 다운되면 AI도 신호를 받지 못함 |
| Spring 코드 변경 | 삭제 큼 (`ExercisesController.stopSession` + `ExerciseAnalysisService.stopAnalysis`) | 1줄 추가 (`SessionService.endSession` 안에 stopAnalysis 호출) + 중복 endpoint 1개 삭제 |
| AI 코드 변경 | endpoint 신설 1개 ([[feedback-minimize-python-changes]] 위반) | 없음 |
| 앱 구현 부담 | 2개 endpoint 처리, 병렬 호출 + 부분 실패 처리 | 1 endpoint 처리 |
| 역할 | 나뉨 (Spring은 endTime, AI는 batch) | Spring 한 곳에서 처리 |
| gRPC 통일과 맞는지 | 맞지 않음 (AI에 HTTP endpoint가 추가돼 통신 방식이 둘이 됨) | 맞음 (모든 internal 호출이 gRPC) |
| 코드와 문서를 맞추는 작업 | 코드를 많이 바꿔야 함 | 코드는 거의 그대로, 문서만 변경 |
| 강제 종료 (앱 종료·네트워크 끊김) 대비 | AI 측 timeout 필요 | Spring 측 scheduler 이미 있음 (`SessionTimeoutScheduler`) |

### 한쪽이 실패할 때

| 시나리오 | ET-A | ET-B |
|---|---|---|
| Spring 1초 다운 | AI는 종료 신호를 받아 batch를 보냄. endTime만 빠짐 (재시도로 복구) | AI가 종료 신호를 받지 못해 batch를 보내지 않음. `SessionTimeoutScheduler`가 결국 FAILED로 처리. **batch 데이터 영구 손실** |
| AI 1초 다운 | Spring은 endTime을 기록함. AI는 batch를 보내지 못함 (다음 호출 때 재시도 가능?) | Spring이 gRPC StopAnalysis 실패 응답을 받음 → 재시도 큐나 timeout 스케줄러로 처리 |
| 둘 다 다운 | 앱의 두 호출이 모두 실패 → 화면에 경고. 다음 접속 때 앱에서 재시도 가능 | 앱의 호출이 실패 → 화면에 경고. 다음 접속 때 재시도 |

ET-A의 **실질적인 장점은 *Spring이 다운돼도 AI batch를 잃지 않는 것* 하나입니다.** 다만 ET-B에서도 [`SessionTimeoutScheduler`](../../backend/src/main/java/com/shadowfit/service/exercise/SessionTimeoutScheduler.java)와 AI의 재시도 큐로 보완할 수 있습니다.

---

## 5. 추천: **ET-B (또는 ET-H)**

### 이유

1. **gRPC 통일과 맞습니다.** 2026-05-26 결정으로 internal 통신은 모두 gRPC입니다. ET-A는 앱→AI만 HTTP라 *통신 방식이 다시 둘로 나뉩니다*
2. **[[feedback-minimize-python-changes]]**: ET-A는 AI endpoint를 추가해야 하고 ET-B는 AI를 바꾸지 않습니다
3. **코드와 문서를 가장 적게 고칩니다.** 코드가 이미 90% ET-B 형태입니다. ET-A로 바꾸면 삭제하고 다시 만들 것이 많습니다
4. **endpoint가 하나입니다.** `SessionController` javadoc의 ET-A 표기를 *코드와 맞추고* 중복된 `ExercisesController.stopSession`을 없애면 명세가 단순해집니다
5. **실패에 대비한 처리가 이미 있습니다.** `SessionTimeoutScheduler`가 IN_PROGRESS 세션을 FAILED로 정리하므로 강제 종료나 부분 실패를 일부 보완합니다
6. **앱이 단순해집니다.** 한쪽만 실패한 경우를 처리할 필요 없이 1 endpoint의 응답만 보면 됩니다

### 단점

- **Spring이 다운되면 AI batch를 잃을 수 있습니다.** 다만 AI의 재시도 큐(BT-SET retry 0/5/15/35s로 이미 설계함, handoff 참조)와 Spring scheduler를 함께 쓰면 가능성이 거의 없습니다. 운영할 때 디스크에 저장(옵션 C)하면 손실이 0입니다
- **Spring이 하는 일이 늘어납니다.** `SessionService.endSession` 안에서 gRPC를 호출하는데 트랜잭션 안의 외부 호출은 *bad pattern*입니다. 그래서 **transaction commit 이후 fire-and-forget**으로 나눠야 합니다 (구현할 때 주의)
- **ET-A도 문서에 적었던 결정**이라 바뀐 것을 표시해야 합니다. *전제가 바뀐 것*(gRPC 통일)이 이유입니다

### ET-H 구현안

```
endpoint: PATCH /sessions/{id}/end        (유일)
└─ SessionController.endSession()
   └─ SessionService.endSession()
      ├─ Session.endTime 기록 (현재 그대로)
      └─ TransactionSynchronization afterCommit:
         └─ exerciseAnalysisService.stopAnalysis(sessionId)
            └─ gRPC StopAnalysis → AI (이미 구현됨)
               └─ AI: state.on_session_end() (BT-SET final batch)
               └─ AI: CompleteAnalysis 콜백 (이미 구현됨)
```

**삭제**: `ExercisesController.stopSession` + 관련 @PutMapping 라우트 (`SessionController`로 합침)

**변경 줄 수 (Spring)**: +5 (TransactionSynchronization 호출) / -15 (`stopSession` controller 삭제). 전체 코드는 줄어듭니다

---

## 6. 결정 옵션 (사용자 선택)

| 옵션 | 의미 |
|---|---|
| **A. ET-A 채택 (기존 문서 결정 유지)** | 코드를 많이 바꿈. AI endpoint 추가. [[feedback-minimize-python-changes]] 위반. 문서는 다시 확인만 하면 됨 |
| **B. ET-B / ET-H 채택 (다시 검토한 결과 추천)** | 코드는 거의 그대로. AI 변경 0. 문서 §2.A.ET 결정 박스 정정. `ExercisesController.stopSession` 삭제 |
| C. 현 상태 (양쪽 공존) 유지 | 추천하지 않음. 명세가 분명하지 않아 앱을 구현할 때 헷갈림 |

이 문서는 [[feedback-decision-doc]]에 따른 분석 문서이고 결정은 사용자가 합니다([[feedback-user-decides-not-claude]]).

---

## 7. 결정 후 작업 (참고)

**옵션 B를 고르면**:
- `ExercisesController.stopSession` + 관련 javadoc 삭제
- `SessionService.endSession`에서 `TransactionSynchronizationManager.registerSynchronization` afterCommit으로 `analysisService.stopAnalysis(sessionId)` 호출
- `ExerciseAnalysisService.stopAnalysis`의 javadoc "사용자 강제 중단" → "Spring afterCommit 으로 AI 통보"로 정정
- `SessionController.endSession` javadoc의 "ET-A" 표기 → "ET-H (Spring 분배)"로 정정
- `tts-design.md §2.A.ET` 결정 박스 무효화 + 이 문서 참조
- `handoff/ai-tts-feedback-batch.md §2.F`의 ET-A 언급 정정
- AI의 `StopAnalysis` 핸들러는 그대로 (handoff 가이드도 그대로 유효)

**옵션 A를 고르면**:
- AI: HTTP `POST /sessions/{id}/end` endpoint 추가 (handoff md 갱신 필요)
- Spring: `ExercisesController.stopSession` + `ExerciseAnalysisService.stopAnalysis` + `ExerciseGrpcService`의 stub-side StopAnalysis 클라이언트 코드 삭제 (Spring→AI gRPC의 StopAnalysis 부분 정리)
- AI의 `StopAnalysis` gRPC 핸들러: Spring에서 부르지 않으므로 삭제 (또는 internal admin용으로 유지)
- 앱: 2 endpoint 병렬 호출 + 한쪽만 실패할 때의 처리 명세
