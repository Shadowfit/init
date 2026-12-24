# TTS 피드백 구현 전 협의 체크리스트

TTS 피드백을 구현하기 전에 프론트, AI 서버, Spring 담당자가 정해야 할 28건을 정리한 문서입니다. 이 중 11건은 2026-05-26에 해결했습니다.

> ## 🔄 2026-08-08 확인: 협의는 그대로이고 Spring만 구현됐습니다
>
> 이 문서는 *"구현을 시작하기 전에 세 담당자가 합의할 28건"* 을 정리한 것이고, 2026-05-26에 11건을 해결했습니다. **그 뒤로 해결했다고 추가한 기록은 없습니다.**
>
> 반면 구현은 일부 진행됐습니다(2026-08-08 코드 확인).
>
> | 구분 | 상태 |
> |---|---|
> | proto(`ReportFeedbackBatch`) | ✅ 양쪽 모두 있음 |
> | Spring 수신과 저장(`FeedbackLogService`, 테이블, 초기 데이터) | ✅ |
> | **AI 분류와 전송** | ❌ **0건**. `ai-server/`에서 `FeedbackBatch`를 쓰는 코드가 없음 |
> | 프론트 TTS 음성 안내 | ❌ 확인하지 못함 |
>
> 🔴 **이 문서의 전제가 더는 맞지 않습니다.** *"협의하기 전에는 구현하지 않는다"* 고 했지만 **Spring은 협의 없이 만들 수 있는 것을 모두 만들었습니다.** 남은 항목 중 일부는 *"합의할 것"* 이 아니라 **"이미 한쪽에서 정한 것"** 일 수 있습니다. 다시 논의할 때는 **협의할 항목과 이미 구현한 항목을 먼저 나눠야 합니다.** 그러지 않으면 구현된 내용을 협의에서 뒤집게 될 수 있습니다.
>
> 📌 지금 이 기능이 멈춰 있는 이유는 협의가 아니라 **AI 서버 작업을 시작하지 않은 것**입니다 → [`ai-tts-feedback-batch.md`](./ai-tts-feedback-batch.md), [`../tasks/30-ai-remaining-work.md`](../tasks/30-ai-remaining-work.md) §1(1순위)
>
> ⚠️ **확인하지 않은 것**: 28건을 하나씩 코드와 비교하지는 않았습니다. 위 표는 **보내는 코드와 받는 코드가 있는지**만 확인한 결과입니다. 안내 시점, 문구, 중복 방지 같은 개별 항목은 따로 확인해야 합니다.

마지막 업데이트: 2026-05-26(gRPC 통일과 ET-H 결정 기록) · 상태 확인: **2026-08-08**

배경: [`../decisions/tts-design.md`](../decisions/tts-design.md) §12. 8-A를 선택한 뒤 구현을 시작하기 전에 세 담당자가 합의할 28건

관련 문서: [`./ai-tts-feedback-batch.md`](./ai-tts-feedback-batch.md)(AI 서버 작업 요청서), [`../decisions/session-end-trigger.md`](../decisions/session-end-trigger.md)(ET 분기 재검토)

> **✅ 2026-05-26 갱신**: gRPC 통일과 ET-H 결정으로 11건의 상태가 바뀌었습니다.
>
> - **gRPC 통일로 해결**: #3(proto가 형식을 정하므로 payload 합의가 필요 없음), #5(REST `/internal/*`가 없어짐), #4(proto `feedback_type`이 양쪽에 있음), #20(proto `FeedbackBatchResponse`가 있음), #22(httpx timeout 대신 gRPC deadline 사용), #23(gRPC `Authorization: Bearer` 하나로 통일. 토큰 교체 정책만 남음)
> - **ET-H 선택으로 해결**: #6(AI 서버에 새 endpoint가 필요 없음), #7(앱은 endpoint 하나만 호출)
> - **이미 구현해 해결**: #10(중복 처리 구현 완료), #11(전체 batch에 응답이 하나라 일부만 실패하는 경우가 없음)
>
> 남은 협의 항목은 #1, #2, #8, #9, #12, #13, #15, #17~19, #21, #24~28(16건)입니다. 당시 논의 내용을 알 수 있도록 표는 그대로 두고, 해결한 항목은 *상태* 칸에 `✅ 2026-05-26 해결`이라고 적었습니다. 앞으로는 남은 항목만 논의하면 됩니다.

---

## 개요

데이터 흐름과 담당 범위는 `tts-design.md` §10과 §11에서 정했습니다. 그래도 *서로 주고받는 형식*(API schema, 동작 정책)은 미리 합의해야 합니다. 빠뜨리면 연결할 때 다시 작업해야 합니다.

이 체크리스트는 **작업하면서 갱신하는 문서**입니다. 합의가 끝나면 *상태* 칸에 ✅나 결정 내용을 적습니다.

담당자 약어:
- **F**: 프론트(React Native)
- **A**: AI 서버(FastAPI)
- **S**: Spring
- **3자**: F, A, S 모두

---

## 📊 결정 상태 (2026-05-25)

### ✅ 사용자가 확정한 것 (7건)

| 위치 | 결정 |
|---|---|
| 분기 3(한 회에 자세 오류가 여러 개일 때) | priority 값이 가장 작은 것 1개 + RC-2(5의 배수마다 횟수 안내) |
| 분기 6(GOOD_FORM) | 안내하지 않고 보내지도 않음 |
| 분기 9(영상 audio ducking) | `expo-av setAudioModeAsync`(9-1) |
| **분기 2.A.ET(세션 종료 신호)** | **ET-H(2026-05-26 재검토): Spring이 종료 신호를 전달합니다. 앱은 `PATCH /sessions/{id}/end`를 한 번만 호출하고, Spring이 afterCommit에서 AI 서버에 gRPC `StopAnalysis`를 보냅니다. ~~ET-A~~는 폐기했습니다. 신호가 빠졌을 때는 이미 있는 `SessionTimeoutScheduler`가 처리합니다** |
| #25(priority 응답 정보) | 계속 포함(현재 코드) |
| #16(시간대 형식) | 서버 Asia/Seoul 고정, API JSON 시간대 표시 없음, DB LocalDateTime, 화면 KST |
| #14(ttsSpeed 검증) | 화면 슬라이더 + Spring `@DecimalMin/@DecimalMax` 표준 검증 |

### 🔵 보류 (프론트 화면 디자인을 정한 뒤 다시 검토, 1건)

| # | 추천(보류) |
|:-:|---|
| #15 TTS 설정이 적용되는 시점 | 앱에 저장된 값을 쓰고 다음 회부터 적용(운동 중에 설정을 바꾸는 화면이 없다고 가정). 프론트 화면이 정해진 뒤 결정 |

### 📝 추천안만 있는 분기 (확정 전, 9건)

작업은 시작할 수 있지만 *공식으로 확정하지는 않았습니다*.

| 분기 | 추천 | 갱신 |
|---|---|:-:|
| 분기 1 | 1-B(AI 서버가 8종 분류) | - |
| 분기 2 | 2-A(AI 서버가 batch 전송) | - |
| ~~분기 2.A.ET~~ | ~~ET-A~~ → ET-H(2026-05-26 재검토, 위 확정 표 참고) | - |
| **분기 2.A.BT** | **BT-SET(세트가 끝날 때 + 세션 종료 시 마지막 전송)** | 갱신 13·14 |
| 분기 4 | 4-A(운동을 시작할 때 1회 캐시) | - |
| 분기 7 | 7-1(HTTP response에 필드 추가) | - |
| 분기 8 | 8-A(`expo-speech` OS TTS), 이후 8-D로 개선 | 갱신 3 |
| §갱신 12 | snake_case payload + Spring `@JsonNaming` | 갱신 12 |

### ⚠️ 확정하지 못한 것

| 분기 | 이유 |
|---|---|
| **분기 5(TTS를 껐을 때의 대체 안내)** | 사용자의 답변이 질문과 맞지 않았습니다. *언어는 한국어*로 확정했지만 *껐을 때 자막과 진동을 쓸지*는 정하지 못했습니다 |

### ☐ 미결정: 체크리스트 28건 중

```
🔴 최우선 5건:    #1, #2, #3, #4, #5         (3자 미팅 1회로 일괄 가능)
🟡 중요 10건:     #6~#15 (#10, #14·15 제외)
🟢 차순위 13건:   #16~#28 (#25 제외)
                  ─────
                  미결정 22건
```

### 🔵 MVP에서 보류를 권하는 것 (7건)

```
#8  분류 임계값 위치 (AI 단독, 작업 시 결정)
#9  priority 상수 위치 (분기 3-A-1 채택으로 사실상 끝)
#11 batch 부분 실패 (운영 진입 후)
#18 events 페이징 (MVP 미도입)
#21 batch 크기 한도 (운영 후)
#22 batch 타임아웃 (10초 가정 충분)
#23 내부 토큰 관리·회전 (환경변수 고정 충분)
```

### 실제로 협의가 필요한 것 (4건)

| # | 항목 | 상대 | 시점 |
|:-:|---|---|---|
| #7 | 앱이 양쪽을 호출하는 순서 | 프론트 | BE-14 시작 전 |
| #13 | 페르소나를 바꾼 뒤 캐시 비우기 | 프론트 | BE-13 작업 중 |
| #17 | summary 집계 단위 | 프론트 | BE-15 작업 중 |
| #26 | 종료 신호가 빠졌을 때의 처리 | 프론트 | 베타 시작 전 |

### 코드로 *이미 정해진 것* (2건)

| # | 코드 상태 |
|:-:|---|
| #12 templates 응답 구조 | 이미 Array(`List<FeedbackTemplateDto>`)입니다. 바꾸지 않으면 이대로 결정됩니다 |
| #19 트레이너 권한 | `UserRole`에 `TRAINER`가 없어 1학기에는 보류합니다 |

### 작업을 시작할 수 있는지

| 작업 | 먼저 정해야 할 것 | 시작할 수 있나? |
|---|---|---|
| BE-13(페르소나 + BT-SET) | #1·#2·#3(추천안 있음) | ⭕ 추천안대로 가능 |
| BE-14(Session 종료) | #5·#7(추천안 + 1:1 협의) | ⭕ 추천안대로 가능 |
| BE-15(피드백 조회) | #17(결정 필요) | △ #17을 정한 뒤 |
| AI 작업 요청 | #3·#4·#6·#10(추천안 있음) | ⭕ 추천안대로 가능 |

---

## 🔴 최우선: 연결하기 전에 반드시 합의

| # | 항목 | 관련 Spring API / 인터페이스 | 선택지(추천) | 담당자 | 상태 |
|:-:|---|---|---|:-:|:-:|
| 1 | 8종 enum 표기 | gRPC `ReportFeedbackBatch`, `GET /sessions/{id}/feedbacks`, `GET /sessions/{id}/feedback-summary`, `GET /exercises/{id}/feedback-templates`, proto `FeedbackEvent.feedback_type` | **추천**: `KNEE_OUT` UPPER_SNAKE / 기준은 `REQUIREMENTS.md` §6(코드 `FeedbackType.java`와 이미 일치. 문서에 적기만 하면 됨) | 3자 | ☐ |
| 2 | 페르소나 enum 표기 | `GET /users/me`, `PATCH /users/me/persona`, `GET /exercises/{id}/feedback-templates` | **추천**: `BEGINNER/ADVANCED/DIET/REHAB` / 기준은 `12-persona-difficulty.md`(`Member.selectedPersona`와 일치) | 3자 | ☐ |
| 3 | batch payload schema | ~~`POST /internal/feedback/batch`~~ → gRPC `ReportFeedbackBatch` | proto `FeedbackBatchRequest{session_id, set_no, is_final, events:[FeedbackEvent]}`가 형식을 정함. proto 기본값이 snake_case라 DTO `@JsonNaming`이 필요 없음 | A ↔ S | ✅ 2026-05-26 해결 |
| 4 | proto `feedback_type` 필드 | `ai-server/app/proto/exercise.proto` + `backend/src/main/proto/exercise.proto`, `POST /pose` 응답 모델 | proto `FeedbackEvent.feedback_type = 1`(string)이 양쪽에 똑같이 있음. AI 서버의 허용 값 검사는 `classify_rep` 함수에서 처리 | A ↔ S | ✅ 2026-05-26 해결 |
| 5 | 인증과 토큰별 endpoint 분리 | ~~`/api/*`(JWT)와 `/internal/*`(`X-Internal-Token`)~~ | gRPC 통일로 REST `/internal/*`가 없어짐. 앱과 Spring은 모두 JWT, AI 서버와 Spring은 모두 gRPC `Authorization: Bearer`(`InternalAuthInterceptor`) | 3자 | ✅ 2026-05-26 해결 |

---

## 🟡 중요: 구현하면서 결정

| # | 항목 | 관련 Spring API / 인터페이스 | 선택지(추천) | 담당자 | 상태 |
|:-:|---|---|---|:-:|:-:|
| 6 | 세션 종료 신호 형식(~~ET-A~~ → ET-H) | Spring이 신호를 전달. 앱은 `PATCH /sessions/{id}/end`만 호출하고 Spring이 afterCommit에서 AI 서버에 gRPC `StopAnalysis` 전송 | ET-H 선택(분기 2.A.ET 재검토, 2026-05-26). 기존 `StopAnalysis` 처리 코드를 그대로 써서 AI 서버에 새 endpoint가 필요 없음 | A ↔ F | ✅ 2026-05-26 해결 |
| 7 | 앱이 양쪽을 호출하는 순서 | ~~Spring + AI 양쪽~~ → Spring endpoint 하나만 | ET-H 선택으로 앱은 `PATCH /sessions/{id}/end`만 호출. 일부만 실패하는 경우를 처리할 필요 없음 | F ↔ S | ✅ 2026-05-26 해결 |
| 8 | 분류 기준값을 둘 위치 | (Spring API 없음. AI 서버 내부) | **추천**: `squat_analyzer` 상수 + 영상 5~10건으로 조정 | A 단독(공유) | ☐ |
| 9 | priority 상수를 둘 위치 | (Spring API 없음 또는 `GET /exercises/{id}/feedback-templates` 응답에 포함) | **추천**: AI 서버 코드에 둠(3-A-1). 3-A-2는 제외 | A 단독 | ☐ |
| 10 | batch 재시도와 중복 처리 | gRPC `ReportFeedbackBatch` | Spring에 `(session_id, occurred_at, feedback_type)` uniqueKey와 `INSERT IGNORE` 구현 완료. AI 서버의 재시도 간격은 요청서 §2.E에 있음 | A ↔ S | ✅ 2026-05-26 해결 |
| 11 | batch 일부 실패 처리 | gRPC `ReportFeedbackBatch` | proto로 통일해 *전체 batch에 응답 하나*를 보냄. `saved_count`만 반환(중복 제외). 잘못된 `feedback_type`이 하나라도 있으면 전체 거부(`INVALID_ARGUMENT`) → AI 서버가 다시 전송 | A ↔ S | ✅ 2026-05-26 해결 |
| 12 | templates 응답 구조 | `GET /exercises/{id}/feedback-templates` | **추천**: `[{feedbackType, message}]` Array(정렬과 필드 추가가 쉬움) | F ↔ S | ☐ |
| 13 | 페르소나를 바꾼 뒤 캐시 비우기 | `PATCH /users/me/persona` → `GET /exercises/{id}/feedback-templates` 재호출 | PATCH 응답에 `templatesReloadRequired: true`를 넣거나 앱이 운동을 시작할 때마다 다시 호출. *프론트 캐시 정책*을 합의해야 함 | F ↔ S | ☐ |
| 14 | `ttsSpeed` 검증 | `PATCH /preferences/tts` | **✅ 결정(2026-05-25)**: 화면 슬라이더로 0.5~2.0만 고르게 하고, Spring은 `@DecimalMin("0.5") @DecimalMax("2.0")`으로 한 번 더 검증. 평소에는 걸리지 않고 비정상 호출에만 422 응답 | F ↔ S | ✅ |
| 15 | TTS 설정이 적용되는 시점 | `GET /preferences/tts`, `PATCH /preferences/tts` | **추천**: 앱에 저장된 값을 쓰고 다음 회부터 적용(운동 중에 바꾸는 화면이 없다고 가정). *프론트 화면 디자인*을 정한 뒤 다시 검토 | F ↔ S | 🔵 보류 |

---

## 🟢 차순위: 구현한 뒤 보완

| # | 항목 | 관련 Spring API / 인터페이스 | 선택지 | 담당자 | 상태 |
|:-:|---|---|---|:-:|:-:|
| 16 | 시간대 형식 | 시각 필드가 있는 모든 API. gRPC `ReportFeedbackBatch`(proto `Timestamp`를 Asia/Seoul로 변환), `GET /sessions/{id}/feedbacks`, `PATCH /sessions/{id}/end`, `GET /sessions/{id}/feedback-summary` | **✅ 결정(2026-05-25)**: 한국에서만 쓰는 서비스에 맞춤. (1) 서버 시간대 Asia/Seoul 고정(Spring `spring.jackson.time-zone: Asia/Seoul` + AI `TZ=Asia/Seoul`), (2) API JSON에 시간대 표시 없음(`"2026-05-25T10:23:45"`), (3) DB `LocalDateTime` 유지, (4) 화면은 KST. gRPC proto `Timestamp`를 Asia/Seoul `LocalDateTime`으로 바꾸는 일은 `FeedbackLogService`에서 처리. 해외에 출시하면 다시 검토 | 3자 | ✅ |
| 17 | summary 집계 단위 | `GET /sessions/{id}/feedback-summary` | `feedback_type`별 개수 + sync_rate avg/min/max | F ↔ S | ☐ |
| 18 | events 페이징 | `GET /sessions/{id}/feedbacks` | `page/size`(최대 약 210건 가능) | F ↔ S | ☐ |
| 19 | 트레이너 권한 헤더 | `GET /sessions/{id}/feedbacks`, `GET /sessions/{id}/feedback-summary` | 기존 권한 모듈 재사용 | S 단독 | ☐ |
| 20 | batch 응답 형식 | gRPC `ReportFeedbackBatch` | proto `FeedbackBatchResponse{session_id, saved_count}` 정의 완료 | A ↔ S | ✅ 2026-05-26 해결 |
| 21 | batch 크기 한도 | gRPC `ReportFeedbackBatch` | gRPC 기본 max message size 4MB. events 수천 건까지 안전(FeedbackEvent 약 50 bytes). 당장 나눠 보낼 필요 없음. 베타 시작 후 측정 | A ↔ S | 🟢 별도 작업 없이 해결 |
| 22 | batch 타임아웃 | gRPC `ReportFeedbackBatch`(deadline) | gRPC deadline 약 10초 권장. AI 서버에서 httpx를 쓰지 않게 됨 | A ↔ S | ✅ 2026-05-26 해결 |
| 23 | 내부 토큰 관리와 교체 | gRPC `Authorization: Bearer` metadata(`InternalAuthInterceptor`) | 통신 방식이 하나로 줄어 토큰도 하나. 환경변수에서 secret manager로 단계적으로 옮김 / 교체 정책은 미정(남음) | S 단독 | 🟡 단순해짐, 일부 남음 |
| 24 | 결과가 없을 때 | `GET /exercises/{id}/feedback-templates` | 페르소나에 맞는 row가 없으면 BEGINNER를 쓸지 404를 반환할지 | F ↔ S | ☐ |
| 25 | enum 응답 정보(priority) | `GET /exercises/{id}/feedback-templates` | **✅ 결정(2026-05-25)**: priority를 응답에 계속 포함(현재 코드). 바꿀 것이 없고 약 16 byte라 부담이 거의 없으며, 나중에 프론트에서 별표나 색으로 표시할 때 쓸 수 있음 | F ↔ S | ✅ |
| 26 | 종료 신호가 빠졌을 때의 처리 | (AI 서버의 종료 처리. Spring API와 무관) | 앱이 신호를 보내지 못하면 N분 timeout 뒤 batch 전송(ET-C를 최소한으로 도입) | A ↔ F | ☐ |
| 27 | 세션 메모리 정리 | (Spring API 없음) | batch 전송에 성공하면 모아 둔 데이터를 바로 삭제 | A 단독 | ☐ |
| 28 | enum을 추가할 때의 배포 순서 | enum을 쓰는 모든 API | Spring(DB 초기 데이터 + enum) → AI → 프론트 | 3자 | ☐ |

---

## 항목별 설명

표의 항목 이름만으로는 *무엇이 문제인지* 알기 어려워 짧게 설명을 붙였습니다.

### 🔴 최우선

**#1 8종 enum 표기**: 자세 오류를 분류하는 enum 8종(`KNEE_OUT`, `KNEE_IN`, `HIP_HIGH`, `BACK_BENT` 등)의 *표기와 정의를 어디에 둘지* 정합니다. proto, Spring `FeedbackType.java`, Python 상수, 프론트 문자열, DB 초기 데이터 **5곳**이 같아야 합니다. 기준을 정해 두지 않으면 서로 달라집니다.

**#2 페르소나 enum 표기**: 사용자 페르소나(`BEGINNER`/`ADVANCED`/`DIET`/`REHAB`)의 *기준 위치*를 정합니다. `Member.selectedPersona`와 `12-persona-difficulty.md`가 같은지 확인하고, 문서와 코드 중 어느 쪽이 기준인지 적습니다.

**#3 batch payload schema**: ✅ **2026-05-26 해결.** REST에서 gRPC `ReportFeedbackBatch`로 통일해 proto `FeedbackBatchRequest`가 형식을 정합니다. proto 기본값이 snake_case라 DTO 어노테이션도 필요 없습니다. 이전 합의안(Spring DTO `@JsonNaming` + `set_no`/`is_final` 필드)은 proto 메시지에 반영했습니다.

**#4 proto `feedback_type` 필드**: ✅ **2026-05-26 해결.** proto `FeedbackEvent.feedback_type = 1`(string)을 양쪽에 똑같이 넣었습니다. AI 서버의 허용 값 검사는 `classify_rep` 함수에서 합니다. 이름은 `RepCompletedEvent` 대신 `FeedbackEvent`로 정했습니다.

**#5 인증과 토큰별 endpoint 분리**: ✅ **2026-05-26 해결.** gRPC 통일로 REST `/internal/*`가 없어졌습니다. 앱과 Spring은 모두 JWT, AI 서버와 Spring은 모두 gRPC `Authorization: Bearer`(`InternalAuthInterceptor`)를 씁니다.

### 🟡 중요

**#6 (AI 서버) 세션 종료 신호 형식**: ✅ **2026-05-26 해결.** ET-H를 선택해 종료 신호는 Spring만 전달합니다. 앱은 `PATCH /sessions/{id}/end`만 호출하고, Spring이 afterCommit에서 AI 서버에 gRPC `StopAnalysis`를 보냅니다. AI 서버에는 새 endpoint가 필요 없고, 기존 `StopAnalysis` 처리 코드(`exercise_servicer.py:98`)에 `state.on_session_end()` 한 줄만 추가하면 됩니다(요청서 §2.F 참고).

**#7 앱이 양쪽을 호출하는 순서**: ✅ **2026-05-26 해결.** ET-H에서는 앱이 한 번만 호출하므로 일부만 실패하는 경우를 처리할 정책이 필요 없습니다.

**#8 분류 기준값을 둘 위치**: `KNEE_OUT` 판정 기준(예: 무릎 거리 비율 > 1.2)을 `squat_analyzer.py` 상수, config 파일, DB 중 어디에 둘지 정합니다. 영상 5~10건으로 값을 조정할 담당자도 정합니다.

**#9 priority 상수를 둘 위치**: 자세 오류가 여러 개일 때 1개를 고르는 priority를 AI 서버가 *코드 상수*로 가질지(3-A-1), Spring이 부팅할 때 `GET /exercises/{id}/feedback-templates`를 호출해 가져올지(3-A-2) 정합니다.

**#10 batch 재시도와 중복 처리**: **분기 2.A.BT에서 BT-SET을 선택해 반드시 필요합니다.** 세트가 끝날 때마다 batch를 보내고 휴식 시간(30~90s)에 재시도하므로 같은 events가 *정상적으로* 다시 전송될 수 있습니다. AI 서버의 재시도 간격은 0s/5s/15s/35s, 모두 4회입니다. Spring은 `session_feedback_logs`에 `(session_id, occurred_at, feedback_type)` uniqueKey를 추가하고 `INSERT IGNORE`나 `ON DUPLICATE KEY UPDATE`로 중복을 처리합니다. 이 설명을 쓸 때는 uniqueKey가 없어 BE-13 schema 변경에 포함하기로 했고, 2026-05-26에는 구현이 끝났습니다.

**#11 batch 일부 실패**: events 배열에 잘못된 값(없는 `feedbackType` 등)이 섞였을 때 *전체를 거부*할지, *올바른 것만 insert하고 거부한 목록을 응답*할지 정합니다.

**#12 templates 응답 구조**: `GET /exercises/{id}/feedback-templates` 응답을 `{"KNEE_OUT": "무릎이…"}` Map으로 할지 `[{type, message, priority}]` Array로 할지 정합니다. 앱의 캐시 구조와 맞아야 합니다.

**#13 페르소나를 바꾼 뒤 캐시 비우기**: 사용자가 `PATCH /users/me/persona`로 페르소나를 바꿔도 앱의 templateCache에는 이전 값이 남습니다. PATCH 응답으로 알려 줄지, 운동을 시작할 때마다 다시 호출할지 정합니다.

**#14 `ttsSpeed` 검증**: 앱이 0.5~2.0을 벗어난 값을 보냈을 때 Spring이 422 오류를 반환할지, 범위 안의 값으로 자동 조정할지 정합니다.

**#15 TTS 설정이 적용되는 시점**: 사용자가 운동 중에 TTS 설정을 바꾸면 *이번 세션의 다음 회부터* 적용할지, *다음 세션부터* 적용할지 정합니다. 앱에 저장된 값을 쓸지, 안내할 때마다 새로 조회할지의 문제입니다.

**#16 시간대 형식**: 모든 시각 필드(`occurredAt`, `endTime`, `createdAt` 등)의 ISO 8601과 timezone 표기를 정합니다. 앱에서 보낼 때, DB에 저장할 때, 화면에 표시할 때 중 어디에서 UTC와 KST를 변환할지의 문제입니다.

**#17 summary 집계 단위**: `GET /sessions/{id}/feedback-summary`에 `feedback_type`별 개수만 넣을지, sync_rate avg/min/max까지 넣을지, 시간 순서에 따른 변화도 넣을지 정합니다.

**#18 events 페이징**: `GET /sessions/{id}/feedbacks`에 자세 오류가 많을 때(30회 × 오류 7종 ≈ 210건 가능) 페이징을 넣을지 정합니다.

**#19 트레이너 권한 헤더**: 본인이 아닌 트레이너가 학생의 `/sessions/{id}/feedbacks` 등을 조회할 때 인증과 권한을 어떻게 확인할지 정합니다. JWT role 클레임을 활용합니다.

### 🟢 차순위

**#20 batch 응답 형식**: ✅ **2026-05-26 해결.** proto `FeedbackBatchResponse{session_id, saved_count}`를 정의했습니다.

**#21 batch 크기 한도**: 🟢 **별도 작업 없이 해결.** gRPC 기본 max message size는 4MB입니다. `FeedbackEvent`를 약 50 bytes로 보면 수만 건까지 안전합니다. 베타를 시작한 뒤 측정하고 필요하면 나눠 보냅니다.

**#22 batch 타임아웃**: ✅ **2026-05-26 해결.** gRPC로 통일해 AI 서버에서 `httpx`를 쓰지 않습니다. gRPC deadline은 약 10초를 권장합니다.

**#23 내부 토큰 관리와 교체**: 🟡 **일부 해결.** gRPC `Authorization: Bearer` 토큰 하나만 쓰게 되어 단순해졌습니다(`X-Internal-Token`은 없어짐). 1학기에는 환경변수에 고정해도 충분합니다. 운영 단계의 교체 정책은 아직 정하지 않았습니다.

**#24 결과가 없을 때**: `GET /exercises/{id}/feedback-templates`를 호출했는데 사용자 페르소나에 맞는 row가 없으면 `persona IS NULL`인 공통 row를 쓸지(BE-13 권장), BEGINNER를 쓸지, 404를 반환할지 정합니다.

**#25 enum 응답 정보(priority)**: templates 응답에 `priority` 컬럼을 넣을지 정합니다. AI 서버만 쓰고 앱은 쓰지 않으므로 응답에서 빼면 크기를 줄일 수 있습니다.

**#26 종료 신호가 빠졌을 때의 처리**: 앱이 종료 신호를 보내지 못하고 강제 종료되면 AI 서버가 N분 동안 frame을 받지 못했을 때 자동으로 batch를 보냅니다. 분기 ET-C는 선택하지 않았지만 *만일을 위한 처리*로 넣을 수 있습니다.

**#27 세션 메모리 정리**: AI 서버에 모인 세션 데이터(판정 이벤트 list)를 batch 전송에 성공한 *직후* 지울지, N분 뒤에 지울지, LRU로 지울지 정합니다.

**#28 enum을 추가할 때의 배포 순서**: 새 `FeedbackType`은 Spring(DB 초기 데이터 + enum), AI 서버(proto와 상수), 프론트(캐시 키 인식) 순서로 추가합니다. 세 곳을 동시에 배포할지, optional 필드로 호환성을 유지하며 차례로 배포할지 정합니다.

---

## 담당자별 항목

```
3자 (5건):           1, 2, 5, 16, 28
AI ↔ Spring (8건):    3, 4, 10, 11, 20, 21, 22, 23
AI ↔ Front (2건):     6, 26
Front ↔ Spring (10건): 7, 12, 13, 14, 15, 17, 18, 24, 25, 19(권한)
AI 단독 (3건):        8, 9, 27
Spring 단독 (1건):    19, 23 — *재정렬 후*
```

---

## Spring API별로 관련된 항목 수

| Spring API | 항목 # | 항목 수 |
|---|---|:-:|
| gRPC `ReportFeedbackBatch`(← ~~`POST /internal/feedback/batch`~~) | 1 + ~~3, 5, 10, 11, 20, 22~~ 해결 + 16, 21, 23 남음 | **4건 남음**(10→4) |
| `GET /exercises/{id}/feedback-templates` | 1, 2, 12, 13, 24, 25 | 6 |
| `GET /sessions/{id}/feedbacks` | 1, 16, 18, 19, 28 | 5 |
| `GET /sessions/{id}/feedback-summary` | 1, 16, 17, 19 | 4 |
| `PATCH /sessions/{id}/end`(ET-H) | ~~7~~ 해결 + 16 | 1건 남음 |
| `PATCH /preferences/tts` | 14, 15 | 2 |
| `GET /preferences/tts` | 15 | 1 |
| `PATCH /users/me/persona` | 13 | 1 |
| `GET /users/me`(persona 포함) | 2 | 1 |
| (Spring API 없음) | 6, 8, 9, 26, 27 | — |

→ 처음에는 **batch endpoint에 합의할 항목이 가장 많았습니다(10건).** Spring 담당자가 형식과 정책을 먼저 정한 뒤 AI 담당자에게 전달하는 순서가 자연스럽습니다.

---

## BE 작업별로 협의할 항목

`22-backend-tasks-detail.md`의 BE-13/14/15(TTS 관련 신규 작업)를 할 때 *누구와 무엇을 합의해야 하는지* 작업별로 정리했습니다. 아래 표에는 결정 전에 쓴 권장안이 남아 있습니다. #5, #7, #16, #25는 위에 적은 결정을 따릅니다.

### BE-13: TTS 피드백 템플릿에 페르소나 적용 (🟡, 2.5h)

| 항목 # | 상대 | 시점 | 선택지 / 권장 |
|:-:|:-:|:-:|---|
| #1 8종 enum 표기 | **3자** | 🔴 작업 전 | `KNEE_OUT` UPPER_SNAKE / 기준은 `REQUIREMENTS.md` §6(이미 `FeedbackType.java`와 일치. *문서에 적기만 하면 됨*) |
| #2 페르소나 enum 표기 | **3자** | 🔴 작업 전 | `Member.selectedPersona`와 `12-persona-difficulty.md`가 같은지 확인 |
| #12 templates 응답 구조 | 프론트 | 🟡 작업 중 | `[{feedbackType, message}]` Array 권장 |
| #13 페르소나를 바꾼 뒤 캐시 비우기 | 프론트 | 🟡 작업 중 | PATCH 응답에 `templatesReloadRequired: true`를 넣거나 앱이 운동을 시작할 때마다 재호출 |
| #24 페르소나 row가 없을 때 | 프론트 | 🟡 작업 중 | `persona IS NULL`인 공통 row 사용(repo `findByExerciseAndPersonaWithFallback`과 일치) |
| #25 `priority` 응답 정보 | 프론트 | 🟢 작업 중 | 앱에서 쓰지 않으므로 응답에서 제외 권장 |
| #28 enum 추가 배포 순서 | 3자 | 🟢 운영 단계 | Spring(초기 데이터 + enum) → AI → 프론트 |

**먼저 정해야 할 것**: #1·#2(3자 회의 1회로 해결). 나머지는 작업하면서 정합니다.

### BE-14: Session 종료 endpoint (🔴, 1.5h)

| 항목 # | 상대 | 시점 | 선택지 / 권장 |
|:-:|:-:|:-:|---|
| #5 인증과 토큰별 endpoint 분리 | **3자** | 🔴 작업 전 | `/api/*` JWT / `/internal/*` `X-Internal-Token` |
| #7 앱이 양쪽을 호출하는 순서 | **프론트** | 🔴 작업 전 | `Promise.all`로 동시에 호출 / 일부 실패 허용(Spring과 AI 서버가 각자 처리) |
| #6 (AI 서버) 종료 신호 형식 | AI ↔ 프론트 | 🟡 BE-14와 함께 | *Spring과 무관*. 앱이 Spring과 AI 서버를 모두 호출한다는 점만 알면 됨 |
| #16 시간대 형식 | 3자 | 🟡 작업 중 | ISO 8601 + `+09:00` / DB UTC / 앱 KST. `endTime`은 *서버 시각*을 기준으로 권장 |

**먼저 정해야 할 것**: #5(3자 회의), #7(프론트와 1:1)

### BE-15: 세션 피드백 조회 API (🟡, 2.5h)

| 항목 # | 상대 | 시점 | 선택지 / 권장 |
|:-:|:-:|:-:|---|
| #1 8종 enum 표기 | **3자** | 🔴 작업 전 | BE-13과 같음(3자 회의에서 함께 결정) |
| #16 시간대 형식 | **3자** | 🔴 작업 전 | BE-14와 같음 |
| #17 summary 집계 단위 | 프론트 | 🟡 작업 중 | `feedback_type`별 개수 + sync_rate avg/min/max |
| #18 events 페이징 | 프론트 | 🟢 차순위 | MVP에서는 list 전체, 운영할 때 페이징 |
| #19 트레이너 권한 헤더 | S 단독 | 🟡 작업 중 | 기존 권한 모듈(JWT role 클레임) 재사용 |

**먼저 정해야 할 것**: #1·#16(3자 회의에서 BE-13·14와 함께 해결)

### ~~기존 InternalFeedbackController: 나중에 *문서로 정리*만~~ → ✅ 2026-05-26 삭제하고 gRPC로 통일

기존 REST `InternalFeedbackController`를 gRPC `ExerciseGrpcService.reportFeedbackBatch`로 바꿨습니다. 아래 항목은 대부분 *gRPC 통일*로 해결했고, 남은 것만 진행하면 됩니다.

| 항목 # | 상대 | 시점 | 코드 상태(2026-05-26) |
|:-:|:-:|:-:|---|
| ~~#3 batch payload schema~~ | — | ✅ 해결 | proto `FeedbackBatchRequest`가 형식을 정함 |
| ~~#10 재시도와 중복 처리~~ | — | ✅ 해결 | `session_feedback_logs` uniqueKey + INSERT IGNORE 구현 완료 |
| ~~#11 일부 실패~~ | — | ✅ 해결 | gRPC unary. 전체 batch에 응답 하나(`INVALID_ARGUMENT`면 전체 거부 후 AI 서버가 재전송) |
| ~~#20 응답 형식~~ | — | ✅ 해결 | proto `FeedbackBatchResponse{session_id, saved_count}` |
| #21 batch 크기 한도 | A ↔ S | 🟢 운영 후 | gRPC 기본 max 4MB로 충분 |
| ~~#22 타임아웃~~ | — | ✅ 해결 | httpx를 쓰지 않음. gRPC deadline 약 10초 |
| #23 내부 토큰 관리 | S 단독 | 🟡 남음 | gRPC `Authorization: Bearer`로 통일해 단순해짐. 교체 정책만 미정 |

---

## 작업을 시작하기 전에 정해야 할 것

```
🔴 모든 BE 작업 시작 차단 — 3자 미팅 1회로 일괄 해결:
  #1  8종 enum master  (BE-13, BE-15)
  #2  페르소나 enum master  (BE-13)
  #5  endpoint prefix 분리  (BE-14)
  #16 시간대 형식  (BE-14, BE-15)
  #28 enum 추가 배포 순서  (BE-13)
  → 5건 = 미팅 30분이면 결정

🔴 BE-14 시작 차단 — Front 1:1 (15분):
  #7  클라 양방향 호출 순서  (Spring 응답 spec + Front 호출 형태)

🟡 작업 중 자연 결정 — 차단 아님:
  #12·#13·#17·#24  (Front 1:1, API spec 초안 공유로 결정)
  #19  (Spring 단독, 기존 권한 모듈 재사용)

🟢 사후 명문화 — MVP 차단 아님:
  나머지 (#3, #6, #8~11, #18, #20~23, #25~27)
```

→ **3자 회의 30분과 프론트 1:1 협의 15분, 모두 45분** 정도면 작업을 시작할 수 있습니다. 나머지는 코드를 쓰면서 정합니다.

### 3자 회의 안건 (제안)

> 📋 회의용 문서: [`./3way-meeting-agenda.md`](./3way-meeting-agenda.md). 안건별 현재 상태, 선택지, 추천안, 결과를 기록할 위치와 회의 후 할 일이 있습니다.

| 안건 | 결정 내용(제안) | 합의 후 할 일 |
|---|---|---|
| #1 8종 enum 기준 | `REQUIREMENTS.md` §6을 기준으로 하고 `FeedbackType.java`와 같은지 확인 | 문서와 코드 비교 |
| #2 페르소나 enum 기준 | `12-persona-difficulty.md`를 기준으로 하고 `SelectedPersona`와 같은지 확인 | 문서와 코드 비교 |
| #5 endpoint prefix 분리 | `/api/*` JWT / `/internal/*` `X-Internal-Token` | `07-api-design.md` 공통 절 |
| #16 시간대 형식 | ISO 8601 + `+09:00` / DB UTC / 앱 KST | `07-api-design.md` 공통 절 |
| #28 enum을 추가할 때의 배포 순서 | Spring(DB 초기 데이터 + enum) → AI → 프론트 | 운영 문서 |

---

## 합의한 내용을 기록할 곳

| 기록할 내용 | 위치 | 설명 |
|---|---|---|
| 8종 enum 정의 | `docs/REQUIREMENTS.md` §6을 기준으로 지정 | enum 표기, 의미, 운동별로 쓰는 값 |
| 페르소나 enum 정의 | `docs/12-persona-difficulty.md`를 기준으로 지정 | enum 표기, 표시 이름, 기준 sync_rate |
| batch API 명세 | `docs/07-api-design.md` | request/response schema, 인증, 재시도, 중복 처리 |
| 종료 신호 API 명세 | `docs/07-api-design.md` | Spring `PATCH /sessions/{id}/end` + AI 서버 신호 형식 |
| proto를 맞추는 PR | `ai-server/app/proto/exercise.proto` + `backend/src/main/proto/exercise.proto` | `feedback_type` 필드 추가 |
| 시간대와 시간 형식 | `docs/07-api-design.md` 공통 절 | ISO 8601 + tz / DB UTC / 앱 KST |
| 토큰 분리 정책 | `docs/handoff/ai-h2-auth-middleware.md`에 추가하거나 보안 문서를 따로 작성 | `/api/*`와 `/internal/*` |

---

## 권장 진행 순서

1. **(이번 주)** 🔴 최우선 5건을 3자 회의에서 결정합니다.
2. **(작업 시작 전)** 🟡 batch 관련 항목(3, 10, 11, 20, 21, 22)은 Spring 담당자가 schema 초안을 쓰고 AI 담당자가 검토합니다.
3. **(구현 중)** 🟡 종료 신호(6, 7, 26)는 프론트 작업을 할 때 합의합니다.
4. **(연결 단계)** 🟡 templates와 preferences(12, 13, 14, 15, 24, 25)는 프론트 캐시와 화면을 작업할 때 정합니다.
5. **(MVP 출시 후)** 🟢 차순위 항목은 운영하면서 정합니다.

---

## 관련 문서

- [`../decisions/tts-design.md`](../decisions/tts-design.md): TTS 전체 설계(분기 1~9, §10·§11·§12)
- [`./ai-tts-feedback-batch.md`](./ai-tts-feedback-batch.md): AI 서버 작업 요청서(구현 코드 예시)
- [`./ai-h2-auth-middleware.md`](./ai-h2-auth-middleware.md): 먼저 끝내야 하는 작업(H2 인증 미들웨어)
- [`../REQUIREMENTS.md`](../REQUIREMENTS.md) §5·6·8: 요구사항
- [`../12-persona-difficulty.md`](../12-persona-difficulty.md): 페르소나 정의
- [`../07-api-design.md`](../07-api-design.md): API 명세(batch endpoint 추가 대상)
