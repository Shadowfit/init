# 커밋별 연동 변경

커밋마다 proto, Spring(`backend/`), AI 서버(`ai-server/`), 실행 환경(Docker, DB)에서 무엇을 바꿨는지 정리했습니다. 2026년 3월부터 9월까지의 기록이며 파일 위치와 버전은 당시 기준입니다.

> 2026-12-23 갱신. 이유와 이후 변경은 [변경 이력](./ai-backend-changelog.md)에, 지금 방식은 [백엔드·AI 연동](./ai-backend-integration.md)에 있습니다.

- `+27`, `-36`은 추가하거나 삭제한 줄 수입니다. `±`는 추가와 삭제를 합친 수입니다.
- proto나 AI 서버 코드가 바뀌지 않았어도 연동 방식은 달라질 수 있습니다. 아웃박스(`993dfa1`)가 그런 경우입니다.

---

## 그룹 1: REST에서 gRPC로 전환

### 660e294 — feat: 유튜브 링크 업로드 기능 추가 (2026-04-08)
Spring이 AI 서버를 처음 호출했습니다. 당시에는 REST를 썼습니다.

- **proto**: 없음 (gRPC 도입 전)
- **Spring**:
  - `ExercisesController` 추가 — 유튜브 URL 받는 API
  - `dto/exercises/FastApiRequestDto` 추가 — AI 보낼 페이로드
  - `global/config/WebClientConfig` — `WebClient` 빈 등록
  - `service/Exercise/ExerciseAnalysisService` 추가 — `WebClient`로 AI HTTP 호출
  - `model/exercise/Exercises.java` → `Exercise.java` 로 rename
  - `repository/ExercisesRepository`, `repository/SessionRepository` 추가
- **AI**: 변경 없음
- **실행 환경**: 없음

### 0d89668 — feat: Youtube 좌표 데이터 송신 기능 추가 (2026-04-08)
AI 서버의 결과를 REST로 받았습니다.

- **proto**: 없음
- **Spring**:
  - `controller/InternalExerciseController` 추가 — AI가 호출할 내부 REST API (인증 없음)
  - `dto/exercises/PoseDataRequestDto` 추가 — AI 서버의 결과
  - `model/exercise/PoseData` 엔티티 추가
  - `repository/PoseDataRepository` 추가
  - `service/Exercise/PoseDataService` 추가
- **AI**: 변경 없음
- **실행 환경**: `mysql/data.sql` 초기 데이터 조정 (-20/+20)

컨트롤러와 DTO는 gRPC로 바꾼 뒤 `8ac8248`에서 삭제했습니다.

### d6cfc2e — config: gRPC 의존성 추가 (2026-04-13)
gRPC 라이브러리만 추가했습니다.

- **proto**: 없음
- **Spring**: `build.gradle` +26줄
  - `grpc-client-spring-boot-starter:3.1.0.RELEASE`
  - `grpc-server-spring-boot-starter:3.1.0.RELEASE`
  - `io.grpc:grpc-netty-shaded:1.62.2`, `grpc-protobuf:1.62.2`, `grpc-stub:1.62.2`
  - `com.google.protobuf:protobuf-java:3.25.1`
  - `protobuf-gradle-plugin` 설정
- **AI**: 변경 없음
- **실행 환경**: 없음

### 6ce9a43 — config: gRPC 설정 완료 (2026-04-13)
두 서버가 gRPC로 통신하는 데 필요한 설정을 마쳤습니다.

- **proto**: `backend/src/main/proto/.proto` 임시 파일 (24줄, 테스트용)
- **Spring**:
  - `global/grpc/UserGrpcService.java` 추가 — 테스트용 gRPC 서버
  - `application.yml`: `grpc.port: 6565`, `grpc.client.*` 설정 추가
  - `Dockerfile`, `.dockerignore` 보정
- **AI**: 변경 없음
- **실행 환경**: `docker-compose.yml` +1줄 (gRPC 포트 노출)

### 48bb0fc — feat: 유튜브 api gRPC버전 생성 (2026-04-13)
유튜브 분석 요청을 REST에서 gRPC로 바꿨습니다.

- **proto** (`backend/src/main/proto/`):
  - `.proto` 삭제 → `user.proto` 로 rename
  - **`exercise.proto` 추가 (34줄)** — `ExerciseService` 정의
    - `rpc startAnalysis(AnalyzeRequest) returns (AnalyzeResponse)`
    - `rpc GetFinalPoseData(SessionRequest) returns (PoseDataList)`
    - `AnalyzeRequest`: `exercise_id`, `youtube_id`, `session_id`
    - `AnalyzeResponse`: `success`
    - `PoseDataResponse`: `sessionId`, `timestampSec`, `jointCoordinates`
- **Spring**:
  - `global/grpc/GrpcConfig.java` 추가 — gRPC 채널 빈 (나중에 `7d51cf6`에서 삭제)
  - `global/grpc/UserGrpcService.java` 삭제 (-22줄)
  - `service/Exercise/ExerciseAnalysisService` 에 gRPC 호출 로직 +44줄
  - `dto/exercises/PoseDataRequestDto` -7줄 (REST용 필드 제거)
  - `application.yml` gRPC 클라이언트 주소 추가
- **AI**: 변경 없음
- **실행 환경**: 없음

### 6ac0390 — test: 유튜브 분석 요청 gRPC api 테스트 완료 (2026-04-14)
AI 서버에 테스트용 gRPC 서버를 만들었습니다. 이때부터 proto를 두 곳에서 관리했습니다.

- **proto** (`ai-server/app/proto/`):
  - **`exercise.proto` 추가 (75줄)** — Spring과 같은 내용에 다음을 추가:
    - `rpc SavePoseDataBatch (PoseDataBatchRequest) returns (PoseDataResponse)` (AI → Spring)
    - `PoseDataRequest`: `timestamp_sec`, `joint_coordinates`
    - `PoseDataBatchRequest`: `session_id`, `pose_data[]`
    - `AnalyzeRequest`의 `youtube_id` 그대로
- **AI**:
  - `app/proto/.proto` 빈 placeholder
  - `exercise_pb2.py`, `exercise_pb2_grpc.py` 생성된 코드 커밋
  - **`mock_server.py` 추가 (27줄)** — 테스트용 gRPC 서버
  - `Dockerfile` 보정 (+5/-1)
  - `requirements.txt` +3줄 (grpcio 등)
- **Spring**: 변경 없음 (953bad6에서 proto 반영)
- **실행 환경**: 없음

---

## 그룹 2: 양방향 통신

### 953bad6 — feat: spring 운동 결과 수령 api 구현 (2026-04-14)
Spring도 gRPC 서버를 실행해 AI 서버의 결과를 받기 시작했습니다.

- **proto** (양쪽 동일하게 `+93/-30`):
  - **신규 RPC**: `CompleteAnalysis(SessionCompleteRequest) returns (SessionCompleteResponse)` — AI 서버의 최종 결과 전달
  - **신규 enum**: `SessionStatus { IN_PROGRESS=0, COMPLETED=1, FAILED=2 }`
  - **`AnalyzeRequest` 필드 변경**: `youtube_id` 제거 → `reference_source(string)` 추가 (유튜브 외의 기준도 전달)
  - **`AnalyzeResponse` 필드 확장**: `success` 외에 `session_id`, `exercise_id`, `start_time(Timestamp)`, `status(SessionStatus)` 추가
  - **신규 메시지**: `SessionCompleteRequest`(session_id, total_reps, avg/max/min_sync_rate, calories_burned, difficulty_level), `SessionCompleteResponse`(session_id, status, end_time)
  - `google/protobuf/timestamp.proto` import 추가
- **Spring**:
  - **`service/Exercise/ExerciseGrpcService` 추가 (+27줄)** — AI 서버의 결과를 받는 gRPC 서버
  - `service/Exercise/SessionService` +13줄 — `completeSession` 등 메서드 추가
  - `service/Exercise/ExerciseAnalysisService` ±7
- **AI**:
  - `mock_server.py` +28/-10 — `CompleteAnalysis` 테스트 응답 추가
  - `requirements.txt` 보정
  - `Dockerfile` +1
- **실행 환경**: 없음

### 4eb153b — feat: 운동 좌표 fastapi로 보내는 api 구현 (2026-04-15)
DB에 저장한 기준 좌표를 AI 서버로 보내고 `ExtractReferenceData`를 추가했습니다.

- **proto** (양쪽 동일):
  - **신규 RPC**: `ExtractReferenceData(ExtractRequest) returns (ExtractResponse)` — 등록 단계 (관리자가 유튜브 URL → 기준 좌표 추출)
  - **`AnalyzeRequest` 필드 추가**: `repeated PoseDataRequest reference_poses = 4` — 실행 단계에서 Spring DB의 기준 좌표 리스트 전달
  - **신규 메시지**: `ExtractRequest`(exercise_id, youtube_url, extracted_poses[]), `ExtractResponse`(success, exercise_id, extracted_poses[])
- **Spring**:
  - **`model/exercise/ExerciseReference` 엔티티 추가 (+25줄)** — 기준 좌표 저장
  - **`repository/ExerciseReferenceRepository` 추가 (+10줄)**
  - `controller/ExercisesController` +31줄 — 등록 API 등
  - `service/Exercise/ExerciseAnalysisService` +87/-… — `extractReferencePoses` 추가, `sendAnalysisRequestToFastApi`에서 DB의 기준 좌표를 함께 전송
  - `service/Exercise/ExerciseGrpcService` +50/-… — `extractReferenceData` 결과를 받아 DB에 저장
  - `service/Exercise/PoseDataService` +31줄 — `saveReferencePoses`
  - `service/Exercise/SessionService` +4
- **AI**:
  - `app/proto/exercise.proto` Spring과 같게 변경
  - `app/proto/exercise_pb2.py`, `exercise_pb2_grpc.py` 코드 생성물
  - `mock_server.py` +64/-? — 추출·시작 요청의 테스트 응답 추가
- **실행 환경**:
  - `docker-compose.yml` +1
  - **`mysql/schema.sql` +11** — `exercise_references` 테이블 컬럼 추가

---

## 그룹 3: 운동 종료

### ea1c636 — feat: 운동 종료 기능 변경 (2026-04-17)
사용자가 운동을 끝낼 때 쓰는 RPC를 추가했습니다.

- **proto** (Spring `+13`, AI도 동일 변경):
  - **신규 RPC**: `StopAnalysis(StopRequest) returns (StopResponse)`
  - **신규 메시지**: `StopRequest`(session_id), `StopResponse`(success, message, session_id)
- **Spring**:
  - `controller/ExercisesController` +35줄 — 종료 API
  - DTO 폴더 재배치: `dto/exercises/ExercisesRequestDto.java` → `dto/exercises/session/ExercisesRequestDto.java`, `ExercisesResponseDto` 동일
  - **신규 DTO**: `dto/exercises/session/SessionUpdateRequestDto` (+17줄), `SessionUpdateResponseDto` (+18줄)
  - `service/Exercise/ExerciseAnalysisService` +109/-? — `stopAnalysis` 메서드
  - `service/Exercise/ExerciseGrpcService` +9
- **AI**:
  - `mock_server.py` +103/-? — 종료·완료 요청의 테스트 응답 추가
  - `exercise_pb2.py`, `exercise_pb2_grpc.py` 재생성
- **실행 환경**: 없음

### 2dd55e0 — chore: 운동분석 서비스로직+컨트롤러 수정 (2026-04-27)
proto 주석과 초기 데이터를 정리했습니다.

- **proto** (`ai-server/app/proto/exercise.proto`):
  - 주석 변경: 사용자가 운동을 중단했을 때의 설명 추가
  - 구분용 주석 삭제
- **Spring**:
  - `controller/ExercisesController` ±37
  - `service/Exercise/ExerciseAnalysisService` ±27
  - `service/Exercise/SessionService` -27 (다른 서비스로 기능 이동)
  - `dto/exercises/VideoRequestDto` -4
  - `model/member/Member`, `SelectedPersona` 마이너 조정
  - `application.yml` ±2
- **AI**: proto만
- **실행 환경**:
  - `mysql/data.sql` ±87 — 초기 데이터 정리
  - `mysql/schema.sql` ±12

---

## 그룹 4: 인증 (gRPC 토큰)

### c52f677 — feat: gRPC 토큰 검증 추가 (2026-04-27)
두 서버가 같은 토큰을 쓰는 인증을 추가했습니다.

- **proto**: 없음
- **Spring**:
  - **`global/config/InternalAuthInterceptor` 추가 (+40줄)** — `ServerInterceptor` 구현, `Authorization: Bearer {token}` 헤더 검증, 불일치 시 `Status.UNAUTHENTICATED.withDescription("유효하지 않은 토큰")`
  - `service/Exercise/ExerciseAnalysisService` +39/-… — client 측에서 매 호출 metadata에 토큰 첨부
  - `controller/ExercisesController` ±5
  - `service/Exercise/ExerciseGrpcService` ±3
  - `application.yml`: `internal.api.token: ${INTERNAL_API_TOKEN}`
  - `dto/onboarding/OnboardingDto`, `OnboardingRequestDto` 마이너 조정
  - `model/exercise/Exercise`, `model/member/Member` 마이너 조정
  - `service/Member/OnboardingService` ±2
- **AI**: 변경 없음 (AI 서버의 인증은 e8e1b65, 1a50c14에서 추가)
- **실행 환경**:
  - `docker-compose.yml` ±7 — `INTERNAL_API_TOKEN` 환경변수 양쪽 컨테이너에 주입
  - `mysql/data.sql` ±17, `schema.sql` ±4

---

## 그룹 5: 실시간 데이터 (중간 저장)

### f172933 — feat: 운동 중간 저장 로직 추가 (2026-04-27)
좌표와 함께 분석 결과를 저장했습니다.

- **proto** (Spring, +2줄):
  - **`PoseDataRequest`에 필드 추가**: `double sync_rate = 3`, `string feedback_message = 4`
  - (AI 서버 proto는 2dd55e0에서 반영)
- **Spring**:
  - `service/Exercise/PoseDataService` +72/-… — 여러 좌표와 분석 결과를 묶어 저장
  - `service/Exercise/ExerciseGrpcService` ±19 — 새 필드 처리
  - `controller/ExercisesController` ±4
- **AI**: 없음 (proto는 2dd55e0에서 반영)
- **실행 환경**: 없음

---

## 그룹 6: 실제 AI 서버 연결

### e8e1b65 — Add AI server gRPC integration flow (2026-04-28)
AI 서버에 실제 gRPC 서버를 추가했습니다.

- **proto**: 없음
- **Spring**: `service/Exercise/ExerciseAnalysisService` ±5
- **AI** (전부 추가):
  - `app/grpc/__init__.py` (+1)
  - **`app/grpc/exercise_servicer.py` (+85)** — gRPC 요청 처리
  - **`app/grpc/server.py` (+72)** — `grpc.server` 구동
  - **`app/grpc/auth_interceptor.py` (+26)** — Spring과 대칭 인증 (나중에 4a0f456에서 server.py로 흡수)
  - **`app/grpc/spring_client.py` (+61)** — 결과 전송
  - **`app/grpc/session_registry.py` (+71)** — 세션 메모리 저장 (나중에 4a0f456에서 삭제)
  - **`app/services/pose_analysis_engine.py` (+320)** — 분석 엔진 (나중에 4a0f456에서 삭제)
  - `app/config.py` +39 — gRPC/토큰/Spring URL 설정
  - `app/main.py` ±8
  - `docs/grpc_ai_server_design.md` (+298) — AI 서버 설계 문서
- **실행 환경**: 없음

### 1a50c14 — feat: AI 서버 mock 제거하고 실제 gRPC 통합으로 전환 (2026-05-16)
테스트용 서버를 지우고 실제 분석을 연결했습니다.

- **proto**: 없음
- **Spring**: 없음
- **AI**:
  - **`mock_server.py` 삭제 (-124줄)**
  - `app/grpc/exercise_servicer.py` (+164) — `StartAnalysis`/`StopAnalysis` 실제 구현 (SessionState 생성/제거, 백그라운드 스레드로 `_send_complete_analysis`)
  - `app/grpc/server.py` (+70) — 인증, 포트, 서버 실행
  - **`app/grpc/session_state.py` 추가 (+95줄)** — `SessionState` 클래스, thread-safe dict
  - `app/grpc/spring_client.py` (+83) — `report_pose_data_batch`, `report_complete_analysis`
  - `app/api/APIs/pose.py` +121 — 분석기 진입점 정리
  - `app/core/squat_analyzer.py` +115 — 실시간 스트리밍 분석기 보강
  - `app/config.py` +9
  - `app/main.py` +16
  - `app/models/pose.py` +11
  - `Dockerfile` ±9
- **실행 환경**: 없음

### 4a0f456 — fix: AI 서버 gRPC 통합 복원 및 충돌 잔재 제거 (2026-05-16)
`e8e1b65`와 `1a50c14`를 병합하면서 겹친 코드를 정리했습니다.

- **proto**: 없음
- **Spring**: 없음
- **AI**:
  - **`app/grpc/session_registry.py` 삭제 (-71)** — `session_state.py`와 중복
  - **`app/services/pose_analysis_engine.py` 삭제 (-320)** — `core/squat_analyzer.py`와 중복
  - `app/grpc/auth_interceptor.py` 삭제 (-26) — `server.py` 내부로 흡수
  - `app/grpc/exercise_servicer.py` +126 — 통합·정리
  - `app/grpc/server.py` +58 — `AuthInterceptor`를 클래스로 인라인
  - `app/grpc/spring_client.py` +63
  - `app/main.py` +16
  - `app/config.py` +9
- **실행 환경**: 없음

### 94acf6d — chore: ai-server/app/grpc 패키지 docstring 복원 (2026-05-16)
- **AI**: `app/grpc/__init__.py` +1줄 (docstring 한 줄). 통신 방식은 그대로입니다.

### b568706 — chore: AI 서버 루트 로거를 INFO 로 설정 (2026-05-16)
- **AI**: `app/main.py` +4줄 (루트 로거 INFO). 통신 방식은 그대로입니다.

---

## 그룹 7: 남은 코드 정리

### 7d51cf6 — refactor: 사용처 없는 GrpcConfig 삭제 (2026-05-16)
`grpc-spring-boot-starter`가 채널을 자동으로 등록해 직접 만든 설정을 지웠습니다.

- **Spring**: `global/grpc/GrpcConfig.java` -22줄 삭제
- **AI**: 없음
- **실행 환경**: 없음

### 8ac8248 — fix: gRPC StopAnalysis 세션 ID long 손실 + 응답 DTO 정수 타입 일관성 (2026-05-17)
세션 ID의 자료형을 proto와 맞추고 REST 코드를 지웠습니다.

- **proto**: 없음
- **Spring** (총 -68/+7):
  - `service/Exercise/ExerciseAnalysisService.stopAnalysis`:
    ```diff
    - .setSessionId(sessionId.intValue())
    + .setSessionId(sessionId)
    ```
    (`Long`을 `int`로 바꾸면서 값이 달라질 수 있는 문제 수정)
  - `dto/exercises/session/ExercisesResponseDto` ±4 — `sessionId`/`exerciseId` 타입 `Long`으로 통일
  - `dto/exercises/session/SessionUpdateResponseDto` ±2 — 동일
  - `controller/ExercisesController` ±6 — 타입 일치 보정
  - **`controller/InternalExerciseController` 삭제 (-36줄)** — gRPC로 바꾼 뒤 호출하는 코드가 없음
  - **`dto/exercises/PoseDataRequestDto` 삭제 (-25줄)** — `PoseDataService`와 맞지 않아 컴파일되지 않던 코드
- **AI**: 없음
- **실행 환경**: 없음

---

## 그룹 8: 재시도와 보안

### c7657f1 — refactor: AI 서버 동시성·콜백 신뢰성 강화 (P1 Phase A) (2026-05-17)
완료 결과 재시도를 추가하고, 스레드 충돌을 고치고, AI 서버를 외부에서 접근하지 못하게 했습니다.

- **proto**: 없음
- **Spring**: 없음
- **AI**:
  - `app/api/APIs/pose.py` ±9 — 핸들러 `async def` → `def` 로 전환 (MediaPipe가 이벤트 루프를 막지 않도록 스레드풀에서 실행)
  - `app/core/mediapipe_detector.py` ±14 — `PoseDetector` Singleton → `threading.local` 인스턴스 (스레드마다 따로 사용)
  - **`app/grpc/spring_client.py` ±64** — `report_complete_analysis` 에 재시도 추가:
    - `_COMPLETE_MAX_ATTEMPTS = 3`
    - `_COMPLETE_BACKOFF_SECONDS = (1.0, 3.0)`
    - 1회 실패 후 1초 sleep, 2회 실패 후 3초 sleep, 3회 실패 시 ERROR 로그만 남기고 포기
- **실행 환경**:
  - **`docker-compose.yml` ±9** — `shadowfit-ai`의 8000/8585 포트를 `ports` → `expose` 로 변경
    ```diff
    -    ports:
    -      - "8000:8000"
    -      - "8585:8585"
    +    expose:
    +      - "8000"
    +      - "8585"
    ```

### 143a2e4 — feat: PUT /exercises/sessions/{id}/stop 추가 + /complete 디프리케이트 (2026-05-17)
앱이 계산한 통계를 받지 않고 AI 서버의 결과만 쓰도록 했습니다. `/stop`은 이후 `PATCH /sessions/{id}/end`로 바뀌었습니다.

- **proto**: 없음
- **Spring** (`controller/ExercisesController` +29/-4):
  - **새 API**: `PUT /exercises/sessions/{sessionId}/stop` — `analysisService.stopAnalysis(sessionId)` 호출 후 `202 Accepted`
  - **기존 API** `PUT /exercises/sessions/{sessionId}/complete` 에 `@Deprecated` 부착 + Swagger description에 "사용 자제" 명시
  - 흐름:
    ```
    프론트 → Spring /stop
           → gRPC StopAnalysis
           → AI 분석기 종료
           → gRPC CompleteAnalysis
           → Spring SessionService.completeSession
           → DB Session.status = COMPLETED
    ```
- **AI**: 없음
- **실행 환경**: 없음

---

## 그룹 9: 전달 방식과 장애 처리 (2026-05-25 ~ 09-23)

파일별 줄 수는 [월별 작업 기록](./ai-backend-monthly-log.md)에 있습니다.

### baffa48 — 피드백 전송을 gRPC로 통일 (2026-05-25)

| 구분 | 변경 |
|---|---|
| **proto** | `ReportFeedbackBatch` 추가 |
| **Spring** | `ExerciseGrpcService.reportFeedbackBatch`가 받아 `FeedbackLogService`에서 저장. REST API 삭제 |
| **AI** | proto만 반영. 전송 코드는 이후 추가(#193) |

### 0c47598 · 215d49a — 데드라인과 서킷브레이커 (2026-07-11)

| 구분 | 변경 |
|---|---|
| **proto** | 없음 |
| **Spring** | 모든 호출에 `withDeadlineAfter` 적용, Resilience4j `aiServer` 서킷브레이커 추가, `application.yml` 설정 |
| **AI** | 없음 |
| **실행 환경** | `build.gradle` +1 |

AI 서버가 멈추지 않고 느려지기만 한 경우도 실패로 처리합니다.

### aaf576a · bfa4d50 — 요청 ID 전달 (2026-07-28)

| 구분 | 변경 |
|---|---|
| **proto** | 없음. gRPC 메타데이터에 `x-request-id` 추가 |
| **Spring** | `observability/`에 클래스 6개(`CorrelationIds` 180줄 포함), `AsyncConfig` 추가. 서비스 2개 수정 |
| **AI** | `grpc/correlation.py` 추가, `server.py`·`spring_client.py`·`main.py` 수정, 테스트 118줄 |
| **실행 환경** | `logback-spring.xml`에 `%X{cid}` 추가 |

두 서버가 쓰는 메타데이터 이름이 다르면 기능은 동작하지만 로그가 연결되지 않습니다. proto 검사로는 찾을 수 없습니다.

### cb26e4a · 993dfa1 · eebf852 — 아웃박스 (2026-07-29)

| 구분 | 변경 |
|---|---|
| **proto** | 없음 |
| **Spring** | `model/outbox/` 4개, `repository/outbox/`, `OutboxPublisher`(213줄) 추가. `stopAnalysis`가 gRPC를 직접 호출하지 않음 |
| **AI** | 없음. 같은 `StopAnalysis`가 두 번 와도 처리해야 함 |
| **실행 환경** | `outbox_events` 테이블 추가 |

한 번만 보내던 종료 요청을 최대 10번 다시 보냅니다. 모두 실패하면 `FAILED`로 남습니다.

### 084fac7 · c98d405 — 세션 복구 (2026-07-31)

| 구분 | 변경 |
|---|---|
| **proto** | `ReattachAnalysis` 추가 |
| **Spring** | `SessionController` API, `ReattachSessionResponseDto`, `ExerciseAnalysisService.reattachSession` 추가. `Session`·`PoseData`·`ErrorCode` 수정 |
| **AI** | `exercise_servicer.py`(+81), `session_state.py`(+39), 테스트 142줄 |

`StartAnalysis`는 세션을 새로 만들고 `ReattachAnalysis`는 있는 세션을 유지합니다. 처리 방식이 반대라 RPC를 나눴습니다.

### e28bc65 · 025a014 · d440cae — 타임아웃과 종료가 겹칠 때 (2026-08-03)

| 구분 | 변경 |
|---|---|
| **proto** | 없음 |
| **Spring** | 타임아웃된 세션도 AI 서버에 알림(#98), 종료 요청 중복 저장 방지(#100), 이어하기와 타임아웃이 겹치는 테스트 추가 |
| **AI** | 없음 |

### 스쿼트 횟수 판정 통일 (2026-09-17)

| 구분 | 변경 |
|---|---|
| **proto · Spring** | 없음 |
| **AI** | 실시간 분석, 영상 분석, 기준 영상 추출에 `SquatCounter`를 함께 사용. 촬영 시각과 화면 비율을 받고, 사람을 놓치면 세던 동작을 처음부터 다시 판단 |

검증하지 않은 `quality_score`는 `null`로 보냅니다([근거와 한계](../decisions/squat-repetition-counting.md)).

### 전방 런지 (2026-09-17)

| 구분 | 변경 |
|---|---|
| **proto** | 없음 |
| **Spring** | 횟수만 세는 종목은 기준 영상 없이 시작. 점수는 NULL로 저장. 리포트에 `scoreAvailable` 추가 |
| **AI** | 종목 2 추가. 발 이동과 양 무릎 각도, 원위치 복귀를 확인하고 좌우 횟수를 응답 |
| **DB** | V22에서 런지 활성화, `repetition_only` 추가, 좌표 점수에 NULL 허용. 이후 V28로 번호 변경 |

근거와 한계는 [런지 횟수 측정](../decisions/lunge-repetition-counting.md)에 있습니다.

### 종목 코드와 세트 목표 (2026-09-22)

| 구분 | 변경 |
|---|---|
| **proto** | `AnalyzeRequest`에 `exercise_code(7)`·`target_reps_per_set(8)`·`target_sets(9)`, `ReattachRequest`에 `exercise_code(8)`·`target_reps_per_set(9)`·`target_sets(10)`, `ExtractRequest`에 `exercise_code(4)` 추가 |
| **Spring** | `ExerciseAnalysisService.SessionTargets.of(session)`에서 NULL을 빈 문자열이나 0으로 변환. 시작과 이어하기가 같은 값을 사용 |
| **AI** | `exercise_pb2.py`만 다시 생성. 아직 값을 쓰지 않음 |

먼저 적용한 변경은 #785(V25 `exercises.code`), #786(V26 세션 목표와 세트)입니다. 설계는 [런지와 세트](../decisions/lunge-and-set-backend.md) §4에 있습니다.

### #759 — 아웃박스 예외도 재시도 횟수에 포함 (2026-09-23)

| 구분 | 변경 |
|---|---|
| **proto · AI** | 없음 |
| **Spring** | `AbstractOutboxPublisher.dispatchOne`에서 전송 중 발생한 예외를 재시도로 처리. `OutboxPublisherFailureInjectionTest`, `WeeklyReportLlmOutboxIntegrationTest` 수정 |

DB에 결과를 저장하다 난 예외는 예전처럼 잠금 시간이 지난 뒤 다시 처리합니다([설계](../decisions/outbox-reliable-messaging.md) §4-3-1).

10월 이후의 변경은 [변경 이력](./ai-backend-changelog.md) §6·§7에 있습니다.

### 21dcc2b3 · 50542428 — gRPC를 HTTP로 교체 (2026-12-30)

- **Spring**: `ExerciseGrpcService` → `AiCallbackController`(`/internal/ai/*`)와 `AiCallbackService`. 채널 풀의 gRPC 스텁 → `HttpAiStub`(ai-nginx + `X-AI-Worker`). `global/rpc/`에 상태 코드·내부 토큰 필터·콜백 스레드 풀. gRPC 인터셉터와 의존성 삭제.
- **AI 서버**: `app/grpc/server.py` 삭제. `app/grpc/transport.py`(보내기)와 `app/api/endpoints/internal_analysis.py`(받기) 추가. 이미지에 `httpx`를 남김.
- **공통**: `proto/exercise.proto`의 `service` 정의 삭제. compose의 gRPC 포트 삭제, Caddy가 `/internal`을 차단.

---

## 그 밖의 변경

### 0fe056e — fix: MySQL 클라이언트 charset 을 utf8mb4 로 강제 (2026-05-16)
- **실행 환경**: `mysql/my.cnf` +8줄 (`[client] default-character-set=utf8mb4` 등), `docker-compose.yml` +1줄.
- 통신 방식은 그대로이며 한글 `feedback_message`가 깨지지 않습니다.

### 8e3fdf1 — chore: mysql/*.cnf 줄바꿈을 LF 로 강제 (2026-05-16)
- **실행 환경**: `.gitattributes` +1줄. Windows 줄바꿈(CRLF) 때문에 MySQL이 `.cnf`를 읽지 않던 문제를 고쳤습니다.

---

## 부록: RPC 변화

| 시점 | 커밋 | 추가된/변경된 RPC | 비고 |
|------|------|----------------|------|
| 2026-04-13 | 48bb0fc | `startAnalysis`, `GetFinalPoseData` | Spring에 처음 정의 |
| 2026-04-14 | 6ac0390 | AI 서버에 반영, `SavePoseDataBatch` 추가 | AI 서버에 proto 추가 |
| 2026-04-14 | 953bad6 | + `CompleteAnalysis`, `SessionStatus` enum, `AnalyzeRequest`에 `reference_source`, `AnalyzeResponse` 필드 추가 | AI 서버의 결과 전송 |
| 2026-04-15 | 4eb153b | + `ExtractReferenceData`, `AnalyzeRequest.reference_poses[]` | 기준 좌표 전달 |
| 2026-04-17 | ea1c636 | + `StopAnalysis`(`StopRequest`/`StopResponse`) | 운동 종료 |
| 2026-04-27 | f172933 | `PoseDataRequest`에 `sync_rate`, `feedback_message` | 운동 중 결과 저장 |
| 2026-04-27 | 2dd55e0 | AI 서버에 반영, 주석 정리 | 양쪽 proto를 맞춤 |
| 2026-05-25 | baffa48 | + `ReportFeedbackBatch` | AI 서버의 전송 코드는 이후 추가(#193) |
| 2026-07-31 | 084fac7 | + `ReattachAnalysis` | AI 서버에서 사라진 세션 복구 |
| 2026-08-01 | d4cfca7 | `is_correct` 제거 | 회차를 대표하는 프레임을 가장 깊은 지점으로 변경 |
| 2026-08-07 | e027889 | 달라진 정의 2건 수정 | 병합한 뒤 테스트에서 발견 |
| 2026-09-22 | — | 종목 코드, 세트 목표 필드 | AI 서버는 아직 쓰지 않음 |
| 2026-10-21 | — | + `SaveRejectedAttempt` | 횟수로 인정하지 않은 시도 저장 |

`GetFinalPoseData`는 이후 삭제했습니다. 지금 있는 RPC 8개는 [백엔드·AI 연동](./ai-backend-integration.md) §3에 있습니다. 구현하지 않고 정의만 있던 `UserService`는 2026-08-12에 삭제했습니다(#133).

---

## 부록: Spring 파일의 변화

2026-09-23 기준입니다.

| 파일 | 추가 | 마지막 주요 변경 | 상태 |
|---|---|---|---|
| `controller/ExercisesController` | 660e294 | 143a2e4 | 사용 |
| `controller/InternalExerciseController` | 0d89668 | — | 8ac8248에서 삭제 |
| `dto/exercises/FastApiRequestDto` | 660e294 | — | gRPC로 바꾼 뒤 쓰지 않음 |
| `dto/exercises/PoseDataRequestDto` | 0d89668 | 8ac8248 | 삭제 후 다시 추가됐다가 #710에서 삭제 |
| `dto/exercises/session/SessionUpdateRequestDto` | ea1c636 | — | `/complete`에서 사용하던 DTO |
| `dto/exercises/session/SessionUpdateResponseDto` | ea1c636 | 8ac8248 | ID 형식을 `Long`으로 통일 |
| `dto/exercises/session/ExercisesResponseDto` | 660e294 | 8ac8248 | ID 형식을 `Long`으로 통일 |
| `service/Exercise/ExerciseAnalysisService` | 660e294 | 084fac7 | gRPC 클라이언트 |
| `service/Exercise/ExerciseGrpcService` | 953bad6 | f172933 | gRPC 서버 |
| `service/Exercise/PoseDataService` | 0d89668 | f172933 | 좌표 저장 |
| `service/Exercise/SessionService` | (기존) | 143a2e4 | 세션 상태 관리 |
| `global/grpc/GrpcConfig` | 48bb0fc | — | 7d51cf6에서 삭제 |
| `global/grpc/UserGrpcService` | 6ce9a43 | — | 48bb0fc에서 삭제 |
| `global/config/InternalAuthInterceptor` | c52f677 | — | gRPC 인증 |
| `global/config/WebClientConfig` | 660e294 | — | gRPC로 바꾼 뒤 쓰지 않음 |
| `service/Exercise/OutboxPublisher` | 993dfa1 | #759 | `StopAnalysis` 전송 |
| `model/outbox/OutboxEvent`·`EventType`·`Status`·`DispatchOutcome` | cb26e4a, 993dfa1 | eebf852 | 보낼 요청과 상태 |
| `repository/outbox/OutboxEventRepository` | cb26e4a | eebf852 | 사용 |
| `global/observability/CorrelationIds` | aaf576a | bfa4d50 | `x-request-id` 관리 |
| `global/observability/GrpcCorrelation{Client,Server}Interceptor` | aaf576a | — | gRPC 요청 ID 전달 |
| `global/observability/CorrelationIdFilter` | aaf576a | — | HTTP `X-Request-Id` 처리 |
| `global/observability/SessionMetrics` | aaf576a | 993dfa1, 569d773 | 지표 |
| `global/config/AsyncConfig` | aaf576a | — | `@Async`에 요청 ID 전달 |
| `controller/SessionController` | 084fac7 | — | 세션 종료와 이어하기 |
| `dto/.../ReattachSessionResponseDto` | 084fac7 | — | 이어하기 응답 |
| `proto/user.proto` | (초기) | — | 2026-08-12 삭제(#133) |

## 부록: AI 서버 파일의 변화

| 파일 | 추가 | 마지막 주요 변경 | 상태 |
|---|---|---|---|
| `app/proto/exercise.proto` | 6ac0390 | 2dd55e0 | 2026-09-11 루트 `proto/`로 통합 |
| `mock_server.py` | 6ac0390 | ea1c636 | 1a50c14에서 삭제 |
| `app/grpc/__init__.py` | e8e1b65 | 94acf6d | 사용 |
| `app/grpc/exercise_servicer.py` | e8e1b65 | 4a0f456, 084fac7 | gRPC 요청 처리 |
| `app/grpc/server.py` | e8e1b65 | 4a0f456 | 서버 실행과 인증 |
| `app/grpc/auth_interceptor.py` | e8e1b65 | — | 4a0f456에서 `server.py`로 통합 |
| `app/grpc/spring_client.py` | e8e1b65 | c7657f1, aaf576a | Spring으로 결과 전송 |
| `app/grpc/session_registry.py` | e8e1b65 | — | 4a0f456에서 삭제 |
| `app/grpc/session_state.py` | 1a50c14 | 084fac7 | 메모리의 세션 상태 |
| `app/grpc/correlation.py` | aaf576a | bfa4d50 | 요청 ID 전달 |
| `app/services/pose_analysis_engine.py` | e8e1b65 | — | 4a0f456에서 삭제 |
| `app/core/squat_analyzer.py` | 2b6b11c | 1a50c14 | 스쿼트 분석 |
| `app/core/mediapipe_detector.py` | (초기) | c7657f1 | 기준 영상 추출에 사용 |
| `app/api/APIs/pose.py` | (초기) | c7657f1 | 2026-12-20 삭제. 지금은 `pose_frames.py` 사용 |
| `app/config.py` | (초기) | e8e1b65, 1a50c14 | 설정 |
| `app/main.py` | (초기) | b568706, aaf576a | 서버 시작과 로그 |
| `exercise_pb2.py`·`exercise_pb2_grpc.py` | (초기) | 084fac7 | proto에서 생성한 코드. 루트 `ai-server/`에 있음 |

2026년 8월에는 생성된 코드가 `ai-server/`와 `ai-server/app/proto/`에 모두 있었고 실제로는 `ai-server/`의 코드를 썼습니다. 다른 쪽만 다시 생성하면 바뀐 내용이 적용되지 않을 수 있어 지금은 `ai-server/`에만 둡니다.
