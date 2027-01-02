# 백엔드·AI 연동 월별 작업 기록

월별로 어떤 파일을 바꿨는지 정리했습니다. 파일 위치, 버전, 줄 수는 당시 기준이며 삭제한 파일도 나옵니다.

> 2026-12-23 갱신. 지금 방식은 [백엔드·AI 연동](./ai-backend-integration.md), 바꾼 이유는 [변경 이력](./ai-backend-changelog.md), 기능별 변경은 [커밋별 변경](./ai-backend-commit-details.md)에 있습니다.

- **Spring**: `backend/`
- **AI 서버**: `ai-server/`
- **공통**: proto, DB 스키마와 초기 데이터, Docker 설정
- 3~5월은 대부분의 커밋을 담았고, 6월부터는 두 서버의 통신이나 실패 처리에 영향을 준 커밋만 담았습니다.
- 11월 이후의 변경은 [변경 이력](./ai-backend-changelog.md) §7에 있습니다.

---

## 2026-03 — AI 서버 분리

영상과 자세 분석을 별도 서버로 나눴습니다. 통신 방식은 아직 정하지 않았습니다.

### 596b4ad (03-30) — MediaPipe + DTW를 Python FastAPI 마이크로서비스로 분리

**AI 서버** — `ai-server/` 추가
- `ai-server/app/main.py` — FastAPI 진입점
- `ai-server/app/api/endpoints/sync.py` — DTW 싱크 분석 API
- `ai-server/app/core/dtw_calculator.py` — DTW 계산기
- `ai-server/app/core/video_processor.py` — OpenCV 영상 처리
- `ai-server/app/models/sync.py`, `models/video.py` — Pydantic 스키마
- `ai-server/requirements.txt` — `mediapipe`, `opencv-python-headless`, `fastapi`, `dtaidistance`

### 80e9974 (03-31) — 피그마 UI 구현

**Spring**
- `application.yml` 설정 일부

**공통**
- `docker-compose.yml` 설정 일부

통신 방식에는 영향이 없습니다.

---

## 2026-04 — REST에서 gRPC로 전환

REST로 먼저 연결한 뒤 gRPC로 바꿨습니다. 결과 전송, 인증, 운동 중 저장도 이달에 추가했습니다.

### 04-02 ~ 04-08 — 백엔드 구성

모두 백엔드 작업입니다. AI 서버는 바꾸지 않았습니다.

| 커밋 | Spring | AI 서버 | 공통 |
|------|----------|-----------|------|
| eccab13 (04-02) | `backend/` 41개 파일 신규 — 별도 저장소에서 옮김. JWT, Security, 회원 기능 포함 | (없음) | (없음) |
| 74b18c4 (04-02) | `backend/build.gradle` 의존성 정리 | (없음) | `.env.example` 수정 |
| 23293f8 (04-02) | (없음) | (없음) | `mysql/schema.sql` DB docs 기준 재정의 |
| 7b9e1e9 / bbea216 (04-06) | `global/util/YoutubeValidator.java` 유튜브 URL 검증 유틸 | (없음) | (없음) |
| fec384f (04-07) | `global/config/WebClientConfig.java` 추가 — AI 서버를 REST로 호출할 클라이언트 | (없음) | (없음) |
| 6070f3c (04-07) | `model/exercise/Session.java` 추가 — 운동 세션 | (없음) | (없음) |
| f5e54d2 (04-07) | `dto/exercises/...` Exercise DTO 세트 | (없음) | (없음) |

### 04-08 — REST로 연결

#### 660e294 (04-08) — feat: 유튜브 링크 업로드

**Spring**
- `controller/ExercisesController.java` — 첫 API
- `dto/exercises/FastApiRequestDto.java` — AI에 보낼 페이로드
- `service/Exercise/ExerciseAnalysisService.java` — Spring에서 AI 서버를 처음 호출(WebClient)
- `model/exercise/Exercises.java` → `Exercise.java` 이름 변경

Spring에서 AI 서버로 요청을 보낼 수 있게 됐습니다.

#### 0d89668 (04-08) — feat: Youtube 좌표 데이터 송신

**Spring**
- `controller/InternalExerciseController.java` — AI 서버의 결과를 받는 REST API(인증 없음)
- `dto/exercises/PoseDataRequestDto.java` — 요청 형식
- `model/exercise/PoseData.java` + `repository/PoseDataRepository.java` 추가
- `service/Exercise/PoseDataService.java` — 결과 저장

**AI 서버**
- (없음 — 호출하는 코드는 이후 추가)

이 컨트롤러는 여러 번 삭제하고 복원한 끝에 5월 17일에 완전히 삭제했습니다.

### 04-09 — 스쿼트 분석

#### 2b6b11c (04-09) — 스쿼트 분석 로직 & 실시간 데모

**AI 서버**
- `app/core/squat_analyzer.py`, `dtw_calculator.py`, `reference_builder.py`, `video_processor.py` 수정
- `scripts/live_squat_demo.py`, `record_demo_video.py` 데모/녹화 스크립트

#### ef2e8e6 (04-09 직전) — 스쿼트 데모 영상

**AI 서버**
- `ai-server/app/core/pose_filter.py` 추가 (+121)
- `ai-server/reference_data/squat_*.json` 기준 좌표
- `ai-server/scripts/annotate_squat_video.py` 추가

### 04-13 — gRPC 도입

| 커밋 | Spring | AI 서버 | 공통 |
|------|----------|-----------|------|
| 54872a9 → afbf2ac → 6abc3f5 → aa03cda → aa25c4b | `.gradle/`, `.idea/` 추적 정리 | (없음) | `.gitignore`, `frontend/` 추적 정리  |
| **d6cfc2e** (04-13) | `backend/build.gradle` — gRPC 의존성 추가: `grpc-{client,server}-spring-boot-starter:3.1.0`, `io.grpc:* 1.62.2`, `protobuf-java 3.25.1`, `protobuf-gradle-plugin` | (없음) | (없음) |
| **6ce9a43** (04-13) | `application.yml` (`grpc.port: 6565`), `Dockerfile`, `global/grpc/UserGrpcService.java` 테스트용 서비스, `backend/src/main/proto/.proto` | (없음) | `docker-compose.yml` gRPC 포트 추가 |
| **48bb0fc** (04-13) | `global/grpc/GrpcConfig.java` 추가, `global/grpc/UserGrpcService.java` 삭제, `service/Exercise/ExerciseAnalysisService.java` ±44 — 운동 분석 RPC: `startAnalysis`, `GetFinalPoseData` | (없음) | `backend/src/main/proto/exercise.proto` 추가 (`.proto`는 `user.proto`로 이름 변경) |
| a1393f0 (04-13) | `service/Exercise/ExerciseGrpcService.java` 추가, `PoseDataService.java` ±22 | (없음) | `exercise.proto` ±20 — 양방향 통신 테스트 |

이때까지 proto는 Spring에만 있었습니다.

### 04-14 — AI 서버에 gRPC 추가

#### 54665b4 (04-14) — proto 주석 수정

**공통**
- `backend/src/main/proto/exercise.proto` ±65 (주석만)

#### 6ac0390 (04-14) — AI 서버에서 gRPC 요청 받기

**AI 서버** — 테스트용 서버
- `ai-server/app/proto/exercise.proto` 추가(75줄) — Spring과 같은 파일을 복사
- `ai-server/app/proto/exercise_pb2*.py` 생성 코드
- `ai-server/mock_server.py` 추가(+27)

**공통**
- proto를 두 곳에서 관리

#### efb062d (04-14) — SessionService 분리

**Spring**
- `service/Exercise/SessionService.java` 분리(+? -77) — 세션 기능을 별도 서비스로 분리

#### 953bad6 (04-14) — 결과 전송 RPC

**Spring**
- `service/Exercise/ExerciseGrpcService.java` ±27

**AI 서버**
- `ai-server/mock_server.py` ±28

**공통**
- 두 서버의 `exercise.proto` ±93/-30 — `CompleteAnalysis`, `SavePoseDataBatch`. `SessionStatus` enum, `AnalyzeRequest`에 `reference_source`, `AnalyzeResponse` 4 필드 확장

### 04-15 — 기준 좌표 전달

#### 4eb153b (04-15) — feat: 운동 좌표 fastapi로 보내는 api 구현

**Spring**
- `model/exercise/ExerciseReference.java` 추가 — 기준 좌표 엔티티
- `repository/ExerciseReferenceRepository.java` 추가
- `service/Exercise/ExerciseAnalysisService.java` +87 — `extractReferencePoses`, `sendAnalysisRequestToFastApi`에서 DB의 기준 좌표를 함께 전송
- `service/Exercise/ExerciseGrpcService.java` +50 — 추출 결과 받기
- `service/Exercise/PoseDataService.java` +31 — `saveReferencePoses`
- `controller/ExercisesController.java` +31

**AI 서버**
- `ai-server/mock_server.py` ±64 — 추출과 시작 요청 처리

**공통**
- 두 서버의 `exercise.proto`: `ExtractReferenceData` RPC 추가, `AnalyzeRequest.reference_poses[]` 추가, `ExtractRequest/Response` 메시지 추가
- `mysql/schema.sql` — `exercise_references` 테이블 컬럼

### 04-16 — 운동 시작 테스트

#### aae77bb (04-16) — 운동 세션 시작 API 통합 테스트 통과

**Spring**
- `controller/ExercisesController.java` ±59
- `model/exercise/ExerciseReference.java` ±5
- `application.yml`, `build.gradle`

**공통**
- `docker-compose.yml`

#### 8256873 (04-16) — 응답 형식 변경

**Spring**
- `dto/exercises/ExercisesResponseDto.java` +2

### 04-17 — 종료 RPC

#### ea1c636 (04-17) — feat: 운동 종료 기능 변경

**Spring**
- `controller/ExercisesController.java` +35 — 종료 API
- DTO 폴더 재배치: `dto/exercises/*` → `dto/exercises/session/*`
- `dto/exercises/session/SessionUpdateRequestDto.java` (+17), `SessionUpdateResponseDto.java` (+18) 추가
- `service/Exercise/ExerciseAnalysisService.java` +109 — `stopAnalysis` 추가
- `service/Exercise/ExerciseGrpcService.java` ±9

**AI 서버**
- `ai-server/mock_server.py` +103 — 종료와 완료 요청 처리

**공통**
- 두 서버의 `exercise.proto` — `StopAnalysis(StopRequest) → StopResponse` 추가

### 04-19 — API 문서

#### 28a65cc (04-19) — Swagger 주석 추가, 로직 정리

**Spring**
- `controller/ExercisesController.java`, `ExerciseAnalysisService.java`, `ExerciseGrpcService.java`, `PoseDataService.java`, `SessionService.java`

### 04-23 — 운동 리포트

**Spring**
- `dto/report/*`, `model/report/Report.java`, `BaseTimeEntity.java`, `ReportType.java`, `repository/ReportRepository.java`, `controller/ExerciseReportController.java`, `ExerciseRecordController.java`, `service/Report/ReportService.java`, `DailyLogService.java` 등 추가

AI 서버가 보낸 결과를 리포트로 만드는 기능입니다. 통신 방식은 바뀌지 않았습니다.

### 04-24 ~ 04-26 — 형식과 초기 데이터 정리

| 커밋 | Spring | AI 서버 | 공통 |
|------|----------|-----------|------|
| cb160d8 (04-24) | `ExerciseRecordController.java`, `ExerciseReportController.java` Swagger 주석 | (없음) | (없음) |
| f14b82f (04-25) | `dto/exercises/...`, `model/*`, `repository/*` 다수 (+253/-226) — 앱에 맞춰 DTO와 엔티티 수정, `SessionUpdateRequestDto`/`ResponseDto` 수정 | (없음) | (없음) |
| **5ce1872** (04-25) | `controller/InternalExerciseController.java` -36 — REST 컨트롤러 삭제 | (없음) | (없음) |
| b0f8003 (04-25) | `repository/*` 폴더 재배치 (`repository/exercise/`, `member/`, `report/`), `application.yml` | (없음) | `mysql/data.sql`, `schema.sql` 수정 — 초기 데이터 정리 |
| 46968e9 (04-25) | `controller/TestController.java` 추가 — 초기 데이터 테스트 | (없음) | (없음) |
| 3170577 (04-26) | (없음) | (없음) | `mysql/data.sql` ±36 — data.sql 적용 테스트 완료 |
| 016690e (04-26) | `dto/onboarding/OnboardingDto.java`, `model/member/Member.java` — 온보딩 기준 영상 데이터 | (없음) | `mysql/schema.sql`, `data.sql` |

### 04-27 — 인증과 운동 중 저장

#### c52f677 (04-27) — feat: gRPC 토큰 검증

**Spring**
- `global/config/InternalAuthInterceptor.java` 추가 (+40) — `Authorization: Bearer {token}` 검증, 불일치 시 `UNAUTHENTICATED`
- `service/Exercise/ExerciseAnalysisService.java` ±39 — 요청 메타데이터에 토큰 추가
- `application.yml`: `internal.api.token: ${INTERNAL_API_TOKEN}`

**AI 서버**
- (없음 — AI 서버의 인증은 e8e1b65, 1a50c14에서 추가)

**공통**
- `docker-compose.yml` ±7 — `INTERNAL_API_TOKEN` 두 컨테이너에 설정

#### f172933 (04-27) — feat: 운동 중간 저장 로직

**Spring**
- `service/Exercise/PoseDataService.java` +72 — 여러 좌표와 분석 결과 저장
- `service/Exercise/ExerciseGrpcService.java` ±19

**공통**
- Spring의 `exercise.proto`: `PoseDataRequest`에 `sync_rate(3)`, `feedback_message(4)` 필드 추가 (AI 서버에는 2dd55e0에서 반영)

#### 2dd55e0 (04-27) — chore: 운동분석 서비스로직+컨트롤러 수정

**Spring**
- `controller/ExercisesController.java`, `service/Exercise/ExerciseAnalysisService.java`, `SessionService.java` ±수십

**AI 서버**
- `exercise.proto`에 f172933의 `sync_rate`·`feedback_message` 반영

**공통**
- `mysql/data.sql` ±87 — 초기 데이터 정리

#### e5f5b29 (04-27) — chore: 호환성 체크

**Spring**
- `controller/InternalExerciseController.java` +36 — 5ce1872에서 삭제한 코드 복원
- `dto/exercises/ExercisesRequestDto.java` (+23), `ExercisesResponseDto.java` (+36) 추가
- `application.properties` (+44), `application.yml` 일부

**공통**
- `.env.example` 추가 (+92)

#### e66bce8 (04-27) — chore: 에러수정

**Spring**
- `service/Exercise/PoseDataService.java` ±74, `InternalAuthInterceptor.java` ±2, `ExerciseAnalysisService.java` ±9 수정

#### a9f9017 (04-27) — 인증/인가/온보딩 프론트, 백엔드 API 연동

**Spring**
- `controller/InternalExerciseController.java` -36 — 복원한 코드를 다시 삭제

**공통**
- `docker-compose.yml` +1
- `docs/14-how-to-run.md` +48

### 04-28 — AI 서버에 실제 gRPC 서버 추가

#### e8e1b65 (04-28) — Add AI server gRPC integration flow

**Spring**
- `service/Exercise/ExerciseAnalysisService.java` ±5

**AI 서버** — `ai-server/app/grpc/` 추가
- `__init__.py` (+1)
- `exercise_servicer.py` (+85) — gRPC 요청 처리
- `server.py` (+72) — `grpc.server` 실행
- `auth_interceptor.py` (+26) — Spring과 같은 토큰으로 인증
- `spring_client.py` (+61) — Spring으로 결과 전송
- `session_registry.py` (+71) — 세션을 메모리에 저장 (이후 삭제)
- `app/services/pose_analysis_engine.py` (+320) — 분석 엔진 (이후 삭제)
- `app/config.py` ±39, `app/main.py` ±8
- `ai-server/docs/grpc_ai_server_design.md` (+298) — AI 서버 설계 문서

실제 gRPC 서버를 추가했지만 `mock_server.py`도 남아 있었습니다.

### 04-28 ~ 04-29 — 앱 화면

| 커밋 | Spring | AI 서버 | 공통 |
|------|----------|-----------|------|
| 0a3f577 (04-28) | (없음) | (없음) | `frontend/app/(tabs)/activity.tsx`, `index.tsx` — 활동 화면 연결 |
| 5fc487c (04-29) | (없음) | (없음) | `frontend/services/api.ts`, `stores/authStore.ts` — JWT 만료 시 로그인 화면 이동 |

통신 방식은 바뀌지 않았습니다.

---

## 2026-05 — 실제 AI 서버 연결과 재시도

테스트용 서버와 겹친 코드를 지우고, 완료 결과 재시도와 스레드 충돌을 고쳤습니다. 5월 25일에 `ReportFeedbackBatch`를 추가했습니다.

### 05-08 — 타임아웃 스케줄러

#### 136f0e6 (05-08) — feat: 스케줄러 기능 추가

**Spring**
- `global/config/SchedulerConfig.java` (+36) — `@EnableScheduling`
- `service/Exercise/SessionTimeoutScheduler.java` (+102) — AI 서버의 완료 결과가 오지 않은 세션을 `FAILED`로 변경(1분마다 확인, 30분 여유)
- `model/exercise/Session.java`, `Status.java`, `Exercise.java` 약간
- `service/Exercise/SessionService.java` +55, `ExerciseAnalysisService.java` ±36 — `@Version` 낙관적 락
- `test/.../SessionTimeoutSchedulerTest.java` (+231) — 통합 테스트

**공통**
- `docs/15-session-timeout-guide.md` (+285), `docs/16-implementation-summary.md` (+455) — 뒤의 문서는 2026-05-23에 `16-archive-2026-05.md`로 변경

AI 서버의 결과가 오지 않아도 세션을 끝낼 수 있게 됐습니다.

### 05-09 — TTS

#### 2f48526 (05-09) — feat: tts 백엔드 로직 추가

**Spring**
- `AdminExerciseController`, `FeedbackTemplateController`, `InternalFeedbackController` (→ 2026-05-26 삭제), `PreferenceController` 컨트롤러 4개 추가
- `model/exercise/ExerciseFeedbackTemplate`, `FeedbackType`, `SessionFeedbackLog`
- 관련 service·dto
- `controller/InternalExerciseController.java` ±18 — 이후 8ac8248에서 삭제

**공통**
- `mysql/schema.sql` (+26), `data.sql` (+45)

AI 서버가 세션을 끝낼 때 피드백을 REST(`POST /internal/feedback/batch`)로 보내는 API를 추가했습니다. `X-Internal-Token` 헤더로 인증했습니다. 이때 두 서버는 gRPC와 REST를 함께 쓰게 됐습니다.

> **이후 변경**: 5월 26일에 `ReportFeedbackBatch` RPC로 바꾸고 `InternalFeedbackController`를 삭제했습니다. 세트가 끝날 때마다 보내기로 하면서 인증 방식을 둘로 유지할 이유가 없었습니다([TTS 설계](../decisions/tts-design.md)).

### 05-12 — 앱 화면

#### 7b755fb (05-12) — 싱크로율 수정

**공통**
- 앱 (`frontend/app/(tabs)/activity.tsx`, `exercise.tsx`, `index.tsx`)

통신 방식은 바뀌지 않았습니다.

### 05-15 — 저장소 이전

#### 7af9cc2 (05-15) — first commit

**공통**
- `README.md` — 새 저장소의 첫 커밋

### 05-16 — 실제 AI 서버 연결

실제 분석 결과를 주고받도록 바꾸고 겹친 코드를 정리했습니다.

#### 1a50c14 (05-16) — feat: AI 서버 mock 제거하고 실제 gRPC 통합으로 전환

**AI 서버**
- **삭제**: `mock_server.py` (-124)
- **추가·수정**:
  - `app/grpc/session_state.py` 추가 (+95) — 메모리의 세션 상태
  - `app/grpc/exercise_servicer.py` (+164) — `StartAnalysis`/`StopAnalysis` 실제 구현
  - `app/grpc/server.py` (+70) — 인증 추가
  - `app/grpc/spring_client.py` (+83) — `report_pose_data_batch`, `report_complete_analysis`
  - `app/api/endpoints/pose.py` (+121) — 분석기 연결
  - `app/core/squat_analyzer.py` (+115) — 실시간 분석 추가
  - `app/config.py` (+9), `main.py` (+16), `models/pose.py` (+11)
  - `ai-server/Dockerfile` ±9

#### 4a0f456 (05-16) — fix: AI 서버 gRPC 통합 복원 및 충돌 잔재 제거

**AI 서버**
- **삭제**:
  - `app/grpc/session_registry.py` (-71) — `session_state.py`와 중복
  - `app/services/pose_analysis_engine.py` (-320) — `core/squat_analyzer.py`와 중복
  - `app/grpc/auth_interceptor.py` (-26) — `server.py`로 통합
- **추가·수정**:
  - `app/grpc/exercise_servicer.py` (+126) — 코드 정리
  - `app/grpc/server.py` (+58) — `AuthInterceptor` 추가
  - `app/grpc/spring_client.py` (+63)
  - `app/main.py` (+16), `config.py` (+9)

#### 94acf6d (05-16) — chore: docstring 복원

**AI 서버**
- `ai-server/app/grpc/__init__.py` (+1)

#### b568706 (05-16) — chore: AI 서버 루트 로거를 INFO 로

**AI 서버**
- `ai-server/app/main.py` (+4)

#### 7d51cf6 (05-16) — refactor: 사용처 없는 GrpcConfig 삭제

**Spring**
- `backend/src/main/java/com/shadowfit/global/grpc/GrpcConfig.java` (-22) — `grpc-spring-boot-starter`가 채널을 자동 등록

#### 0fe056e (05-16) — fix: MySQL 클라이언트 charset utf8mb4 강제

**공통**
- `mysql/my.cnf` (+8) — `[client] default-character-set=utf8mb4`, `[mysql]` 동일
- `docker-compose.yml` (+1) — `command: --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci`

AI 서버가 보내는 한글 피드백이 DB에서 깨지지 않게 됐습니다.

#### 8e3fdf1 (05-16) — chore: mysql/*.cnf LF 강제

**공통**
- `.gitattributes` (+1) — `mysql/*.cnf text eol=lf`. Windows 줄바꿈 때문에 MySQL이 `my.cnf`를 읽지 않던 문제 수정

### 05-17 — 재시도, 보안, 종료 API

#### 8ac8248 (05-17) — fix: gRPC StopAnalysis 세션 ID long 손실 + 응답 DTO 정수 타입 일관성

**Spring**
- **수정**:
  - `service/Exercise/ExerciseAnalysisService.java` ±2 — `setSessionId(sessionId.intValue())` → `setSessionId(sessionId)` (ID 값이 달라질 수 있는 문제 수정)
  - `dto/exercises/session/ExercisesResponseDto.java` ±4 — `sessionId`/`exerciseId` `Long`으로 통일
  - `dto/exercises/session/SessionUpdateResponseDto.java` ±2 — 동일
  - `controller/ExercisesController.java` ±6 — 자료형 통일
- **삭제**:
  - `controller/InternalExerciseController.java` (-36) — gRPC로 바꾼 뒤 쓰지 않아 삭제
  - `dto/exercises/PoseDataRequestDto.java` (-25) — `PoseDataService`와 맞지 않아 컴파일되지 않던 코드. 9일 뒤 다시 추가됐다가 #710에서 삭제

#### c7657f1 (05-17) — refactor: AI 서버 동시성·콜백 신뢰성 강화 (P1 Phase A)

**AI 서버**
- `app/api/endpoints/pose.py` ±9 — 핸들러 `async def` → `def` (MediaPipe가 이벤트 루프를 막지 않도록 스레드풀에서 실행)
- `app/core/mediapipe_detector.py` ±14 — `PoseDetector` Singleton → `threading.local` (스레드마다 따로 사용)
- `app/grpc/spring_client.py` ±64 — `report_complete_analysis` 재시도 (`_COMPLETE_MAX_ATTEMPTS=3`, 백오프 `(1.0, 3.0)`)

**공통**
- `docker-compose.yml` ±9 — `shadowfit-ai` 포트 `ports` → `expose` 전환 (컨테이너 안에서만 접근)

#### 143a2e4 (05-17) — feat: PUT /exercises/sessions/{id}/stop 추가 + /complete 디프리케이트

**Spring**
- `controller/ExercisesController.java` +29/-4:
  - 새 API `PUT /exercises/sessions/{sessionId}/stop` → `analysisService.stopAnalysis(sessionId)` → `202 Accepted`
  - 기존 `PUT /exercises/sessions/{sessionId}/complete`에 `@Deprecated` 부착, Swagger에 사용하지 말라고 표시

앱이 계산한 통계 대신 AI 서버의 결과만 쓰기로 했습니다. `/stop`은 이후 `PATCH /sessions/{id}/end`로 바뀌었습니다.

---

## 3~5월 요약

| 기간 | Spring | AI 서버 | 공통 |
|---|---|---|---|
| 3월 | 거의 변경 없음 | MediaPipe, DTW, FastAPI로 새로 구성 | 통신 방식은 정하지 않음 |
| 4월 초 | 백엔드 코드를 저장소로 옮기고 REST로 연결 | 스쿼트 분석기와 데모 | — |
| 4월 중순 | gRPC, 운동 종료, 기준 좌표 전송 추가 | 테스트용 `mock_server.py`로 요청 확인 | proto를 두 곳에서 관리 |
| 4월 말 | 토큰 인증, 운동 중 좌표 저장 | 실제 gRPC 서버 추가 | `INTERNAL_API_TOKEN` 설정 |
| 5월 초 | 타임아웃 스케줄러, TTS 추가 | 변경 없음 | — |
| 5월 16일 | 쓰지 않는 `GrpcConfig` 삭제 | 테스트용 서버와 겹친 코드 삭제 | MySQL 문자 집합 수정 |
| 5월 17일 | 세션 ID 오류 수정, REST 코드 삭제, 종료 API 추가 | 스레드 충돌 수정, 완료 결과 재시도 | AI 서버 포트를 내부에서만 접근 |

- proto는 4월에 가장 많이 바꿨습니다(`48bb0fc`, `6ac0390`, `953bad6`, `4eb153b`, `ea1c636`, `f172933`, `2dd55e0` 등). 두 서버에 같은 파일이 있어 바꿀 때마다 양쪽을 고쳐야 했습니다.
- `InternalExerciseController`는 추가(`0d89668`), 삭제(`5ce1872`), 복원(`e5f5b29`), 삭제(`a9f9017`)를 거쳐 `2f48526`에서 다시 쓰다가 `8ac8248`에서 완전히 삭제했습니다.
- 테스트용 `mock_server.py`는 실제 gRPC 서버를 추가한 뒤에도 약 18일 동안 남아 있었습니다.

---

## 2026-06 — 통신 방식 변경 없음

커밋 26건 중 proto나 AI 서버를 바꾼 것은 `85ccb6c`(06-04) 1건입니다. 커밋 메시지에 내용이 없어 이 문서에서는 설명하지 않습니다. RPC, 메시지, 인증은 바뀌지 않았습니다. 나머지 커밋은 DB와 부하 테스트 작업입니다.

---

## 2026-07 — 재시도, 장애 처리, 요청 추적 (커밋 212건)

새 RPC는 `ReattachAnalysis` 하나입니다. 기존 요청이 실패했을 때의 동작을 주로 고쳤습니다.

### 07-11 — 데드라인과 서킷브레이커

#### 0c47598 (07-11) — fix(resilience): Spring→AI gRPC 호출에 데드라인 추가

**Spring**
- `service/Exercise/ExerciseAnalysisService.java` (+8 -2) — 모든 호출에 `withDeadlineAfter` 적용

AI 서버가 응답하지 않으면 계속 기다리던 문제를 고쳤습니다.

#### 215d49a (07-11) — feat(resilience): Resilience4j 서킷브레이커 적용

**Spring**
- `build.gradle` (+1) — Resilience4j
- `ExerciseAnalysisService.java` (+37) — `aiServer` 서킷브레이커
- `application.yml` (+24 -2) — 실패율과 측정 횟수

실패가 이어지면 AI 서버로 요청을 보내지 않습니다.

### 07-19 — 라이브러리 취약점

#### 83ad508 · dc701ab (07-19) — fix(security): AI 의존성 취약점

**AI 서버**
- `requirements.txt` — `protobuf 4.25.3 → 4.25.8`, `python-multipart → 0.0.32`

**공통**
- 앱의 lockfile(`dc701ab`)

당시 Spring은 `protobuf-java` 3.25.x를 써 두 서버의 버전이 달라졌습니다. 메시지 형식은 호환됩니다.

### 07-22 — 싱크로율 기준

#### d8349f3 (07-22) — feat(persona): 페르소나별 싱크로율 임계값 실제 연결

**AI 서버** — 코드에 고정했던 기준을 페르소나별 값으로 변경

같은 자세도 페르소나에 따라 다르게 판정했습니다. 10월 21일에 종목별 기준으로 바꿨습니다.

### 07-28 — 요청 ID

#### aaf576a (07-28) — feat(backend,ai): correlation id 전파 + 커스텀 메트릭

**Spring**
- `global/observability/CorrelationIds.java` (+180) — `cid`, `sessionId`, `X-Request-Id`, `x-request-id` 관리
- `CorrelationIdFilter.java` (+43) — HTTP 요청에서 ID를 읽음
- `GrpcCorrelationClientInterceptor.java` (+38), `GrpcCorrelationServerInterceptor.java` (+65) — gRPC로 ID를 주고받음
- `GrpcObservabilityConfig.java` (+35), `SessionMetrics.java` (+62)
- `global/config/AsyncConfig.java` (+29) — `@Async`에 ID 전달
- `ExerciseAnalysisService.java` (+101 -80), `ExerciseGrpcService.java` (+66 -53)

**AI 서버**
- `app/grpc/correlation.py` (+99) — `ContextVar`에 ID 저장
- `app/grpc/server.py` (+6 -1), `spring_client.py` (+8 -2), `main.py` (+6 -1)
- `tests/test_correlation.py` (+118)

두 서버의 로그를 같은 요청 ID로 찾을 수 있게 됐습니다.

#### bfa4d50 (07-28) — fix(ai): correlation id 가 백그라운드 스레드 경계에서 끊기던 것

**Spring** — `CorrelationIds.java` (+3 -1), `logback-spring.xml` (+3 -1)

**AI 서버** — `correlation.py` (+44 -1), `exercise_servicer.py` (+6 -2), `spring_client.py` (+5 -1), `tests/test_correlation.py` (+75 -3)

운동을 끝낸 뒤 완료 결과를 별도 스레드에서 보내면서 요청 ID가 사라지던 문제를 고쳤습니다.

### 07-29 — 아웃박스

#### cb26e4a (07-29) — feat(outbox): OutboxEvent 엔티티 + 리포지토리

**Spring**
- `model/outbox/OutboxEvent.java` (+117), `OutboxEventType.java` (+20), `OutboxStatus.java` (+35)
- `repository/outbox/OutboxEventRepository.java` (+127)

#### 993dfa1 (07-29) — feat(outbox): 세션 종료 통보를 아웃박스로 전환

**Spring**
- `service/Exercise/OutboxPublisher.java` (+213) — 1초마다 확인하고 최대 10번 재시도
- `ExerciseAnalysisService.java` (+89 -52) — 종료 요청을 세션 상태와 같은 트랜잭션에서 저장
- `model/outbox/DispatchOutcome.java` (+29), `SessionMetrics.java` (+38 -1) — 지표 3개
- `SessionService.java` (+19 -16), 테스트 2개 수정

DB를 저장한 뒤 요청에 실패하면 기록이 남지 않던 문제를 고쳤습니다. 10번 모두 실패하면 `FAILED`로 남깁니다. 커밋 제목의 «유실 0»은 실험에서 확인한 결과이며 모든 상황에서 보장한다는 뜻은 아닙니다. 같은 요청이 두 번 갈 수 있어 AI 서버가 중복을 처리해야 합니다.

#### eebf852 (07-29) — fix(outbox): 소유권 조건부 갱신(CAS) + 예외 계약

**Spring** — 발행기 두 개가 같은 요청을 처리하지 않도록 수정

### 07-31 — 세션 복구

#### 084fac7 (07-31) — feat(session): 세션 재부착 — AI 상태 소실 시 이어하기 (#59 2단계)

**Spring**
- `controller/SessionController.java` (+19) — 이어하기 API
- `dto/exercises/session/ReattachSessionResponseDto.java` (+78)
- `service/Exercise/ExerciseAnalysisService.java` (+87) — DB 조회를 마친 뒤 트랜잭션 밖에서 gRPC 호출
- `model/exercise/Session.java` (+22), `PoseData.java` (+8), `PoseDataRepository.java` (+7), `ErrorCode.java` (+8)

**AI 서버**
- `app/grpc/exercise_servicer.py` (+81 -3) — 세션이 있으면 유지하고 없으면 DB 값으로 생성
- `app/grpc/session_state.py` (+39), `app/api/endpoints/pose.py` (+2)
- `tests/test_session_reattach.py` (+142)

**공통**
- `ReattachAnalysis` RPC 추가, `exercise.proto` (+34)

AI 서버가 다시 시작돼도 운동을 이어 갈 수 있게 됐습니다. 세션을 새로 만드는 `StartAnalysis`와 처리 방식이 반대라 RPC를 나눴습니다.

#### c98d405 (07-31) — fix(session): 리뷰 반영

실패하는 경우의 테스트를 추가하고 문서의 수치를 고쳤습니다.

---

## 2026-08 — 종료가 겹치는 경우와 proto 수정

8월 8일까지 커밋 94건이 있었습니다. 사용자 종료, AI 완료 결과, 타임아웃, 이어하기가 겹칠 때의 동작을 정리했습니다.

### 08-01 — 회차를 대표하는 프레임

#### d4cfca7 · 4000530 (08-01) — feat(report): 대표 프레임 변경, `is_correct` 삭제

**Spring** — 싱크로율이 가장 낮은 프레임 대신 가장 깊게 앉은 프레임을 저장

**공통** — DB 마이그레이션. `ALTER` 두 개를 한 문장으로 합침

### 08-03 — 타임아웃과 종료

#### e28bc65 (08-03) — fix(session): 타임아웃으로 걷어가는 세션도 AI 에 통보한다 (#98)

**Spring** — 타임아웃된 세션의 종료 요청도 아웃박스에 저장. 이전에는 AI 서버의 메모리에 세션이 남았음

#### 025a014 (08-03) — fix(session): 종료가 먼저면 통보를 중복 적재하지 않는다 (#100)

**Spring** — 이미 저장한 종료 요청은 다시 저장하지 않음

#### d440cae (08-03) — test(session): 재부착-타임아웃 레이스의 결과를 확정한다 (#77, #98)

**Spring** — 이어하기와 타임아웃이 동시에 일어나는 테스트 추가

#### e7e04b7 · 35c8d1e (08-03) — fix(ai): rep 판정·버퍼 (#93, #91)

**AI 서버** — 쉬는 동안 앉았다 일어나는 동작을 횟수에서 제외하고, 한 회에 저장하는 프레임 수를 제한

### 08-07 — proto 불일치

#### e027889 (08-07) — fix(test): 머지로 드러난 계약 불일치 2건

브랜치를 합친 뒤 양쪽 proto가 두 군데 다른 것을 테스트에서 찾아 고쳤습니다.

### 08-08 — 지표 수집

#### 0b1e1f2 외 (08-08) — feat(obs): Prometheus + Grafana

**Spring** — 관리 포트 9090 분리, compose의 `obs` 프로파일과 대시보드 추가

> **이후 변경**: 당시에는 Spring의 지표만 모았습니다. 지금은 AI 워커 3개의 지표도 모읍니다.

---

## 2026-09 — 기준 영상과 런지·세트

### 09-17 — 스쿼트 횟수 판정 통일

**AI 서버** — 실시간 분석과 영상 분석이 같은 방식으로 횟수를 계산. 기준 영상도 같은 기준으로 나누고, 촬영 시각과 화면 비율을 반영. 검증하지 않은 영상 품질 점수 제거

Spring과 proto는 바꾸지 않았습니다([근거와 한계](../decisions/squat-repetition-counting.md)).

### 09-17 — 전방 런지

**Spring** — 기준 영상 없이 시작하고 점수는 NULL로 저장. 평균을 계산할 때 제외

**AI 서버** — 런지 단계와 좌우 횟수를 계산. 몸이 가려지거나 끊기면 세던 동작을 처음부터 다시 판단. 기준 좌표 없이 시작과 이어하기 지원

**공통** — V22에서 런지를 활성화. 이후 V28로 번호 변경

이전 버전의 AI 서버는 런지를 처리하지 못하므로 AI 서버를 먼저 배포해야 합니다([근거와 한계](../decisions/lunge-repetition-counting.md)).

### 09-17 — 관리자 영상 업로드 (#772)

두 서버가 영상 폴더를 함께 쓰고, AI 서버는 추출이 끝나기 전에 먼저 응답합니다([변경 이력](./ai-backend-changelog.md) §5).

### 09-22 — 종목 코드와 세트 목표

**Spring** — `ExerciseAnalysisService`(`SessionTargets`, `extractReferencePoses`), `ReattachRequestBuilder`. 먼저 적용한 변경은 #785(V25 `exercises.code`), #786(V26 세션 목표와 세트, `SessionSetAssembler`)

**AI 서버** — `exercise_pb2.py`를 다시 생성. 아직 값을 쓰지 않음

**공통** — `AnalyzeRequest`·`ReattachRequest`·`ExtractRequest`에 `exercise_code`, 앞의 두 메시지에 `target_reps_per_set`·`target_sets` 추가

세트는 Spring이 저장된 회차로 계산합니다([설계](../decisions/lunge-and-set-backend.md)).

### 09-23 — 아웃박스 예외도 재시도 횟수에 포함 (#759)

**Spring** — `AbstractOutboxPublisher`, `OutboxPublisherFailureInjectionTest`, `WeeklyReportLlmOutboxIntegrationTest`

전송하다 예외가 발생하면 끝없이 다시 보낼 수 있던 문제를 고쳤습니다. DB에 결과를 저장하다 난 예외는 예전처럼 잠금 시간이 지난 뒤 다시 처리합니다.

---

## 2026-10 — 채점 기준과 미인정 시도

수치와 이유는 [변경 이력](./ai-backend-changelog.md) §6에 있습니다.

### 10-20 — 나뉘어 있던 브랜치 병합

**Spring** — 겹친 Flyway V22~V26을 V28~V32로 옮기고 V33 추가

**AI 서버** — proto 코드 다시 생성

**공통** — 7번이 겹친 `depth_mode`를 `AnalyzeRequest` 10번, `ReattachRequest` 11번으로 이동

### 10-20 — 싱크로율 계산 방식 변경

**AI 서버** — `angle_calculator`(2D 각도와 화면 비율), `dtw_calculator`(비대칭 DTW와 최저점 비교), `video_processor`·`exercise_servicer`(기준 좌표의 끝에 `index=-1`로 화면 비율 저장)

Spring과 proto는 바꾸지 않았습니다.

### 10-21 (1) — 종목별 판정 기준과 추출 상태

**Spring** — V34(종목별 기준 2개와 추출 상태 3개 추가, 페르소나별 기준 4개 삭제), `ExerciseAnalysisService`·`ReattachRequestBuilder`(기준 전송), `PoseDataService`·`ExerciseGrpcService`(추출 실패 처리), `ReferenceExtractionStatusService`(거절·오류·서킷 열림을 `FAILED`로 저장), `ReferenceDepth`(깊이 계산)

**AI 서버** — `SYNC_THRESHOLDS`를 지우고 `DEFAULT_SYNC_GOOD/WARN`·`resolve_sync_thresholds` 추가, `SessionState`에 기준 저장, `analyze_video(reference=True)`, `ReferenceExtractionError`·`spring_client.send_reference_failure`

**공통** — `AnalyzeRequest` 11·12번과 `ReattachRequest` 12·13번에 싱크로율 기준, `ExtractRequest` 5번에 `error_message` 추가

파일이 없거나 웹 주소를 보내 접수 단계에서 거절되면 자세한 이유 없이 실패로 표시됩니다.

### 10-21 (2) — 싱크로율과 깊이 점수

**Spring** — `SquatDepthAnalysisCalculator`(기준 동작의 최저 무릎 + 5°, 1°마다 4점), `CalorieEstimator`(MET 3.0), `SessionCompletionTx`(AI 서버의 칼로리를 쓰지 않음), 리포트의 `targetKneeDeg` 추가와 `caloriesBurned` NULL 허용

**AI 서버** — `dtw_calculator`(각도 보간 `densify`, 기준보다 깊은 구간은 비교에서 제외, 허용 오차 무릎 5°·고관절 8°), `SYNC_RATE_TAU_DEG` 24, `squat_analyzer._rep_times`

무릎 허용 오차 5°는 AI 서버, Spring, 앱에 모두 있어 함께 바꿔야 합니다.

### 10-21 (3) — 횟수로 인정하지 않은 시도

**Spring** — V35 `exercise_rejected_attempts`, 싱크로율 계산에 포함, 이어하기에 개수 전달, 리포트에 `rejectedReps`·`counted:false` 추가

**AI 서버** — `squat_counter`(`rejected_event`·`rejected_count`), `squat_analyzer`(점수와 요약), `spring_client.send_rejected_attempt`, `pose.py`(`rejected_count`·`rejected_reason` 응답)

**공통** — `SaveRejectedAttempt` RPC, `ReattachRequest.initial_rejected_count`(14) 추가

이전 버전의 Spring은 모르는 RPC를 거절합니다. AI 서버는 경고를 남기고 해당 시도를 버리므로 배포 순서와 관계없이 동작합니다.

## 2026-12 — gRPC를 HTTP로 교체

- **12-30** gRPC를 없애고 양방향 HTTP(protobuf 본문)로 바꿨습니다. Spring → AI도 `ai-nginx`를 거칩니다. 두 서버를 함께 배포해야 합니다.
- **12-30** 완료 결과에 `delivery`를 추가해 회차와 프레임이 어느 구간에서 빠졌는지 셉니다(#1454).

## 2026-12 — 잠깐 놓친 프레임에 스쿼트 회차를 지킴

- **12-30** 사람이나 두 다리를 0.5초까지 놓쳐도 스쿼트 회차를 버리지 않습니다. 판정 규칙은 `r2`입니다. 결합 방식은 바뀌지 않았습니다.

## 2027-01 — HTTP 를 다시 gRPC 로

- **01-01** 성능을 우선해 12-30 의 HTTP 전환을 되돌렸습니다([ADR-0016](../adr/0016-restore-grpc-between-spring-and-ai.md)). 두 서버를 함께 배포해야 합니다.
