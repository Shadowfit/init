# 백엔드·AI 연동

Spring 백엔드와 FastAPI AI 서버가 지금 어떻게 통신하는지 정리했습니다. 바뀐 과정은 [변경 이력](./ai-backend-changelog.md)에, 다른 방식과 비교한 내용은 [연동 방식 검토](../decisions/ai-backend-coupling.md)에 있습니다.

> 2026-12-30 갱신. 이 문서는 현재 상태만 적습니다. 코드가 바뀌면 예전 설명을 지우고 새로 씁니다.

---

## 1. 요약

| 항목 | 현재 방식 |
|---|---|
| 통신 | 양방향 HTTP. 본문은 protobuf(`application/x-protobuf`). [ADR-0015](../adr/0015-replace-grpc-with-restclient.md) |
| 메시지 정의 | 루트의 `proto/exercise.proto` 하나를 두 서버가 함께 사용 |
| 인증 | `Authorization: Bearer` 헤더의 내부 토큰(`INTERNAL_API_TOKEN`)을 확인 |
| 앱 → AI 서버 | HTTP `POST /api/v1/pose/frames`로 관절 좌표를 전송 |
| 세션 배정 | 세션을 시작할 때 AI 워커를 정하고 DB에 기록 |
| Spring → AI 종료 요청 | 아웃박스에 저장한 뒤 전송. 실패하면 최대 10번 재시도 |
| AI → Spring 완료 결과 | 바로 3번 보내고, 실패하면 30초 간격으로 최대 10분 동안 재시도 |
| 호출 제한 | 응답 대기 5초, 워커별 서킷브레이커 |
| 로그 추적 | 요청 ID(`X-Request-Id`)를 두 서버의 로그에 함께 기록 |
| 상태 저장 | AI는 진행 중인 세션을 메모리에, Spring은 MySQL에 저장 |
| 동시 수정 | 세션의 `@Version`으로 충돌을 확인하고 최대 3번 다시 저장 |
| 종목 동시 수정 | 관리자 수정과 기준 좌표 등록이 종목 행을 잠그고 차례로 저장 |

---

## 2. 서버 구성

```
앱 ── REST ────────────────► Spring 백엔드 (8080) ◄──────────────┐
 │                              │  관리 포트 9090               │
 │                              ├── JDBC ──► MySQL 8.4          │
 │                              │                               │ HTTP /internal/ai/*
 │                              │  HTTP /internal/analysis/*    │ 회차, 미인정 시도, 피드백,
 │                              ▼                               │ 완료 결과, 기준 좌표
 └─ HTTP (관절 좌표) ─► ai-nginx (8000) ─► AI 서버 워커 3개 ────┘
                                            HTTP 8000~8002
```

- 앱은 세션을 시작할 때 받은 워커 번호를 `X-AI-Worker` 헤더에 넣습니다. `ai-nginx`는 이 번호를 보고 같은 워커로 요청을 보냅니다. Spring의 요청도 같은 헤더로 워커를 고릅니다.
- `/internal/*` 은 서버끼리만 씁니다. 내부 토큰을 확인하고, 외부 도메인에서는 Caddy가 404로 막습니다.
- 종료 요청은 `outbox_events`에 저장한 뒤 `OutboxPublisher`가 보냅니다. 나머지 요청은 바로 보냅니다.
- 관리 포트 9090은 개발용 compose에서 `127.0.0.1`에만 열려 있습니다. 운영에서는 Caddy가 외부 요청을 받습니다.

---

## 3. 내부 HTTP 인터페이스

`proto/exercise.proto`에는 본문으로 쓰는 메시지만 있습니다. 바꾸면 양쪽 코드를 다시 생성합니다.

- **Spring**: 빌드할 때 Gradle이 `../proto`를 읽어 생성합니다.
- **AI 서버**: 이미지를 빌드할 때 생성합니다. 로컬과 테스트에서는 저장소의 `ai-server/exercise_pb2*.py`를 씁니다. proto를 바꾸면 `ai-server/scripts/gen_proto.sh`를 실행하고 결과도 함께 커밋합니다. CI가 proto와 생성된 코드가 같은지 검사합니다.

### 요청 9개

모두 `POST` 입니다. 표의 이름은 메시지와 코드에서 부르는 이름입니다.

| 이름 | 경로 | 방향 | 호출하는 곳 | 하는 일 |
|---|---|---|---|---|
| `StartAnalysis` | `/internal/analysis/start` | Spring → AI | `AnalysisRequestSender` | 세션을 시작하고 기준 좌표를 전달 |
| `ReattachAnalysis` | `/internal/analysis/reattach` | Spring → AI | `SessionReattachService` | AI 메모리에서 사라진 세션을 DB 값으로 복구 |
| `StopAnalysis` | `/internal/analysis/stop` | Spring → AI | `OutboxPublisher` | 세션 종료 |
| `ExtractReferenceData` | `/internal/analysis/extract-reference` | Spring → AI | `ReferencePoseExtractor` | 기준 영상 추출을 요청 |
| `ExtractReferenceData` | `/internal/ai/reference-poses` | AI → Spring | AI 서버 | 추출한 좌표나 실패 이유를 전달 |
| `SavePoseDataBatch` | `/internal/ai/pose-batch` | AI → Spring | `report_pose_data_batch` | 완료한 회차의 좌표와 점수 저장 |
| `SaveRejectedAttempt` | `/internal/ai/rejected-attempt` | AI → Spring | `send_rejected_attempt` | 횟수로 인정하지 않은 시도 저장 |
| `ReportFeedbackBatch` | `/internal/ai/feedback-batch` | AI → Spring | `report_feedback_batch` | 자세 피드백 저장 |
| `CompleteAnalysis` | `/internal/ai/complete` | AI → Spring | `report_complete_analysis` | 세션의 최종 결과 전달 |

실패는 HTTP 상태와 `X-Rpc-Status` 헤더로 알립니다. 헤더 값은 gRPC 때와 같은 이름이라 재시도·버림 판단이 그대로입니다. 헤더가 없는 404·502·503(앞단이 낸 오류)은 `UNAVAILABLE`로 읽습니다. `X-Rpc-Deadline-Ms`는 호출자가 기다리는 시간이며, Spring은 이 시간이 지난 요청을 시작하지 않습니다.

`SaveRejectedAttempt`는 `exercise_rejected_attempts`에 저장합니다. 세션과 시도 번호가 같으면 다시 받아도 한 번만 남습니다. 횟수에는 넣지 않고 리포트 점수와 회차 그래프에만 씁니다.

### 3-1. 피드백 전송

지금은 스쿼트에서 상체를 많이 숙인 경우(`BACK_BENT`)만 보냅니다. AI 서버는 피드백을 메모리에 모아 두고 한 건씩 보냅니다. Spring이 저장했다고 응답하면 지웁니다. 일시적인 오류면 남겨 두었다가 다음 회차를 마치거나 세션을 종료할 때 다시 보냅니다. 세션이 없거나 값이 틀렸으면 다시 보내지 않습니다. 종료할 때 앞선 회차 전송이 아직 끝나지 않았으면 그 작업이 피드백까지 보내므로 따로 보내지 않습니다. 피드백 전송이 실패해도 완료 결과는 보냅니다.

### 3-2. 응답을 기다리는 방식

| 요청 | 응답 대기 | 이유 |
|---|---|---|
| `StartAnalysis` | 사용자 요청은 기다리지 않음 | 세션을 만들었다고 먼저 응답합니다. 전송에 실패하면 세션을 바로 `FAILED`로 바꿉니다 |
| `ReattachAnalysis` | 기다림 | 복구 결과에 따라 앱이 운동을 이어 갈지 정합니다 |
| `StopAnalysis` | 기다림 | 발행기가 성공, 재시도, 실패를 나눠 기록합니다. 별도 스레드에서 실행해 사용자의 요청은 기다리지 않습니다 |

### 3-3. 기준 영상 추출

관리자가 `POST /admin/exercises/{id}/reference-video`로 mp4를 올리면 AI 서버가 기준 좌표를 추출합니다. proto만 봐서는 알 수 없는 약속이 세 가지 있습니다.

**① 두 서버가 같은 폴더를 씁니다.** Spring이 `/data/reference-videos/{exerciseId}/{uuid}.mp4`에 저장하고, 파일 경로를 `youtube_url` 필드에 넣어 보냅니다. 필드 이름은 예전 메시지와 호환하려고 남겼으며 AI 서버는 웹 주소를 받지 않습니다. 백엔드는 읽고 쓸 수 있고 AI 서버는 읽기만 합니다. 백엔드만 컨테이너 밖에서 실행할 때는 `REFERENCE_VIDEO_AI_DIR=/data/reference-videos`를 설정합니다.

**② 첫 응답은 접수 결과입니다.** AI 서버는 파일이 있는지만 확인하고 바로 응답합니다. 추출은 별도 스레드에서 한 건씩 처리합니다. 끝나면 `/internal/ai/reference-poses`로 좌표를 Spring에 보냅니다. 예전에는 추출이 끝난 뒤 응답해 5초 데드라인을 넘었고, 성공한 추출도 서킷브레이커에 실패로 기록됐습니다.

**③ 실패도 같은 경로로 알립니다.** `error_message`에 관리자에게 보여 줄 이유를 넣고 좌표는 비웁니다. 실패하면 기존 기준 좌표를 그대로 둡니다.

| 상태 | 의미 |
|---|---|
| `EXTRACTING` | 추출 중. 10분이 지나면 화면에 실패로 표시 |
| `READY` | 추출 완료. 3D 마네킹으로 등록하면 바로 이 상태 |
| `FAILED` | 접수 거부, 통신 오류, 서킷 열림, 추출 실패 |

- 기준 영상은 화면 중앙 여부, 몸 너비, 벌린 다리를 검사하지 않습니다. 관리자가 고른 시범 영상이라 반복 동작을 찾는 것을 우선했습니다.
- Spring은 저장된 좌표로 가장 깊은 무릎 각도를 계산합니다. 60° 미만이면 `STRICT`, 95°를 넘으면 `LENIENT`로 관리자에게 알립니다. 3D 마네킹을 45°에서 찍은 영상은 107.6°(`LENIENT`), 마네킹의 관절을 직접 넣은 기준은 71.3°(`OK`)였습니다.
- Spring과 AI 서버가 같은 호스트에 있어야 합니다. 호스트를 나누면 오브젝트 스토리지로 바꿔야 합니다.
- 업로드는 50MB까지 받지만 영상 길이는 제한하지 않습니다. 추출은 실시간 분석과 같은 프로세스에서 하므로 그동안 해당 워커가 느려질 수 있습니다.
- 파일을 저장하고 DB를 갱신한 뒤, 커밋이 끝나면 AI 서버에 요청하고 이전 파일을 지웁니다. DB 갱신에 실패하면 새 파일을 지웁니다.

### 3-4. 세션을 시작할 때 보내는 값

| 필드 | 번호(시작 / 이어하기) | 내용 | AI 서버의 사용 |
|---|---|---|---|
| `persona` | 5 / 4 | 사용자가 고른 목표 | 피드백 말투에만 사용 |
| `session_nonce` | 6 / 7 | 세션 확인 값 | 다른 세션의 요청을 거절 |
| `exercise_code` | 7 / 8 | `SQUAT` 같은 종목 코드 | 아직 쓰지 않음. `exercise_id`로 분석기를 선택 |
| `target_reps_per_set`, `target_sets` | 8·9 / 9·10 | 목표 횟수와 세트. 0이면 없음 | 아직 쓰지 않음. 세트는 Spring이 `pose_data`로 계산 |
| `depth_mode` | 10 / 11 | 스쿼트 깊이 `FULL`, `HALF` | 깊이 판정 기준 선택 |
| `sync_good_threshold`, `sync_warn_threshold` | 11·12 / 12·13 | 종목별 싱크로율 기준. 기본 80, 60 | 자세 양호, 보정 필요, 즉시 수정 필요를 구분 |
| `input_source` | 13 / — | 입력 방식 | 로그에만 기록 |
| `initial_rep_count`, `initial_rejected_count` | — / 5, 14 | 저장된 회차와 미인정 시도 수 | 이어서 횟수를 셈 |

- 앱도 같은 싱크로율 기준을 받아 색과 진동을 정합니다.
- 새 필드를 모르는 서버는 해당 값을 무시합니다. 빈 문자열과 0은 «없음»으로 처리해 한쪽만 먼저 배포해도 동작합니다.
- 완료 결과의 `calories_burned`는 쓰지 않습니다. Spring이 체중과 운동 시간으로 계산합니다. 싱크로율 통계도 저장된 회차로 다시 계산합니다.
- 완료 결과의 `judgement_rule`(11번)은 판정에 쓴 규칙입니다(예: `r1-80-60`). AI 서버가 만들고 Spring은 세션을 처음 완료할 때만 저장합니다. 빈 문자열이나 형식이 다른 값은 `NULL`(모름)로 저장합니다. 구버전 AI와, 회차를 센 뒤 상태를 잃었다가 이어한 세션은 빈 문자열입니다. [판정 규칙 버전](../decisions/judgement-rule-version.md) 참고.
- 완료 결과의 `delivery`(12번)는 AI 서버가 받은 프레임 수와 저장 답을 못 받은 회차 번호입니다. Spring은 처음 완료할 때 앱이 보낸 수, DB의 회차와 비교해 빠진 구간을 남깁니다. 구버전 AI는 이 필드를 보내지 않고, Spring은 «모름»으로 둡니다. [전달 수 비교](../decisions/session-delivery-counts.md) 참고.
- 런지는 횟수만 셉니다. 점수는 DB에 NULL로 저장하고 리포트에서는 `scoreAvailable`로 구분합니다.

---

## 4. 운동 시작부터 종료까지

### 시작

1. 앱이 `POST /exercises/sessions`를 호출합니다.
2. Spring이 `IN_PROGRESS` 세션을 만들고 담당할 AI 워커를 `ai_instance_endpoint`에 기록합니다.
3. DB 커밋이 끝나면 `StartAnalysis`를 보냅니다.
4. AI 서버가 메모리에 `SessionState`를 만듭니다.

서킷이 열려 있거나 요청에 실패하면 Spring이 세션을 바로 `FAILED`로 바꿉니다.

### 운동 중

1. 앱이 MediaPipe로 관절 좌표를 찾습니다. 사진은 서버로 보내지 않습니다.
2. 좌표 5장이 모이거나 330ms가 지나면 `POST /api/v1/pose/frames`로 보냅니다.
3. AI 서버가 촬영 시각을 기준으로 횟수와 자세를 분석합니다.
4. 한 회를 마치면 앱에 먼저 응답하고, 세션별 큐에서 결과를 Spring으로 보냅니다. 얕게 앉은 회차에는 `go_deeper`를 응답해 앱이 더 앉으라고 안내합니다. 상체를 많이 숙인 스쿼트 회차에는 `feedback_type: "BACK_BENT"`를 응답해 앱이 허리를 펴라고 안내합니다. 리포트에 저장하는 판정과 같습니다.

좌표와 미인정 시도는 최대 3번 보냅니다. 같은 데이터가 다시 와도 Spring은 한 번만 저장합니다.

### 종료

1. 앱이 `PATCH /sessions/{id}/end`를 호출합니다. 이미 끝난 세션에 다시 요청해도 200을 응답합니다.
2. Spring이 종료 요청을 `outbox_events`에 저장합니다.
3. `OutboxPublisher`가 1초마다 확인해 `StopAnalysis`를 보냅니다.
4. AI 서버가 세션을 정리하고 `CompleteAnalysis`로 최종 결과를 보냅니다.
5. Spring이 세션을 `COMPLETED`로 바꾸고 리포트를 만듭니다.

횟수와 점수는 AI 서버의 분석 결과를 씁니다. 앱이 통계를 직접 보내는 API는 없앴습니다.

### 이어하기

AI 서버가 다시 시작되면 메모리에 있던 세션이 사라집니다. 앱이 이를 확인하면 `POST /sessions/{id}/reattach`를 호출합니다.

1. Spring이 사용자와 세션 상태를 확인하고 저장된 횟수를 읽습니다.
2. DB 트랜잭션을 끝낸 뒤 `ReattachAnalysis`를 보냅니다.
3. AI 서버에 세션이 있으면 그대로 두고, 없으면 DB 값으로 만듭니다. 아직 보내지 못한 회차가 파일에 있으면 그 횟수와 DB 값 중 큰 쪽부터 셉니다.

`StartAnalysis`는 세션을 새로 만들고 `ReattachAnalysis`는 있는 세션을 유지합니다. 처리 방식이 반대라 요청을 나눴습니다. 런지의 왼발·오른발 횟수는 저장하지 않아 이어하면 이전 횟수의 좌우를 알 수 없습니다.

AI 서버에 세션이 남아 있으면 상태를 그대로 쓰고, 다음 좌표 묶음의 촬영 시각만 확인합니다. 웹 새로고침이나 기기 교체로 촬영 시계가 바뀌었으면(10초 넘게 어긋남) 시각 기준을 새로 잡습니다. 횟수와 경과 시간은 이어지고 하던 동작 하나만 버립니다.

### 타임아웃

`SessionTimeoutScheduler`가 1분마다 확인합니다.

| 상황 | 기준 |
|---|---|
| 활동 기록이 있음 | 마지막 활동에서 10분 |
| 활동 기록이 없음 | 시작 시각 + 예상 시간 + 30분 |

저장된 회차가 있으면 AI 결과 없이도 세션을 완료하고 `completed_without_ai`에 표시합니다. 회차가 없으면 `FAILED`로 바꿉니다. 같은 시점에 AI 결과가 도착하면 AI 결과를 우선합니다.

사용자가 종료를 눌렀는데 AI 서버가 세션을 모른다고 답할 때도 같습니다. 타임아웃을 기다리지 않고 저장된 회차로 바로 완료하며, 회차가 없을 때만 `FAILED`로 바꿉니다.

완료 시각은 사용자가 종료를 누른 시각입니다. AI 결과가 재시도로 늦게 와도 바꾸지 않습니다. 누른 기록이 없을 때만 결과를 받은 시각을 씁니다. 회차의 경과 시간은 첫 프레임에서 6시간까지 받습니다.

---

## 5. 인증

- 두 서버에 같은 `INTERNAL_API_TOKEN`을 설정합니다.
- `Authorization: Bearer {token}`이 다르면 401로 거절합니다.
- Spring은 `InternalAuthFilter`, AI 서버는 HTTP 인증 미들웨어에서 확인합니다.
- 사용자 인증에 쓰는 JWT와는 별개입니다. 앱이 AI 서버에 좌표를 보낼 때는 세션을 시작하며 받은 값으로 확인합니다.

---

## 6. 동시성과 장애 처리

| 방법 | 위치 | 동작 |
|---|---|---|
| 응답 대기 시간 | `AiChannelPool`, `spring_client.py` | 5초 안에 응답이 없으면 실패로 처리 |
| 서킷브레이커 | Resilience4j, 워커별 | 최근 10번 중 최소 5번을 보고 절반 이상 실패하면 요청을 잠시 막음 |
| 아웃박스 | `OutboxPublisher` | 종료 요청을 DB에 저장하고 최대 10번 재시도. 이후 `FAILED`로 남기며 관리자가 다시 보낼 수 있음. 푸시와 주간 리포트는 다른 발행기라 멈춰도 종료 요청이 기다리지 않음. 자동 재부착을 보내기 전에 세션이 끝났으면 `FAILED`가 아니라 처리한 것으로 남김 |
| 완료 결과 재시도 | `spring_client.py` | 1초, 3초 간격으로 3번 시도한 뒤 30초 간격으로 최대 10분 |
| 회차 좌표 재시도 | `pose_late_retry.py` | 완료 결과와 같은 간격. 못 보낸 좌표가 있으면 완료 결과를 그 뒤에 보냄 |
| 완료 결과 스레드 제한 | `callback_pool.py` | 스레드 10개로 처리하고 나머지는 큐에서 대기 |
| 회차 전송 순서 | `session_sender.py` | 세션별 큐에서 차례로 전송 |
| 낙관적 락 | `SessionService` | 완료 결과와 타임아웃이 겹치면 최대 3번 다시 저장 |
| 데드락 처리 | `savePoseDataBatch` | READ COMMITTED로 저장하고 데드락이 나면 최대 5번 재시도 |
| 요청 ID | `CorrelationIds`, `correlation.py` | `X-Request-Id`를 두 서버의 로그에 기록. `@Async`와 스케줄러에도 전달 |

### 전송에 끝까지 실패하면

| 방향 | 결과 |
|---|---|
| Spring → AI 종료 요청 | DB에 `FAILED`로 남음. 관리자가 확인하고 다시 전송 |
| AI → Spring 회차 좌표 | 10분 동안 다시 보낸 뒤 버림. 횟수는 맞지만 리포트에서 그 회차가 빠짐 |
| AI → Spring 완료 결과 | 10분 동안 다시 보낸 뒤 버림. 타임아웃이 되면 Spring이 저장된 회차로 리포트를 만듦 |

아웃박스는 메시지가 반드시 도착한다는 뜻이 아닙니다. 실패한 요청이 DB에 남아 확인하고 다시 보낼 수 있다는 뜻입니다. AI 서버는 보내지 못한 좌표와 완료 결과를 파일에도 남깁니다. 재시작하면 파일을 읽어 이어서 보내고, Spring이 받으면 지웁니다([AI 결과 파일 보관](../decisions/ai-result-spool.md)).

같은 종료 요청이 두 번 갈 수 있어 AI 서버는 이미 없는 세션에도 성공으로 응답합니다.

---

## 7. 실행 환경

| 서비스 | 포트 | 확인 방법 |
|---|---|---|
| `shadowfit-backend` | HTTP 8080, 관리 9090 | 9090의 `/actuator/health` |
| `shadowfit-ai` | HTTP 8000~8002 | `/health` |
| `ai-nginx` | 8000 | 앱의 좌표 요청과 Spring의 분석 요청을 워커로 전달 |
| `mysql` | 내부 3306 | `mysqladmin ping` |

- 컨테이너는 `shadowfit-net`에서 이름으로 통신합니다.
- 기준 영상은 `backend/data/reference-videos`를 함께 씁니다. 운영에서는 `REFERENCE_VIDEO_HOST_DIR`로 위치를 바꿀 수 있습니다.
- Prometheus가 Spring과 AI 워커 3개, MySQL의 지표를 모읍니다. `obs` 프로파일을 켜야 실행됩니다.
- 스키마는 Flyway로 관리합니다. 부하 테스트용 데이터(`mysql/dev-seed.sql`)는 마이그레이션에 넣지 않았습니다.

| 라이브러리 | Spring | AI 서버 |
|---|---|---|
| Protobuf | `protobuf-java` 4.36.2 | `protobuf` 4.25.9 |
| 관절 인식·비교 | — | `mediapipe` 0.10.21, `dtaidistance` 2.5.1 |

---

## 8. 변경할 때 확인할 곳

| 변경 | Spring | AI | proto 재생성 | DB | 배포 순서 |
|---|:-:|:-:|:-:|:-:|---|
| proto 필드 추가 | O | O | O | — | 한쪽만 먼저 배포해도 됨 |
| proto 필드 삭제, 타입 변경 | O | O | O | 확인 | 함께 배포 |
| 새 내부 요청 추가 | O | O | O | 확인 | 받는 쪽부터 권장 |
| `ExerciseReference` 컬럼 추가 | O | 필요하면 | — | O | Spring부터 |
| 내부 토큰, 내부 주소 변경 | 설정 | 설정 | — | — | 함께 배포 |
| 타임아웃 변경 | O | — | — | — | Spring만 |
| 완료 결과 재시도 변경 | — | O | — | — | AI만 |
| 새 종목 추가 | 마이그레이션 | 분석기 | — | O | AI부터 |

---

## 9. 남은 문제

- **AI 서버가 못 보낸 결과를 10분까지만 보관합니다.** 그 뒤에는 Spring이 저장된 회차로 리포트를 만듭니다. 호스트의 전원이 갑자기 꺼지면 마지막 몇 초의 파일도 잃을 수 있습니다.
- **진행 중인 세션을 다른 워커로 옮길 수 없습니다.** 담당 워커가 멈추면 다시 켜질 때까지 기다린 뒤 이어서 운동합니다.
- **종목을 `exercise_id`로 구분합니다.** Spring은 `exercise_code`도 보내지만 AI 서버가 아직 읽지 않습니다. 종목을 추가할 때 AI 서버의 표도 고쳐야 합니다.
- **기준 영상은 같은 호스트에서만 전달할 수 있습니다.** 서버를 나누려면 파일 저장 방식을 바꿔야 합니다.
- **두 서버의 Protobuf 버전이 다릅니다.** 메시지 형식은 호환되지만 버전을 함께 올리는 장치는 없습니다.
- **완료 결과를 오래 기다릴 때의 한계는 측정하지 않았습니다.** Spring이 멈추면 결과가 AI 서버의 큐에 쌓입니다.

---

## 10. 관련 문서

- [연동 방식 검토](../decisions/ai-backend-coupling.md)
- [아웃박스](../decisions/outbox-reliable-messaging.md)
- [세션 이어하기](../decisions/session-resume-and-ai-state.md)
- [완료 결과 재시도](../decisions/complete-callback-late-retry.md)
- [AI 워커 배정](../decisions/ai-sticky-routing.md)
- [스쿼트 횟수 측정](../decisions/squat-repetition-counting.md), [런지 횟수 측정](../decisions/lunge-repetition-counting.md)
- [API 설계](../07-api-design.md), [Docker 설정](../13-docker-setup.md), [세션 타임아웃](../15-session-timeout-guide.md)
