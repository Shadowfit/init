# 지금까지 만든 API 점검: 더 고칠 것이 있는지

작성일: 2026-07-11
상태: **전체 해결 완료 (2026-07-15)** — 9개 항목 전부 커밋 반영, 근거는 각 절 및 §8 결정 로그 참고

대상 진로: 백엔드(Spring) 신입. API 완성도·기본기 증명이 목표.
관련 문서: [`report-read-path.md`](./report-read-path.md)(리포트 읽기 경로의 **쿼리/성능** 문제 — 이 문서는 같은 엔드포인트의 **인가** 문제), [`production-signal-checklist.md`](./production-signal-checklist.md)(캐싱·서킷브레이커·커넥션 설정은 여기서 이미 다뤄 이 문서에는 없음)

> ⚠️ 이 문서는 성능/부하 튜닝이 아닙니다. 캐싱·서킷브레이커·HikariCP·다운샘플링은 `production-signal-checklist.md`·`pose-ingest-downsampling.md`에서 이미 다뤘습니다. 여기서는 **REST 컨트롤러 10개와 gRPC 서비스 1개의 API 자체**를 봅니다. 인가, 검증, 에러 응답 일관성, CRUD 완성도, 문서화입니다.

---

## 0. 점검 방법

`backend/src/main/java/com/shadowfit/controller/` 10개 컨트롤러 전체 + 각 컨트롤러가 호출하는 서비스 계층, `backend/src/main/proto/exercise.proto`, `GlobalExceptionHandler`, `SecurityConfig`/`SecurityPathConfig`, `application.yml`의 `security.whitelist`를 직접 읽고 확인했습니다. 모든 항목에 근거가 되는 파일과 줄 번호를 적었습니다.

ai-server(Python)는 범위 밖입니다 ([[feedback_minimize_python_changes]]).

---

## 1. 한눈에 보는 결과

| 컨트롤러 | 인가 | 검증 | 비고 |
|---|---|---|---|
| `AdminExerciseController` | ✅ `@PreAuthorize("hasRole('ADMIN')")` | ✅ `@Valid` | 모범 사례 |
| `SessionController` | ✅ 소유권 체크(서비스 레벨) | — | 모범 사례 (§2-③ 참고 패턴) |
| `SessionFeedbackController` | ✅ 소유권 체크(서비스 레벨) | — | 페이징 없음은 **협의 #18에서 이미 정한 것**이며 문제 아님 |
| `PreferenceController` | ✅ 본인 스코프 | ✅ `@Valid` | 모범 사례 |
| `ExerciseReportController` | ✅ **해결(2026-07-15, `52049d0`)** | — | §2-① 참고 |
| `ExercisesController` | ✅ **해결(2026-07-15, `a2e2fd1`/`23c8953`)** | — | §2-②·§2-③ 참고 |
| `MemberController` | ✅ **해결(2026-07-15, `450df7c`)** | ⚠️ 일부 누락 | §2-② 참고 |
| `FeedbackTemplateController` | — (공개 리소스라 무관) | — | 이상 없음 |
| `TestController` | ✅ **삭제됨(2026-07-15, `2342710`)** | — | §4-① |
| gRPC `ExerciseGrpcService` | ✅ `InternalAuthInterceptor` | — | §3-④ **해결(`85d6bff`)** |

---

## 2. 발견: 인가(Authorization) — 최우선

> 🔄 **2026-09-23 정정** — 아래에서 «올바른 패턴»으로 소개한 조회 후 비교 + `ACCESS_DENIED`(403)는 같은 날 `report-read-path.md` ⑫에서 부족하다고 본 방식이었습니다. 개인 소유 리소스는 소유권을 WHERE에 넣어 404로 답하기로 결정했습니다([resource-ownership-403-vs-404.md](./resource-ownership-403-vs-404.md) 후보 C). `endSession`·세션 피드백도 그렇게 바뀌었습니다. 아래 원문은 당시 판단 기록으로 둡니다.

이 프로젝트엔 이미 **소유권 체크를 올바르게 하는 패턴**이 존재합니다. `SessionController.endSession`([`SessionController.java:26-32`](../../backend/src/main/java/com/shadowfit/controller/SessionController.java))가 `SessionService.endSession`([`SessionService.java:132-138`](../../backend/src/main/java/com/shadowfit/service/exercise/SessionService.java))에서 `session.getMember().getId().equals(currentMemberId)`로 검증 후 `ACCESS_DENIED`를 던지고, `SessionFeedbackController`도 동일 패턴으로 `memberId`를 서비스에 넘깁니다. **아래 항목들은 이 패턴이 이미 저장소에 있는데도 빠뜨린 경우**입니다. "몰라서"가 아니라 "일관되게 지키지 않아서" 생긴 문제이고, 면접에서도 그렇게 말하는 것이 맞습니다.

### 2-① `ExerciseReportController.getSessionReport`: 타인 세션 리포트 열람 가능 — ✅ 해결(`52049d0`)

[`ExerciseReportController.java:24-31`](../../backend/src/main/java/com/shadowfit/controller/ExerciseReportController.java) — `CustomUserDetails customUserDetails`를 파라미터로 받고 **한 번도 쓰지 않습니다**. `ReportService.getSessionReport(sessionId)`([`ReportService.java:33`](../../backend/src/main/java/com/shadowfit/service/report/ReportService.java))도 `sessionId`만으로 조회, 세션 소유자와 요청자를 비교하는 코드가 없습니다.

**영향**: 로그인만 하면 `sessionId`를 순차 대입해 **다른 사용자의 운동 리포트(자세 분석·싱크율·피드백)를 전부 열람 가능** — OWASP Top 1 (Broken Access Control)에 해당하는 IDOR입니다.

**추천**: `SessionController.endSession`과 동일 패턴으로 `getSessionReport(sessionId, currentMemberId)`에 소유권 체크를 추가합니다. 변경량이 적고(서비스 메서드 시그니처 + if문 하나) 위험에 비해 효과가 큽니다. **1순위 추천**.

### 2-② `MemberController`: 이메일 경로 3개 전부 소유권 체크 없음 — ✅ 해결(`450df7c`)

- `deleteMember`([`MemberController.java:51-56`](../../backend/src/main/java/com/shadowfit/controller/MemberController.java)): `DELETE /member/{email}` — `@AuthenticationPrincipal` 자체가 없습니다. 로그인한 아무 사용자나 **타인의 이메일을 알면 그 계정을 탈퇴시킬 수 있습니다**.
- `getOnboarding`([`:58-63`](../../backend/src/main/java/com/shadowfit/controller/MemberController.java)): `GET /member/onboarding/{email}` — 타인의 온보딩 정보(PII)를 볼 수 있습니다.
- `updateOnboarding`([`:65-72`](../../backend/src/main/java/com/shadowfit/controller/MemberController.java)): `PATCH /member/onboarding/{email}` — 타인의 온보딩 정보를 고칠 수 있습니다. `@Valid`도 없습니다(§3-② 참고).

`SecurityConfig`(`anyRequest().authenticated()`)가 로그인을 요구하긴 하지만, **"로그인했다"와 "본인이다"는 다른 문제**입니다. 세 엔드포인트 모두 본인인지는 검증하지 않습니다.

**추천**: 경로의 `email`을 신뢰하지 말고 `@AuthenticationPrincipal`에서 얻은 이메일과 비교(또는 애초에 경로에서 `email` 제거하고 인증 주체 기준으로만 동작). 계정 삭제는 특히 되돌릴 수 없는 작업이라 **가장 먼저 고칠 후보**.

### 2-③ `ExercisesController`: 엔드포인트 3개의 인가 수준이 제각각 — ✅ 해결(`a2e2fd1`, `23c8953`)

- `extractReference`([`ExercisesController.java:32-44`](../../backend/src/main/java/com/shadowfit/controller/ExercisesController.java)): 주석엔 "✅ 기준 좌표 추출 (관리자/등록용)"이라 적혀 있는데 `AdminExerciseController`와 달리 **`@PreAuthorize` 없음** — 아무 로그인 사용자나 임의 `exerciseId`에 임의 `youtubeUrl`을 넣어 서버 쪽 추출 작업을 시작시킬 수 있습니다. `youtubeUrl`도 형식 검증이 없어 URL이 아닌 문자열이 그대로 서비스로 전달됩니다.
- `completeSession`([`:83-107`](../../backend/src/main/java/com/shadowfit/controller/ExercisesController.java)): `@Deprecated`라고 표시돼 있지만 **라우팅은 여전히 살아있고, 인증 자체가 없음**(`@AuthenticationPrincipal`도 없음). `SessionController.endSession`으로 대체됐다는 주석까지 있는데 실제로 지워지지 않아, 익명 요청으로 **임의 세션을 원하는 결과값(총 횟수·싱크율 등)으로 강제로 완료 처리할 수 있는** 엔드포인트가 남아 있습니다.

**추천**: `extractReference`는 관리자 전용이 맞다면 `AdminExerciseController`처럼 `@PreAuthorize("hasRole('ADMIN')")` 추가. `completeSession`은 "deprecated 주석 + 방치"가 아니라 **실제로 삭제**합니다. 쓰지 않는 코드가 아니라 보호 없이 호출할 수 있는 엔드포인트이므로, 코드 정리가 아니라 보안 문제입니다.

### 2-④ actuator 전체 공개: 데모 편의와 운영 관행 — ✅ 해결(`4129200`, health만 공개)

`application.yml:76`의 `security.whitelist`에 `/actuator/**`가 통째로 있고, `management.endpoints.web.exposure.include: health,caches,metrics,circuitbreakers,circuitbreakerevents`(`application.yml:83`)까지 켜져 있어 **누구나 인증 없이** 캐시 히트율·서킷브레이커 상태·메트릭을 조회할 수 있습니다.

버그라고 할 수는 없습니다. `production-signal-checklist.md`의 관측성 실측(§2-2, §2-3)이 이 엔드포인트들에 필요해서 데모할 때 편하도록 열어 둔 것으로 보입니다. 다만 실무 관행은 actuator를 별도 포트/내부망/`hasRole('ADMIN')`으로 제한하는 것입니다. **결정 필요 항목**: 지금처럼 데모 편의 유지 vs `/actuator/health`만 공개하고 나머지는 인증 요구.

---

## 3. 발견: 검증·에러 응답 일관성

### 3-① `GlobalExceptionHandler`가 `BusinessException`만 처리 — ✅ 해결(`3cd0ba8`)

[`GlobalExceptionHandler.java:16-30`](../../backend/src/main/java/com/shadowfit/global/error/GlobalExceptionHandler.java) 주석에 명시: "다른 예외는 Spring 기본 핸들러에 위임". 즉:
- `@Valid` 실패(`MethodArgumentNotValidException`)는 앱의 `ErrorResponseDto` 형식이 아니라 **Spring 기본 에러 응답**으로 나갑니다. 클라이언트가 두 가지 형식의 에러 본문을 처리해야 합니다.
- 그 외 미처리 예외(NPE 등)는 Spring Boot 기본 500 처리로 갑니다. `server.error.include-message`/`include-stacktrace` 설정에 따라 내부 정보가 드러날 수 있습니다(현재 설정값 미확인, 확인 필요).

**추천**: `@ExceptionHandler(MethodArgumentNotValidException.class)`와 캐치올 `@ExceptionHandler(Exception.class)`를 추가해 모든 에러 응답을 `ErrorResponseDto`로 통일합니다. 신입에게 기대하는 기본기이고 구현 비용도 적습니다.

### 3-② `@Valid`가 빠진 곳 (일부만 누락) — ✅ 해결(`85d6bff`)

`MemberController`의 로그인/로그아웃/회원가입, `AdminExerciseController`, `PreferenceController`는 전부 `@Valid` 사용 — 이미 규칙이 있다는 뜻입니다. 다만:
- `ExerciseRecordController.saveDailyLog`([`ExerciseRecordController.java:48-51`](../../backend/src/main/java/com/shadowfit/controller/ExerciseRecordController.java)) — `DailyLogRequestDto`에 `@Valid` 없음.
- `MemberController.updateOnboarding`([`MemberController.java:66-68`](../../backend/src/main/java/com/shadowfit/controller/MemberController.java)) — `OnboardingRequestDto`에 `@Valid` 없음.

**추천**: 이미 있는 규칙을 두 곳에도 적용합니다. 작은 일이지만 신입 코드 리뷰에서 자주 보는 것이 일관성입니다.

### 3-③ `ExerciseRecordController.saveDailyLog`의 수동 null 체크 + 남은 디버그 로그 — ✅ 해결(`85d6bff`)

[`:52-58`](../../backend/src/main/java/com/shadowfit/controller/ExerciseRecordController.java)에 `customUserDetails == null` 수동 체크와 `log.error("#### [ERROR] ...")`/`log.info("#### [DEBUG] ...")` 형식이 남아 있습니다. 다른 컨트롤러들의 slf4j 사용과 스타일이 다르고, `anyRequest().authenticated()` 하에서 인증된 요청이면 원래 null일 수 없어 이 분기는 실행되지 않는 코드일 수 있습니다. 삭제 또는 이유가 있다면(예: 특정 필터 우회 케이스 대응) 주석으로 적기를 권합니다.

### 3-④ gRPC 에러 처리: 4개 메서드 중 1개만 다른 패턴 — ✅ 해결(`85d6bff`)

`ExerciseGrpcService`의 `savePoseDataBatch`·`extractReferenceData`·`reportFeedbackBatch`는 예외를 `io.grpc.Status.XXX.asRuntimeException()`으로 감싸는데, `completeAnalysis`([`ExerciseGrpcService.java:98-101`](../../backend/src/main/java/com/shadowfit/service/exercise/ExerciseGrpcService.java))만 `responseObserver.onError(e)`로 원본 예외를 그대로 전달 — AI 서버 쪽에 내부 예외 클래스/메시지가 그대로 드러납니다. `InternalAuthInterceptor`로 보호되는 서버-서버 통신이라 위험도는 낮지만, 네 개 중 하나만 방식이 달라 리뷰에서 지적받을 수 있습니다.

---

## 4. 발견: CRUD/설계 완성도

### 4-① `TestController`: 프로덕션에 남은 디버그 엔드포인트 — ✅ 삭제됨(`2342710`)

`TestController.java` (2342710d에서 삭제) 전체 — `GET /api/check-my-hash?password=...`가 원문 비밀번호를 쿼리 파라미터로 받아 bcrypt 해시를 반환합니다. 문제는 3개입니다:
1. 비밀번호가 GET 쿼리 스트링으로 전달 → 액세스 로그·프록시 로그·브라우저 히스토리에 평문으로 남을 수 있습니다.
2. `@Tag`/`@Operation` 없음 — Swagger 문서에 설명이 없습니다(실수로 남은 디버그 코드로 보임).
3. 클래스 주석("파일명과 클래스명 일치", "효재님이 편한 걸로 쓰셔도 됩니다")이 연습용으로 만든 흔적이며 실제 기능이 아닙니다.

**추천**: **삭제.** 신입 포트폴리오 코드 리뷰에서 이런 코드가 남아 있으면 "정리하지 않은 코드"로 바로 감점되므로 가장 먼저 처리합니다(비용이 거의 없고 위험을 없앨 수 있음).

### 4-② `ExercisesController.completeSession` 쓰지 않는 코드: §2-③에서 이미 다룸 — ✅ 삭제됨(`23c8953`)

보안 문제(보호 없는 라우팅)이면서 코드 정리 문제(deprecated 주석 + 미삭제)입니다. 삭제하면 둘 다 해결됩니다.

### 4-③ 운동 목록 조회(`GET /exercises`) API 자체가 없음

10개 컨트롤러 전체의 `@GetMapping`을 모두 봐도 운동 목록을 주는 엔드포인트가 없습니다(`FeedbackTemplateController`는 `exerciseId`를 받아 템플릿만 조회하며, 운동 목록이 아님). [[project_squat_first]] 방침대로 지금은 스쿼트 단일 운동이라 프론트가 하드코딩했을 가능성이 높고, 그렇다면 **지금 만들 필요는 없습니다**. 여러 운동으로 넓힐 때 할 일이므로 참고용으로만 적습니다.

### 4-④ 페이지네이션 없음: 이미 정한 것이며 문제 아님

`SessionFeedbackController`의 두 엔드포인트는 문서 주석에 "MVP — 페이징 없음, 협의 #18"이라고 적혀 있어 **이미 사용자가 결정한 사항**입니다. 다른 리스트형 엔드포인트(`weekly-summary`, `calendar`)는 이미 기간으로 범위가 정해져 있어 페이지네이션이 필요하지 않습니다.

---

## 5. 발견: OpenAPI 문서화

`TestController`(§4-①, 어차피 삭제 대상)를 빼면 나머지 9개 컨트롤러는 전 엔드포인트에 `@Tag`+`@Operation`이 일관되게 붙어 있습니다. **이미 잘 돼 있어** 고칠 것이 없습니다.

---

## 6. 지나친 작업: 하지 않을 것

| 하지 말 것 | 이유 |
|---|---|
| 모든 리스트 API에 커서 페이지네이션 선제 도입 | `SessionFeedbackController`는 이미 "페이징 없음"이 협의된 결정(§4-④). 필요 없는 곳에 규모에 비해 지나친 추상화를 넣지 않음 |
| DTO ↔ Entity 매핑 계층을 MapStruct 등으로 전면 교체 | 코드 확인 결과 컨트롤러들은 이미 DTO만 반환(엔티티 직접 노출 없음) — 문제없는 것을 "더 세련되게" 바꾸는 일은 이 프로젝트 범위 밖 |
| 운동 목록 API를 지금 설계 | §4-③ — 스쿼트 단일 운동 단계에서 불필요, 확장 시점의 일 |
| API 버저닝(`/v1/`, `/v2/`) 도입 | 캡스톤 규모에는 지나침. 필요하면 말로만 언급 |

---

## 7. 종합 추천 순서: 전부 완료

1. **`TestController` 삭제** — ✅ `2342710`
2. **`ExercisesController.completeSession` 삭제** — ✅ `23c8953`
3. **`MemberController` 이메일 경로 3개 소유권 체크** — ✅ `450df7c`
4. **`ExerciseReportController.getSessionReport` 소유권 체크 추가** — ✅ `52049d0`
5. **`ExercisesController.extractReference`에 `@PreAuthorize("hasRole('ADMIN')")` 추가** — ✅ `a2e2fd1`
6. **`GlobalExceptionHandler`에 검증 실패·캐치올 핸들러 추가** — ✅ `3cd0ba8`
7. **`@Valid` 누락 2곳 보완, gRPC 에러 처리 패턴 통일, actuator 노출 범위 재검토** — ✅ `85d6bff`(검증·gRPC), `4129200`(actuator)

항목 1~5는 전부 **접근 제어/보안 기본기**라 "CRUD를 더 채워라"가 아니라 "이미 짠 코드의 결함을 코드 리뷰로 찾아 고쳤다"는 포트폴리오 내용으로 쓸 수 있습니다. IDOR를 스스로 찾고 고친 경험은 신입 백엔드 면접에서 도움이 됩니다.

---

## 결정 로그
- 2026-07-11: 문서 최초 작성 — 분석/추천만, 무엇을 할지는 모두 사용자 확인 대기.
- 2026-07-15: 9개 항목 전부 커밋으로 반영 완료 확인(문서 점검 중 확인) — `52049d0`(IDOR), `450df7c`(MemberController 소유권), `a2e2fd1`(extractReference 권한), `23c8953`(completeSession 삭제), `4129200`(actuator 축소), `3cd0ba8`(예외 핸들러), `85d6bff`(@Valid·gRPC 에러·디버그 코드 정리), `2342710`(TestController 삭제). 문서 상태를 "분석/추천"에서 "전체 해결 완료"로 갱신.
