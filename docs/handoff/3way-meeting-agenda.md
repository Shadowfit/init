# TTS 피드백 연동 전 3자 회의 안건

마지막 업데이트: 2026-05-25 · 상태 확인: **2026-08-08**

참석: Spring 담당자, FastAPI(AI) 담당자, 프론트(React Native) 담당자

예상 시간: **약 30분**(안건 5개 × 5분)

배경: [`./tts-negotiation-checklist.md`](./tts-negotiation-checklist.md)의 #1, #2, #5, #16, #28. 백엔드 작업(BE-13/14/15), AI 서버 작업(`ai-tts-feedback-batch.md`), 프론트 연동을 시작하기 전에 정해야 한다고 본 항목입니다.

> ## 🔴 2026-08-08 확인: 회의를 한 기록이 없고, AI 서버 작업도 시작되지 않았습니다
>
> 이 문서를 쓰고 2.5개월이 지난 시점의 상태입니다.
>
> | 항목 | 2026-08-08 확인 결과 |
> |---|---|
> | AI 서버의 자세 오류 분류와 전송 | ❌ **시작 전**. `ai-server/`에서 `FeedbackBatch`를 쓰는 코드가 없음([`ai-tts-feedback-batch.md`](./ai-tts-feedback-batch.md)) |
> | Spring 수신 코드, proto, 테이블, 초기 데이터 | ✅ 모두 있음 |
> | 프론트 TTS 연동 | ❌ 확인하지 못함 |
>
> 작업이 멈춘 이유는 **합의가 안 돼서라기보다 AI 서버 구현을 시작하지 않아서**일 수 있습니다. Spring은 합의 없이 만들 수 있는 부분을 모두 구현했습니다. 남은 자세 오류 분류는 합의보다 설계와 구현이 먼저 필요합니다.
>
> **이 안건을 다시 쓰려면 먼저 갱신해야 합니다.** 일부는 이미 코드로 정해졌을 수 있습니다. gRPC 통일과 ET-H는 2026-05-26에 결정했습니다([`tts-negotiation-checklist.md`](./tts-negotiation-checklist.md)). 이미 정한 안건을 다시 올리면 회의 시간 30분을 거기에 다 쓰게 됩니다.
>
> ⚠️ **회의를 실제로 했는지, 했다면 무엇을 정했는지는 저장소에서 알 수 없습니다.** 기록이 없다는 것만 확인했습니다.

---

## 목적

Spring, AI, 프론트가 동시에 작업할 수 있도록 서로 맞춰야 할 5가지를 한 번에 정합니다. 회의가 끝나면 세 담당자가 바로 코드를 쓸 수 있어야 합니다.

안건마다 아래 내용을 적었습니다.

- **현재 상태**: 코드와 문서가 어디까지 되어 있는지
- **선택지**: 후보 방안
- **추천**: 권하는 방안과 이유
- **결정 후 할 일**: 결정을 기록할 곳
- **결정 사항**: *회의 중에 기록*

---

## 안건 1. `FeedbackType` enum 8종의 기준을 어디에 둘까

### 현재 상태

- `backend/src/main/java/com/shadowfit/model/exercise/FeedbackType.java`: 8종 구현 완료(`KNEE_OUT`, `KNEE_IN`, `HIP_LOW`, `HIP_HIGH`, `BACK_BENT`, `SHOULDER_TILT`, `ELBOW_BENT`, `HEAD_DOWN`)
- `docs/REQUIREMENTS.md` §6: 요구사항에 8종을 명시
- `mysql/data.sql:130-147`: 운동별 초기 데이터에서 사용 중(스쿼트 4건: `KNEE_OUT`/`KNEE_IN`/`HIP_HIGH`/`BACK_BENT`)
- AI 서버: *분류 함수를 아직 구현하지 않음*. 구현하면 `KNEE_OUT` 같은 문자열을 보낼 예정
- 프론트: 받은 `feedback_type` 문자열로 templateCache에서 문구를 찾을 예정

### 선택지

| 방안 | 의미 |
|---|---|
| **A. `REQUIREMENTS.md` §6 기준** | 요구사항 문서를 먼저 고치고 코드를 맞춥니다 |
| B. `FeedbackType.java` 기준 | 코드를 먼저 고치고 문서를 맞춥니다 |
| C. proto 기준 | proto에 `enum FeedbackType`을 정의하고 양쪽이 따릅니다 |

### 추천: **A**

- 어떤 자세 오류를 다룰지는 요구사항에서 정하고, 코드는 이를 구현합니다.
- 세 담당자가 모두 문서를 보고 맞출 수 있습니다.
- 방안 C는 문자열로 주고받기로 한 결정과 맞지 않습니다(#4와 함께 결정).

### 결정 후 할 일

- `docs/REQUIREMENTS.md` §6에 *"8종 enum의 기준은 이 절"* 이라고 적습니다.
- `FeedbackType.java`, AI 서버 상수, 프론트 문자열이 §6과 같은지 확인하는 PR을 올립니다.

### 결정 사항 (회의 기록)

> ☐ 방안 ___ 선택 / 결정자: ___ / 날짜: ___

---

## 안건 2. `SelectedPersona` enum의 기준을 어디에 둘까

### 현재 상태

- `Member.selectedPersona`(기본값 `BEGINNER`): `backend/.../model/member/Member.java:36`
- enum 4종(`BEGINNER`, `ADVANCED`, `DIET`, `REHAB`)
- `docs/12-persona-difficulty.md`: 페르소나별 말투와 sync_rate 기준 정의
- `mysql/schema.sql:20`: DB 컬럼 정의
- 앱에 표시하는 이름("헬린이"/"헬창"/"다이어트"/"재활"): `12-persona-difficulty.md`에 정의

### 선택지

| 방안 | 의미 |
|---|---|
| **A. `12-persona-difficulty.md` 기준** | 문서를 기준으로 합니다 |
| B. `SelectedPersona` enum 기준 | 코드를 기준으로 합니다 |

### 추천: **A**

- 페르소나는 사용자를 나누는 서비스 기준입니다.
- 표시 이름, 말투, sync_rate 기준은 모두 서비스에서 정할 내용이고 코드는 이를 따릅니다.

### 결정 후 할 일

- `docs/12-persona-difficulty.md` 맨 위에 "페르소나 enum의 기준은 이 문서"라고 적습니다.
- BE-13의 초기 데이터를 쓸 때 이 문서의 말투 기준을 참고합니다.

### 결정 사항

> ☐ 방안 ___ 선택 / 결정자: ___ / 날짜: ___

---

## 안건 3. endpoint prefix별 인증과 토큰 분리: **✅ 해결 (2026-05-26 gRPC 통일)**

> 이 안건은 AI 서버와 Spring 사이에 내부용 REST endpoint가 있을 때 필요했습니다. 2026-05-26에 gRPC로 통일하면서 `InternalFeedbackController`를 지웠고 내부용 REST endpoint가 모두 없어졌습니다.
>
> 남은 REST는 *앱과 Spring* 사이뿐이며 모두 JWT로 인증합니다(Spring Security). `application.yml`에서 `/internal/**`를 허용하던 설정도 지웠습니다. AI 서버와 Spring은 gRPC `Authorization: Bearer`(`InternalAuthInterceptor`)로만 인증합니다. **prefix별 정책을 따로 정할 필요가 없습니다.**

### 결정 사항

> ☑ 안건에서 제외. 2026-05-26 gRPC 통일로 필요 없어졌습니다. 참고: [`../decisions/tts-design.md`](../decisions/tts-design.md) 맨 위 안내.

---

## 안건 4. 시간대와 시간 형식: **✅ 미리 결정 (2026-05-25)**

> 회의 안건에서 빼도 됩니다. 한국에서만 쓰는 서비스라 *단순한 방식*으로 정했습니다.

### 결정 사항

| 영역 | 선택한 방식 |
|---|---|
| **서버 시간대** | Asia/Seoul 고정(Spring `spring.jackson.time-zone: Asia/Seoul`, AI `TZ=Asia/Seoul`) |
| **API JSON 형식** | `"2026-05-25T10:23:45"`. 시간대 표시 없음 |
| **DB 저장** | `LocalDateTime`(현재 상태 유지, KST로 간주) |
| **화면 표시** | KST 시간만 표시 |

### 이유

- 한국에서만 쓰는 서비스([[project-korean-only]])라 시간대 표시가 필요하지 않습니다.
- 카카오, 네이버, 토스처럼 국내 사용자를 대상으로 하는 서비스는 시간대 표시를 쓰지 않는다고 봤습니다.
- `application.yml`과 `docker-compose.yml`에 한 줄씩만 추가하면 됩니다.
- 기존 `LocalDateTime`을 그대로 쓰므로 DB 마이그레이션이 없습니다.
- 해외에 출시하게 되면 다시 검토합니다. 당시에는 계획이 없었습니다.

### 필요한 작업

- `application.yml`에 `spring.jackson.time-zone: Asia/Seoul` 추가
- `docker-compose.yml`에 `TZ=Asia/Seoul` 환경변수 추가
- 코드는 바꾸지 않습니다.

---

## 안건 5. enum을 추가할 때의 배포 순서

### 현재 상태

- 8종은 요구사항 §6에서 정했습니다. 이 중 *스쿼트와 관계없는 4종*(`HIP_LOW`, `SHOULDER_TILT`, `ELBOW_BENT`, `HEAD_DOWN`)은 아직 분류하지 않고 초기 데이터도 쓰지 않습니다.
- 런지나 플랭크를 추가할 때 사용할 예정입니다.
- proto, Spring enum, AI 서버 상수, 프론트 문자열, DB 초기 데이터까지 **5곳**을 맞춰야 합니다.

### 선택지

| 방안 | 순서 |
|---|---|
| **A. Spring → AI → 프론트 순서로 배포** | DB 초기 데이터와 Spring enum을 배포하고, AI 분류 함수와 proto를 배포한 뒤 프론트가 새 캐시 키를 인식하게 합니다. 프론트는 모르는 enum을 받으면 무시하므로 함께 동작합니다 |
| B. 세 곳을 동시에 배포 | PR을 동시에 머지합니다. 안전하지만 일정을 맞춰야 합니다 |
| C. proto optional 필드 | enum을 문자열로 주고받습니다(이미 추천한 방식). 새 값도 처리할 수 있고, 프론트가 모르는 값이면 기본 문구를 씁니다 |

### 추천: **A와 C를 함께 적용**

- 운영 중에는 Spring(DB 초기 데이터), AI 서버, 프론트 순서로 배포합니다.
- proto는 이미 문자열로 주고받기로 했습니다(#4). 프론트가 모르는 enum을 받으면 *templateCache에 값이 없는 경우*로 처리되어 안전합니다.
- 배포하는 동안 프론트가 일부 값만 알아도 동작합니다.

### 결정 후 할 일

- 운영 문서에 "enum 추가 절차"를 적습니다. 가능하면 `docs/operations/deployment-order.md`를 만들거나 README를 보강합니다.
- BE-13의 schema PR이 이 절차를 *처음 적용하는 사례*입니다. 이때 운영 문서를 씁니다.

### 결정 사항

> ☐ 방안 ___ 선택 / 결정자: ___ / 날짜: ___

---

## 회의 후 할 일

| 할 일 | 담당 | 마감 |
|---|---|---|
| `docs/REQUIREMENTS.md` §6에 기준 문서라고 적는 PR | Spring | 회의 +1일 |
| `docs/12-persona-difficulty.md`에 기준 문서라고 적는 PR | Spring | 회의 +1일 |
| `docs/07-api-design.md`에 공통 절(prefix, 시간대)을 추가하는 PR | Spring | 회의 +2일 |
| 운영 문서(배포 순서) 초안 | Spring | 회의 +3일(BE-13 schema PR과 함께) |
| 코드와 문서가 맞는지 확인 | Spring + AI | 회의 +3일 |

---

## 회의가 끝나면 바로 할 수 있는 작업

| 작업 | 담당 |
|---|---|
| **BE-13**: 페르소나별 문구 적용(schema + Controller) | Spring |
| **BE-14**: Session 종료 endpoint | Spring |
| **BE-15**: 세션 피드백 조회 API | Spring |
| AI 작업 요청서의 6개 항목(proto, 분류 함수, batch POST, 종료 신호 수신) | AI |
| 템플릿 캐시, 음성 출력 처리, audio session 설정 | 프론트 |

→ 회의 후 **세 담당자가 동시에 작업할 수 있습니다.**

---

## 회의에서 다루지 않고 1:1로 정할 것

백엔드 작업을 하면서 담당자끼리 정합니다.

| 번호 | 상대 | 안건 | 상태 |
|:-:|:-:|---|:-:|
| #3 | AI | batch payload schema. **snake_case로 합의**(Spring DTO에 `@JsonNaming` 추가, BE-13에서 처리) | ✅ |
| #7 | 프론트 | 앱이 양쪽을 호출하는 순서(BE-14 시작 전에 합의) | ☐ |
| #12 | 프론트 | templates 응답 schema(BE-13 작업 중) | ☐ |
| #13 | 프론트 | 페르소나를 바꾼 뒤 캐시 비우기(BE-13 작업 중) | ☐ |
| #17 | 프론트 | summary 집계 단위(BE-15 작업 중) | ☐ |
| #10 | AI | batch 중복 처리와 재시도(BE-13 schema 변경 시) | ☐ |
| #6 | AI와 프론트 | AI 서버에 보내는 종료 신호 형식(Spring과 무관) | ☐ |

Slack 메시지 한 번이나 짧은 회의로 정할 수 있는 내용입니다.

---

## 관련 문서

- [`./tts-negotiation-checklist.md`](./tts-negotiation-checklist.md): 협의할 항목 28건 전체(이 회의에서는 5건만 다룸)
- [`./ai-tts-feedback-batch.md`](./ai-tts-feedback-batch.md): AI 서버 작업 요청서
- [`../decisions/tts-design.md`](../decisions/tts-design.md): 전체 설계(분기 1~9, §10, §11, §12)
- [`../tasks/22-backend-tasks-detail.md`](../tasks/22-backend-tasks-detail.md): BE-13, 14, 15 작업 상세
- [`../REQUIREMENTS.md`](../REQUIREMENTS.md) §6: enum 8종 요구사항
- [`../12-persona-difficulty.md`](../12-persona-difficulty.md): 페르소나 정의
- [`../07-api-design.md`](../07-api-design.md): API 공통 정책(배포할 때 prefix와 시간대 절 추가 대상)
