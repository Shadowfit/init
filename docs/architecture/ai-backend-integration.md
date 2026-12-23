# AI ↔ Backend 결합 현황

## 2026-12-20 추가: 사진 경로(`POST /pose`)와 세션별 검출기 풀 삭제

관절은 폰(웹은 브라우저)이 MediaPipe 로 찾아 `POST /api/v1/pose/frames` 로 묶어 보내고, AI 는 그 좌표로 판정만 한다(ADR-0014).
사진을 서버로 보내 AI 가 MediaPipe 를 돌리던 대체 경로 `POST /pose` 와 그 경로용 세션별 검출기 풀(#164)을 걷어냈다.
Spring 쪽 영향은 하나다 — **`StartAnalysis`·`ReattachAnalysis` 가 더는 «풀 소진»(`RESOURCE_EXHAUSTED` / `success=false`
«동시 세션 상한») 으로 거절하지 않는다.** proto·nonce·워커 라우팅(`X-AI-Worker`)·rep 전송·완료 콜백은 그대로다.
rep 완성 뒷처리는 `ai-server/app/api/endpoints/frame_common.py`(`finish_rep`)로 옮겼다. 앱이 실시간 분석을 못 돌리는 기기는
«지원하지 않는 기기» 안내를 띄운다(lite 모델 2fps 미만 — 사용자 결정 2026-12-20).

## 2026-09-17 추가: 스쿼트 반복 판정 통일

스쿼트(`exercise_id=1`)는 논문에서 제시한 무릎·고관절 단계와 초 단위 확인을 결합한
`SquatCounter`로 실시간·업로드 영상 횟수를 함께 판단한다. 완료 시 기존 rep 배치와
종료 콜백이 실행되며 nonce·proto·Spring 저장 구조는 유지된다. 업로드 영상
`quality_score`는 `null`이고 기존 실시간 `sync_rate`는 참고용 DTW 유사도다.
[근거·검증 한계](../decisions/squat-repetition-counting.md).

## 2026-09-17 추가: 전방 런지 횟수 측정

`exercise_id=2`는 전방 런지 분석기로 연결한다. 기준 좌표 없이 시작·재부착할 수 있으며,
기존 rep 배치와 종료 콜백으로 총 횟수를 저장한다. nonce·워커·proto 필드는 유지한다.
런지 HTTP 점수는 null이고, gRPC 기본 숫자 0은 Spring의 `repetition_only` 종목 판정으로
DB NULL로 변환한다(V22). SSE 점수는 nullable, 상세 리포트는 `scoreAvailable`로 구분한다.
좌우 횟수는 살아 있는 AI 세션에서 유지되며 프로세스 재시작 이전 기록은 좌우 미상으로 표시한다.
근거·단계·배포 순서는 [전방 런지 구현 문서](../decisions/lunge-repetition-counting.md)를 참조한다.

마지막 업데이트: **2026-12-20** (사진 경로·검출기 풀 삭제 — 맨 위 단락. 그 전: 2026-10-20 두 갈래 병합 — 09-17 스쿼트 판정 통일·전방 런지 추가 + 09-23 §6 아웃박스 — 송신 예외도 재시도 상한 안으로, #759. 그 전: 09-06 §3-2 RPC별 stub 종류 정정 — 대규모 반영은 2026-08-08, §0 참조)
범위: `ai-server/` (Python, FastAPI + gRPC) ↔ `backend/` (Spring Boot, Java/Kotlin)
목적: 현재 어떻게 결합돼 있는지 사실만 정리한 스냅샷. 트레이드오프·대안 비교는 [`docs/decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md) 참조.

---

## 0. 🔴 2026-08-08 갱신 — 이 문서가 2.5개월 뒤처져 있었다

2026-05-23 판을 마지막으로 멈춰 있었고, 그 사이 결합면(`proto`·`ai-server`·gRPC 경로)에 **커밋 21건**이 들어갔다. 특히 **송신 경로의 전달 의미론이 바뀐 것**(dual-write → outbox)이 반영되지 않아 아래 §1·§6·§9 가 실제와 어긋나 있었다.

| 반영한 것 | 어디 |
|---|---|
| **아웃박스** — 세션 종료 통보가 at-most-once → **상한 있는 재시도**(유실이 «조용히» 에서 «조회 가능» 으로) | §1 · §4 중단 · §6 · §9 |
| **회복탄력성** — gRPC deadline + Resilience4j 서킷브레이커 | §1 · §6 |
| **관측성** — correlation id 가 gRPC 양방향·`@Async`·스케줄러를 넘어 전파 | §1 · §6 |
| **`ReattachAnalysis`** — AI 상태 소실 시 세션 이어하기 (RPC 신설) | §3 · §4 재부착 |
| **`ReportFeedbackBatch`** — proto·Spring 수신부는 있는데 **AI 가 안 부른다** | §3 · §9 |
| ~~**`user.proto`/`UserService`** — 선언만 있고 **양쪽 다 구현·호출 없음**~~ → **삭제됨(2026-08-12, #133)** | §3 · §9 |
| 라이브러리 버전 드리프트 (gRPC 1.62.2→1.83.1 등) | §7 |
| Flyway·관리포트 9090·관측 스택 | §7 |

⚠️ **이 문서는 «현황 스냅샷»이라 날짜 박힌 기록 보존 규칙의 예외**다 — 낡은 서술은 취소선이 아니라 **교체**한다. 변화 과정은 [`ai-backend-changelog.md`](./ai-backend-changelog.md)·[`ai-backend-monthly-log.md`](./ai-backend-monthly-log.md) 가 담는다.

---

## 1. 결합 형태 요약

| 차원 | 현재 방식 |
|------|---------|
| 통신 프로토콜 | gRPC (양방향, 동기 unary RPC) |
| 스키마 공유 | 루트 `proto/exercise.proto` **한 벌** (2026-09-11 단일화 — 그 전엔 양쪽에 동일 파일 중복). `user.proto` 는 아무도 안 써서 2026-08-12 삭제 — #133 |
| 인증 | 내부 공유 토큰(`INTERNAL_API_TOKEN`) 기반, gRPC metadata `Authorization: Bearer …` |
| 네트워크 | Docker Compose `shadowfit-net` 브리지, 컨테이너명 DNS |
| 호출 패턴 | Spring → AI: RPC마다 다르다 — §3-2 참조 / AI → Spring: 콜백 (3회 재시도) |
| **전달 의미론 (Spring → AI 종료 통보)** | **아웃박스 + 발행기 폴링 = «상한 있는 재시도»**(기본 10회, 초과 시 터미널 `FAILED`). 🔴 **전달 보장이 아니다** — 의도를 DB 에 보존하고 실패를 조회 가능하게 만든다. `effectively exactly-once` 는 *전달이 성공한 건에 한해*, 그리고 AI `StopAnalysis` 가 멱등하다는 전제에서만 성립 (2026-07-29) |
| **회복탄력성** | 모든 Spring → AI 호출에 **gRPC deadline**(`withDeadlineAfter`) + **Resilience4j 서킷브레이커**(`aiServer`) |
| **관측성** | **correlation id** 가 HTTP(`X-Request-Id`) → MDC → gRPC 메타데이터(`x-request-id`) → FastAPI `ContextVar` 로 전파. 커스텀 지표 9종 |
| 상태 저장 | AI: in-memory `SessionState`, Spring: MySQL (`Session`, `PoseData`, `ExerciseReference`). **소실 시 `ReattachAnalysis` 로 복구 가능**(2026-07-31) |
| 동시성 | Spring `Session` 엔티티에 `@Version` 낙관적 락, 충돌 시 3회 재시도 |

---

## 2. 컴포넌트 구성

```
┌─────────────────────┐    REST API (8080)     ┌──────────────────┐
│  Frontend (RN)      │ ─────────────────────► │                  │
│                     │                         │   shadowfit-     │
└─────────────────────┘                         │   backend        │
                                                │   (Spring Boot)  │
                          gRPC StartAnalysis    │                  │
                          gRPC ReattachAnalysis │  - REST  8080    │
                          gRPC StopAnalysis ⚠   │  - gRPC  6565    │
                       ┌─────────────────────►  │  - 관리  9090    │
                       │                        │                  │
                       │                        └───────┬──────────┘
                       │                                │ JDBC
                       │                                ▼
                       │                        ┌──────────────────┐
                       │                        │ shadowfit-mysql  │
                       │                        │ (MySQL 8.0)      │
                       │                        │  + outbox_events │
                       │                        └──────────────────┘
              ┌────────┴─────────┐
              │  shadowfit-ai    │  gRPC SavePoseDataBatch (실시간 콜백)
              │  (FastAPI)       │  gRPC CompleteAnalysis  (종료 콜백, 3회 재시도)
              │                  │  gRPC ExtractReferenceData (관리자, 비동기)
              │  - HTTP 8000     │ ──────────────────────────────────────►  (backend:6565)
              │  - gRPC 8585     │
              │  MediaPipe 0.10  │  ✗ ReportFeedbackBatch — 수신부만 있고 안 부른다 (§3-1)
              └──────────────────┘
```

⚠️ **`StopAnalysis` 만 화살표의 의미가 다르다.** Spring 코드가 직접 부르는 게 아니라 `outbox_events` 를 거쳐 `OutboxPublisher` 가 폴링해 보낸다(§4 중단). 나머지 Spring → AI 호출은 호출 스레드에서 바로 나간다.

Docker 네트워크는 `shadowfit-net` 브리지 한 개. 외부 노출은 backend REST(8080)만, gRPC(6565)·관리포트(9090)·AI HTTP(8000)/gRPC(8585)는 컨테이너 내부 전용 — **9090 은 dev compose 에서만 호스트에 열리고, 그것도 `127.0.0.1` 로 묶여 있다**(2026-08-08, #128).

---

## 3. gRPC 인터페이스

스키마 파일: 루트 `proto/exercise.proto` 한 벌.
- backend: Gradle protobuf 플러그인이 `../proto` 를 읽어 빌드마다 생성 (`build.gradle` sourceSets.main.proto)
- ai-server: 이미지 빌드가 같은 파일로 생성. 로컬·pytest 는 커밋된 `ai-server/exercise_pb2*.py` — 변경 시 `ai-server/scripts/gen_proto.sh` 로 재생성해 같이 커밋 (CI 가 대조)
- 두 Dockerfile 의 빌드 컨텍스트가 저장소 루트인 이유가 이것이다

`ExerciseService` 정의된 RPC — **8개** (2026-05-23 판에는 5개만 적혀 있었다, 2026-10-21 `SaveRejectedAttempt` 추가):

| RPC | 방향 | 호출자 | 수신자 | 용도 |
|-----|------|--------|--------|------|
| `ExtractReferenceData` | Spring → AI | `ExerciseAnalysisService.extractReferencePoses` ← `ReferenceVideoService.upload`(관리자 mp4 업로드) | `ExerciseServicer.ExtractReferenceData` | **공유 볼륨의 영상 파일 경로**에서 기준 포즈 추출을 **접수**(§3-3). ~~YouTube URL~~ — 필드 이름만 `youtube_url` 이고 AI 는 http(s) 를 거부한다 |
| `StartAnalysis` | Spring → AI | `ExerciseAnalysisService.sendAnalysisRequestToFastApi` | `ExerciseServicer.StartAnalysis` | 세션 시작 + 기준 좌표 전달 |
| **`ReattachAnalysis`** 🆕 | Spring → AI | `ExerciseAnalysisService.reattachSession` | `ExerciseServicer.ReattachAnalysis` | **이미 `IN_PROGRESS` 인 세션의 AI 상태를 DB 값으로 되살린다.** 2026-07-31 신설(#59 2단계) |
| `StopAnalysis` | Spring → AI | **아웃박스 발행기**(`OutboxPublisher`) ← `ExerciseAnalysisService.stopAnalysis` 가 이벤트만 적재 | `ExerciseServicer.StopAnalysis` | 사용자 중단 신호. **호출자가 바뀌었다** — §4 중단 |
| `SavePoseDataBatch` | AI → Spring | `spring_client.report_pose_data_batch` (트리거: rep 완성 시) | `ExerciseGrpcService.savePoseDataBatch` | rep 단위 실시간 포즈 데이터 저장. **프론트가 `POST /pose/frames` 로 좌표를 보내야 동작** |
| **`SaveRejectedAttempt`** 🆕 | AI → Spring | `spring_client.send_rejected_attempt` (트리거: 미인정 시도 — 내려갔다 올라왔지만 1회로 인정되지 않음) | `ExerciseGrpcService`(미인정 시도 저장) | **미인정 시도 1건 요약**(사유·싱크로율·가장 깊은 순간의 무릎·체간·시각·좌표)을 `exercise_rejected_attempts`(V35)에 멱등 저장(세션·번호 유일). 횟수엔 안 들어가고 리포트 점수·회차 막대에만 들어간다. 2026-10-21 — `SavePoseDataBatch` 플래그가 아니라 별도 RPC 인 이유는 [changelog 2026-10-21 (3)](./ai-backend-changelog.md) |
| `CompleteAnalysis` | AI → Spring | `spring_client.report_complete_analysis` | `ExerciseGrpcService.completeAnalysis` | 세션 종료 + 최종 통계 전달 (핵심 콜백) |
| **`ReportFeedbackBatch`** ⚠️ | AI → Spring | **없음 — 아무도 안 부른다** | `ExerciseGrpcService.reportFeedbackBatch` → `FeedbackLogService` | TTS 피드백 발화 이벤트 batch 저장. **수신부만 있는 반쪽 경로**(§3-1) |

### 3-1. ⚠️ 선언돼 있지만 흐르지 않는 두 경로

이 문서가 «현황»을 말하므로 **선언과 실제 사용을 구분해 적는다.**

| | 상태 | 근거 |
|---|---|---|
| **`ReportFeedbackBatch`** | **반쪽** — proto 양쪽 ✅ · Spring 수신부 ✅([`ExerciseGrpcService.java:120`](../../backend/src/main/java/com/shadowfit/service/exercise/ExerciseGrpcService.java)) · **AI 호출부 ❌** | `ai-server/app/grpc/spring_client.py` 가 부르는 것은 `report_pose_data_batch`·`report_complete_analysis` **둘뿐**이고, `ai-server/` 전체에 `FeedbackBatch` 사용처가 0건이다 |
| ~~**`user.proto` / `UserService.GetUserInfo`**~~ | **삭제됨 (2026-08-12, #133)** | 선언은 `backend/src/main/proto/user.proto` 에만 있었고 **양쪽 어디에도 구현·호출이 없었다**(전 저장소 검색 0건). `ai-server/app/proto/` 에는 파일 자체가 없었다 — 한 번도 양쪽 계약이 된 적이 없다. 지우는 쪽으로 닫았다 |

> 📌 **`ReportFeedbackBatch` 는 이미 알려진 갭이다** — [`../tasks/30-ai-remaining-work.md`](../tasks/30-ai-remaining-work.md) §1 이 *"결함 분류 → 송신 통째로 미구현, 1순위"* 로 잡아뒀다. *"proto·테이블·시드가 다 있는데 AI 가 안 불러서 TTS 피드백 기능 전체가 시연용 더미로만 존재한다."* 이 문서에는 그 사실이 없어서, **결합 구조만 보면 동작하는 경로처럼 보였다.**
>
> ✅ **`user.proto` 는 2026-08-12 에 삭제됐다(#133).** 「지우거나 쓰거나 정하는 게 맞다」는 위 판단을 **지우는 쪽**으로 닫은 것이다. 근거: 전 저장소에서 구현·호출 0건이고 `ai-server` 쪽엔 파일 자체가 없어 한 번도 계약이 된 적이 없다. 그때까지 Java 클래스(`UserProto`·`UserServiceGrpc` 등)가 빌드마다 생성되고 있었고, 그게 다음 사람에게 "닉네임은 gRPC 로 가져오나?" 를 의심하게 만드는 비용이었다.

### 3-2. RPC별 stub 종류 (동기/비동기) — 왜 다른가 🆕 (2026-09-06)

§1의 "gRPC (양방향, 동기 unary RPC)"는 **요청/응답 모양**(스트리밍이 아니라 단건 요청-단건 응답)을 말하는 것이지, **클라이언트가 응답을 어떻게 기다리는가**와는 별개다. `ExerciseAnalysisService`는 비동기 스텁(`getAuthenticatedStub()`, `StreamObserver` 콜백)과 블로킹 스텁 둘 다 갖고 있고, RPC마다 다르게 골라 쓴다.

| RPC | stub | 근거 | 왜 |
|---|---|---|---|
| `StartAnalysis` | **비동기** (`StreamObserver`) | `ExerciseAnalysisService.java:214-224,407` | 성공/실패와 무관하게 클라 행동이 같다 — 프론트는 어차피 `/pose/frames` 좌표 전송을 시작한다. 실패는 별도 경로로 보상한다: 서킷 OPEN·gRPC 에러 시 `markAsFailedIfStillInProgress`가 세션을 즉시 `FAILED`로 되돌려 사용자를 풀어준다(`:400,435`) |
| `ReattachAnalysis` | **동기** (blocking stub) | `ExerciseAnalysisService.java:456-460` 주석 | 응답 자체가 분기 조건이다 — "이어할 수 있는지"에 따라 클라가 프레임을 보낼지 새로 시작할지 정하므로 fire-and-forget이 성립하지 않는다 |
| `StopAnalysis` | **동기** (blocking stub — 2026-07-29 아웃박스 도입 시 async 스텁에서 전환) | [`../decisions/outbox-reliable-messaging.md`](../decisions/outbox-reliable-messaging.md) §4-2-1 | `OutboxPublisher`가 SENT/RETRY/FAILED 3분류를 판단하려면 결과를 반환값으로 받아야 한다. 발행기는 `@Scheduled` 전용 스레드라 블로킹돼도 요청 처리량에 영향이 없다 |

> 🔴 **정정 — "Spring → AI 호출은 전부 비동기"가 아니다.** 이전 판(§1 옛 서술)의 "Spring → AI: 비동기(`@Async`, 202 Accepted)"는 `StartAnalysis`(세션 시작) 하나만 정확히 설명한다. `@Async`는 **REST 응답을 막지 않는다**는 뜻이지 **그 안에서 나가는 gRPC 호출이 비동기 스텁**이라는 뜻이 아니다 — 실제로 `ReattachAnalysis`는 REST 요청 스레드가 gRPC 응답을 동기로 기다리고, `StopAnalysis`는 아웃박스 발행기 스레드가 동기로 기다린다. §1 "호출 패턴" 행은 이 절을 가리키도록 고쳤다.

### 3-3. `ExtractReferenceData` — proto 밖 계약 두 개 🆕 (2026-09-17, 관리자 mp4 업로드)

`POST /admin/exercises/{id}/reference-video` 가 이 RPC 의 실사용 호출자다. 계약 중 proto 에 없는 것이 둘이다 — 둘 다 컴파일·CI 가 못 지키므로 여기 적는다.

| 계약 | 내용 | 어긋나면 |
|---|---|---|
| **① 경로 = 공유 bind mount** | Spring 이 `reference-video.dir`(compose: `/data/reference-videos`) 아래 `{exerciseId}/{uuid}.mp4` 로 쓰고, gRPC 에는 `reference-video.ai-dir + 상대경로` 를 `youtube_url` 에 실어 보낸다. AI 는 그 문자열을 **그대로 열고** 없으면 즉시 `success=false`. compose 는 같은 호스트 폴더 `./backend/data/reference-videos` 를 backend(rw)·ai(ro) 에 마운트한다. 호스트 `bootRun` + AI 컨테이너 조합은 `REFERENCE_VIDEO_AI_DIR=/data/reference-videos` 하나만 주면 된다 | AI 로그 «기준 영상 파일이 없다». Spring 은 «접수 실패» 로그만 남기고 DB 경로는 이미 커밋된 상태 |
| **② 응답 = 접수, 저장 = 역호출** | AI 는 원격 URL·파일 존재만 검사하고 **즉시** 반환한다(`extracted_poses` 항상 빈 값). 추출은 프로세스당 1스레드 FIFO 풀(`reference-extraction`)에서 돌고, 끝나면 AI → Spring `ExtractReferenceData`(같은 이름, 역방향) 로 `saveReferencePoses` 가 정답지를 **교체**(#220)한다. 예전엔 추출을 끝내고 응답했는데 Spring 의 5초 데드라인(`GRPC_CALL_TIMEOUT_SECONDS`)에 걸려 **성공한 추출이 서킷브레이커 실패로 집계**됐다(윈도 10·최소 5·50% — 업로드 5번이면 그 채널의 라이브 세션까지 거부) | 202 를 받았는데 좌표가 안 바뀐다 → 관리자 화면의 «마지막 등록 상태»(③)를 볼 것. 자세한 원인은 AI 로그의 `[#192]` 줄 |
| **③ 실패도 같은 역호출로** 🆕 (2026-10-21) | 추출이 실패하면 AI 가 같은 역방향 `ExtractReferenceData` 에 **`error_message`(ExtractRequest 5번) 를 채우고 `extracted_poses` 를 비워** 보낸다 — 문구는 관리자에게 그대로 보이는 한국어(«영상에서 사람을 찾지 못했어요…» 등, `exercise_servicer.py` 상수). Spring 은 `exercises.reference_extraction_status`(V34) 를 업로드 때 `EXTRACTING`, 성공 역호출 `READY`, 실패 역호출·접수 거부(`success=false`)·gRPC 오류·서킷 열림 `FAILED` 로 남기고, **실패 때는 기존 기준 좌표를 건드리지 않는다**. 역호출이 아예 안 오면 읽을 때 10분 넘은 `EXTRACTING` 을 `FAILED` 로 보고한다(저장값은 그대로). 3D 마네킹 등록(`PUT …/reference-poses`, RPC 없음)은 바로 `READY` | 업로드 뒤 상태가 `EXTRACTING` 에 머문다 → 10분 뒤 «AI 응답이 10분 넘게 없어요». AI 가 구버전이면(필드 5 모름) 실패는 예전처럼 침묵하고 이 경로로 정리된다 |

**업로드 영상은 «기준 모드» 로 읽는다** (2026-10-21, `analyze_video(…, reference=True)`) — 사용자 프레임용 필터(화면 중앙 ROI·몸 너비 0.1~0.34·벌린 다리 = 런지 오인 거부)를 끄고 한 사람·전신 가시성 검사만 남긴다. 관리자가 올리는 영상은 사람이 고른 시범이라 오검출 방어보다 «반복을 찾는 것» 이 중요해서다. 그 대신 Spring 이 저장된 좌표에서 AI 와 같은 방식(2D·비율 보정)으로 **최저 무릎각과 깊이 판정**(60° 미만 `STRICT` · 95° 초과 `LENIENT`)을 계산해 `GET /admin/exercises/{id}/reference` 로 보여준다 — 기준이 후하거나 깐깐하면 관리자가 등록 직후 안다. 실측: 3D 마네킹을 45° 에서 찍은 영상은 최저 무릎 107.6°(`LENIENT`), 마네킹 관절을 직접 넣은 기준은 71.3°(`OK`).

**전제 — 같은 호스트.** ①은 Spring 과 AI 가 한 머신에 있을 때만 성립한다(현 compose·EC2 측정 구성 모두 동거). 호스트를 나누면 gRPC bytes 가 아니라 **오브젝트 스토리지**로 바꿔야 한다 — 영상은 «보관·교체» 대상이라(`exercises.reference_video_path`, V23) 전달만 해결하는 방식으로는 부족하다.

**알려진 한계 — 비용은 바이트가 아니라 프레임 수.** 크기 상한 50MB(`spring.servlet.multipart.max-file-size`, 근거는 application.yml 주석)는 1080p 30초 가정이지만 480p 저비트레이트면 같은 50MB 가 ~200초·6,000프레임이다. 추출은 라이브 세션과 **같은 프로세스**(라우팅 키 = exerciseId → 항상 같은 워커)에서 돌아 GIL 을 나눠 쓴다 — 그 워커에 붙은 세션은 추출 동안 느려진다. 영상 길이 상한은 없다.

Spring 쪽 트랜잭션 경계(`ReferenceVideoService`): 서킷 확인 → 파일 저장(tx 밖) → `attachReferenceVideo`(tx: 경로 갱신 + `@CacheEvict`) → **afterCommit** 에서 gRPC 발사·이전 파일 삭제 → tx 실패 시 새 파일 삭제(보상). gRPC 를 tx 안에서 쏘지 않는 이유는 `startAnalysis` 와 같다(커넥션 점유·롤백 뒤 콜백).

핵심 메시지:
- `AnalyzeRequest`: `exercise_id(int64)`, `session_id(int64)`, `reference_poses(PoseDataRequest[])`, `persona`(피드백 말투만 — 판정엔 안 쓴다), `session_nonce`, **`exercise_code`·`target_reps_per_set`·`target_sets`** (2026-09-22, §3-4), `depth_mode`(10), **`sync_good_threshold`(11)·`sync_warn_threshold`(12)** (2026-10-21, §3-4)
- `ExtractRequest`(AI → Spring 역호출): `exercise_id`, `extracted_poses`, `exercise_code`(4), **`error_message`(5)** — 비어 있지 않으면 추출 실패(§3-3 ③)
- `SessionCompleteRequest`: `session_id(int64)`, `total_reps(int32)`, `avg_sync_rate(double)`, `max/min_sync_rate(double)`, `calories_burned(double)` — **Spring 은 `calories_burned` 를 읽지 않는다**(2026-10-21). AI 는 체중을 몰라 늘 0 을 보냈고, 이제 Spring 이 회원 체중 × 운동 시간 × MET 3.0(`CalorieEstimator`)으로 계산한다. 싱크 통계도 이미 AI 값이 아니라 `pose_data` 에서 집계한다(#75)
- `PoseDataRequest`: `timestamp_sec(double)`, `joint_coordinates(string=JSON)`, `sync_rate(double)`, `feedback_message(string)`

`SessionStatus` enum: `IN_PROGRESS=0`, `COMPLETED=1`, `FAILED=2`.

### 3-4. 종목 코드·세트 목표 — Spring 이 실어 보내고 AI 는 아직 안 읽는다 🆕 (2026-09-22, 런지·세트 ②)

`AnalyzeRequest(7·8·9)`·`ReattachRequest(8·9·10)` 에 `exercise_code`·`target_reps_per_set`·`target_sets`, `ExtractRequest(4)` 에 `exercise_code` 가 붙었다([`../decisions/lunge-and-set-backend.md`](../decisions/lunge-and-set-backend.md) §4 ②, [`../handoff/ai-lunge-and-sets-proto.md`](../handoff/ai-lunge-and-sets-proto.md)).

| 필드 | 출처(Spring) | AI 가 할 일 (미착수) |
|---|---|---|
| `exercise_code` | `exercises.code`(V25) 저장값 그대로 — `"SQUAT"`. NULL 이면 빈 문자열 | 분석기 레지스트리 키로 쓴다. 지금은 `_EXERCISE_ID_TO_TYPE={1:"squat"}` DB id 표 — 빈 문자열이면 그 표로 폴백. `ExtractReferenceData` 의 `analyze_video(path,"squat")` 하드코딩도 이 값으로 |
| `target_reps_per_set` | `exercise_sessions.target_reps_per_set`(V26) — body 또는 추천 공식. 0 = 없음 | «n세트 완료» TTS cue, `ReportFeedbackBatch.set_no`. **세트 저장·집계는 Spring 이 `pose_data` 로 하므로 AI 는 세트를 기억할 필요가 없다** |
| `target_sets` | 사용자 값만. 0 = 열린 세트 | «마지막 세트» cue |
| `depth_mode` (AnalyzeRequest **10** · ReattachRequest **11**) | `exercise_sessions.squat_depth_mode`(V29) — `"FULL"`·`"HALF"`, 빈 문자열이면 FULL | 스쿼트 깊이 판정 기준 선택(SquatCounter). 번호가 10·11 인 이유는 [changelog 2026-10-20](./ai-backend-changelog.md) — 두 갈래가 7번을 다르게 써서 병합 때 뒤로 옮겼다 |
| `sync_good_threshold` · `sync_warn_threshold` (AnalyzeRequest **11·12** · ReattachRequest **12·13**) 🆕 2026-10-21 | `exercises.sync_good_threshold`·`sync_warn_threshold`(V34, 기본 80·60, 관리자 PATCH `/thresholds` `{good, warn}`). 세션 시작·재부착 응답에도 같은 값이 실려 앱의 색·진동이 같은 기준을 쓴다 | **읽는다(완료)** — `resolve_sync_thresholds` 가 0·범위 밖·`warn ≥ good` 이면 80·60 으로 바꾸고 경고 로그. `SessionState` 에 저장해 `_summarize_rep` 이 «자세 양호(≥good) / 자세 보정 필요(≥warn) / 즉시 자세 수정 필요» 를 가른다. 재부착은 살아 있는 세션 값을 덮지 않는다(`depth_mode` 와 같음). **페르소나별 상수 `SYNC_THRESHOLDS` 는 삭제** — [`../12-persona-difficulty.md`](../12-persona-difficulty.md) 머리말 |

- **한쪽만 배포돼도 안 깨진다** — proto3 기본값(`""`·`0`)이 «없음» 이고, AI 는 모르는 필드를 무시한다. 재생성된 `exercise_pb2.py` 는 커밋돼 있다(CI `ai-server-test.yml` 이 원본과 대조).
- **판정 기준 갱신은 아직이다** — 계약에 코드가 실려도 AI 가 안 읽으면 런지 세션은 여전히 id 표 밖이라 `StartAnalysis` 거절(#147 ㄷ). 갱신 트리거 1번(메시지 추가)에는 해당하고 5번(판정 기준)은 AI 쪽 작업 뒤에 온다.
- 값의 «단일 출처» 는 `ExerciseAnalysisService.SessionTargets.of(session)` — 시작(`startAnalysis` 가 커밋 전 엔티티에서 확정해 afterCommit 으로 넘김)과 재부착(`ReattachRequestBuilder`)이 같은 변환을 쓴다. nonce 를 한 곳에서 확정하는 것과 같은 이유.

---

## 4. 세션 라이프사이클

### 시작
1. 프론트 → `POST /exercises/sessions` (Spring REST)
2. `ExercisesController.startAnalysis` 수신
3. `SessionService.createSession` → DB에 `Session(status=IN_PROGRESS)` 생성, sessionId 즉시 반환 (202)
4. `@Async` 스레드에서 `sendAnalysisRequestToFastApi` 실행
5. DB에서 `ExerciseReference` 조회 → gRPC `StartAnalysis` 송신
6. AI: `ExerciseServicer.StartAnalysis` 수신 → 메모리 `SessionState` 생성 (thread-safe dict)

### 진행 중
- 프론트(폰·브라우저)가 MediaPipe 로 관절 좌표를 찾아 **`POST /pose/frames` (FastAPI HTTP) 에 묶음(5장 또는 330ms)으로 전송** (2026-12-20 부터 유일한 경로. 그 전에는 카메라 프레임을 base64 로 보내는 `POST /pose` 가 대체 경로로 있었다)
- AI: 분석기(`StreamingSquatAnalyzer`·런지)의 `process_frame` 가 촬영 시각(t_ms) 기준으로 rep 감지 (`app/api/endpoints/pose_frames.py`)
- rep 1회 완성 시 → `spring_client.report_pose_data_batch` 호출 → gRPC `SavePoseDataBatch` → Spring `pose_data` 테이블에 영속화 (`frame_common.finish_rep`)
- 프론트가 `/pose/frames` 를 호출하지 않으면 `pose_data` 테이블은 빈 채로 남음. 프론트 책임.

### 중단 — 🔄 아웃박스 도입으로 경로가 바뀌었다 (2026-07-29)

1. 프론트 → **`PATCH /sessions/{sessionId}/end`** (`SessionController.java:57`, 멱등 — 이미 종료된 세션 재호출도 200)
   🔴 **2026-08-08 정정**: 이 자리에 적혀 있던 `PUT /exercises/sessions/{id}/stop`(커밋 `143a2e4` 신설)은 **지금 컨트롤러에 없다** — 전 컨트롤러 `stop` 매핑 0건. 프론트도 `PATCH …/end` 를 부른다(`exercisesService.ts:23`).
   📌 **의도적 삭제였다** — [`../decisions/session-end-trigger.md`](../decisions/session-end-trigger.md) §박힌 코드(2026-05-26)가 *"`ExercisesController.stopSession`(`PUT …/stop`) **삭제**"* 를 기록하고 있다. **ET-H(단일 endpoint 분배자) 확정**의 일부다 — 클라는 `PATCH /sessions/{id}/end` **한 번만** 부르고 Spring 이 AI 통보를 분배한다. 즉 결정 문서는 처음부터 맞았고 **이 현황 문서만 2.5개월 안 따라왔다**
2. `ExerciseAnalysisService.stopAnalysis` — **gRPC 를 직접 부르지 않는다.** 세션 상태 변경과 **같은 트랜잭션**에서 `outbox_events(type=STOP_ANALYSIS, payload={sessionId})` 를 적재
3. `OutboxPublisher` — `@Scheduled` 폴링(기본 1초, `outbox.publisher.poll-interval-ms`)으로 `PENDING` 을 집어 gRPC `StopAnalysis` 송신. 실패하면 재시도(기본 상한 10회, `outbox.publisher.max-retry`) 후 `FAILED`
4. AI: `SessionState` 제거 + **콜백 풀**(`CallbackPool`, 스레드 상한 = `COMPLETE_CALLBACK_WORKERS`, 기본 `GRPC_MAX_WORKERS`)에 `_send_complete_analysis` 를 넣는다. 🔄 **2026-09-14(#614)**: 전엔 호출마다 `threading.Thread` 를 새로 만들었다 — Spring 이 느리면 콜백 하나가 재시도 3회×5초를 붙잡고 스레드가 수백 개로 불어(EC2 실측 90초에 450개 초과) `logging` 전역 락 경합으로 gRPC 워커 전체가 묶였다. 지금은 스레드 수가 고정이고 **넘치는 콜백은 큐에서 기다린다**(큐 깊이 = `shadowfit_ai_complete_callback_pending`)
5. AI: 누적 통계 계산 → `spring_client.report_complete_analysis` (gRPC `CompleteAnalysis`)
6. Spring: `ExerciseGrpcService.completeAnalysis` 수신 → `SessionService.completeSession`
7. Spring: `Session(status=COMPLETED, total_reps=…, avg_sync_rate=…)` 갱신

> 🔴 **왜 바꿨나 — dual-write 였다.** 예전 경로는 DB 커밋과 gRPC 송신이 별개 동작이라, 커밋은 됐는데 통보가 실패하면 **Spring 은 `COMPLETED` 인데 AI 에는 orphan 세션이 남았다.** `afterCommit` 으로 미뤄도 "커밋 후 송신 실패"는 그대로 남는다 — 유실을 **0으로 만들 수 없는 구조**였다. 아웃박스는 통보 의도를 DB 에 같이 커밋해 **재시도할 수 있게** 만든다 — ⚠️ 유실을 0 으로 만드는 게 아니라 **상한(10회)까지 자동 재시도하고, 넘으면 `FAILED` 로 남긴다.** 상세: [`../decisions/outbox-reliable-messaging.md`](../decisions/outbox-reliable-messaging.md).
>
> ⚠️ 재시도가 있으므로 **같은 통보가 두 번 갈 수 있다** — AI 측 `StopAnalysis` 가 멱등해야 성립한다(이미 없는 세션이면 성공 반환).

### 재부착 🆕 (2026-07-31, #59 2단계)

AI 컨테이너가 재시작되면 in-memory `SessionState` 가 사라지는데, Spring DB 에는 세션이 `IN_PROGRESS` 로 남는다. 그 간극을 메우는 경로다.

1. 프론트 → `POST /exercises/sessions/{id}/reattach` (`SessionController`)
2. `SessionService.findReattachableSession` — 소유자·상태 검증 후 DB 에서 재구성 재료를 읽는다
3. **트랜잭션을 닫고** gRPC `ReattachAnalysis` 송신 — DB 커넥션을 쥔 채 외부 호출을 기다리지 않는다(`ExerciseAnalysisService.reattachSession` 주석에 근거)
4. AI: 상태가 **이미 있으면 보존하고 성공 반환**, 없으면 DB 값으로 생성

> 📌 **`StartAnalysis` 와 왜 분리했나** — proto 주석이 직접 적어놨다: 이 RPC 의 계약은 *"있으면 보존"* 이고 정상 시작은 *"새로 만든다"* 라 **멱등 규칙이 정반대**다. 한 핸들러에 섞으면 **정상 시작 요청이 조용히 no-op** 이 될 수 있다. 상세: [`../decisions/session-resume-and-ai-state.md`](../decisions/session-resume-and-ai-state.md) §4-B.

`/exercises/sessions/{id}/complete` 는 제거됨 — 프론트가 직접 통계를 보내던 경로였고, AI 단일 진실 원칙으로 폐기. 엔드포인트는 `23c8953`(2026-07-11), 뒤에 남아 있던 서비스·DTO 는 이슈 #179 에서 걷어냈다.

### 타임아웃
- `SessionTimeoutScheduler` @Scheduled(fixedDelay=1분)
- `IN_PROGRESS` 세션 중 `startTime + expectedDurationMinutes + 30분` 초과 → `status=FAILED`
- AI 완료 콜백과 동시에 들어오면 `OptimisticLockingFailureException` 발생, 스케줄러가 양보 (AI 결과 우선)

---

## 5. 인증

- 양쪽 컨테이너 환경변수 `INTERNAL_API_TOKEN` 동일하게 주입 (`docker-compose.yml`)
- Spring 측: `InternalAuthInterceptor`(`backend/src/main/java/com/shadowfit/global/config/InternalAuthInterceptor.java`)
- AI 측: `AuthInterceptor`(`ai-server/app/grpc/server.py`)
- gRPC metadata `authorization: Bearer {token}` 불일치 시 `UNAUTHENTICATED`
- JWT(사용자 인증)와는 별개 채널. JWT는 프론트↔Spring REST에서만, 내부 토큰은 Spring↔AI gRPC에서만.

---

## 6. 동시성·신뢰성 메커니즘

| 메커니즘 | 위치 | 동작 |
|---------|------|------|
| Spring 비동기 호출 | `@Async sendAnalysisRequestToFastApi` | REST 응답을 막지 않고 gRPC 송신 (RPC별 stub 동기/비동기 차이는 §3-2) |
| AI thread-local MediaPipe | `mediapipe_detector` (커밋 `c7657f1`) | 분석기 인스턴스를 thread별로 분리, race 제거 |
| AI sync 분석 루프 | `pose_frames.py` (처음 `pose.py`, 커밋 `c7657f1`) | Spring 콜백 gRPC 블로킹을 async 이벤트 루프에서 분리 (`def` 핸들러 → threadpool) |
| AI 콜백 재시도 | `spring_client.report_complete_analysis` | 1초 → 3초 백오프, 최대 3회 |
| **AI 콜백 스레드 상한** 🆕 (2026-09-14, #614) | `app/grpc/callback_pool.py` · `exercise_servicer.get_complete_callback_pool` | 완료 콜백은 고정 크기 데몬 풀(기본 `GRPC_MAX_WORKERS`)에서 돈다. Spring 이 느려도 AI 의 스레드는 안 는다 — 대신 **큐가 는다**(`shadowfit_ai_complete_callback_pending`·`_in_flight`). 🔴 큐 상한은 없다: 버릴 후보가 없어서(유실 = 세션이 IN_PROGRESS 로 남음). Spring 장애가 AI 서버로 번지던 캐스케이드 경로를 끊는 것이지 전달 보장을 바꾸는 것은 아니다 |
| Spring 낙관적 락 재시도 | `SessionService.completeSession` | `@Version` 충돌 시 최대 3회 |
| 타임아웃 양보 | `SessionTimeoutScheduler` | AI 완료 콜백이 늦게 와도 충돌 시 AI 결과 우선 |
| **아웃박스 (상한 있는 재시도)** 🆕 | `OutboxPublisher` + `outbox_events` 테이블 | 종료 통보를 DB 에 같이 커밋 → 폴링 발행 → **재시도 상한 10회 초과 시 터미널 `FAILED`**(`AbstractOutboxPublisher.dispatchOne` 의 RETRY 분기). 🔴 **무한 재시도가 아니므로 «반드시 전달» 이 아니다**. 🔄 **2026-09-23(#759)**: 송신(`dispatch()`)이 **던진 예외**도 RETRY 로 세어 같은 상한을 쓴다 — 전엔 행을 `PROCESSING` 으로 두고 lease 회수에 맡겼는데 회수는 `retry_count` 를 안 올려, 영구 예외(NPE·잘못된 페이로드)가 상한 **밖에서** lease 주기마다 무한 반복했다. 결과 기록 단계(DB 쓰기) 예외만 여전히 회수 대기 |
| **gRPC deadline** 🆕 | `ExerciseAnalysisService` — 모든 스텁에 `withDeadlineAfter` | AI 가 hang 해도 호출 스레드가 무한 대기하지 않는다 |
| **서킷브레이커** 🆕 | Resilience4j `aiServer` 인스턴스 (`CircuitBreakerRegistry`) | AI 연속 실패 시 회로 개방 — 죽은 서버에 계속 밀어넣지 않는다 |
| **correlation id 전파** 🆕 | `CorrelationIdFilter` · `GrpcCorrelation{Client,Server}Interceptor` · `CorrelationIds` | HTTP `X-Request-Id` → MDC(`cid`) → gRPC 메타데이터 `x-request-id` → FastAPI `ContextVar`. `@Async`·스케줄러 경계도 넘긴다 |

> 🔄 **2026-05-23 판의 마지막 문장을 교체했다.** 그 판은 *"영구 큐를 쓰지 않음. AI 콜백이 3회 모두 실패하면 ERROR 로그만 남고 수동 복구 필요"* 라고 적었다. 지금은 **방향에 따라 다르다**:
>
> | 방향 | 전달 의미론 | 실패 시 |
> |---|---|---|
> | **Spring → AI** (종료 통보) | **상한 있는 재시도**(아웃박스, 기본 10회) — *at-least-once 는 전달이 성공한 건에 한해* | 상한까지 자동 재시도, 그 뒤 터미널 `FAILED`. **유실은 여전히 가능하지만 «조용히» 는 아니다** — 행이 남아 조회·재처리 가능 |
> | **AI → Spring** (완료 콜백) | 여전히 **최대 3회 후 유실** | ERROR 로그만. **수동 복구 절차 없음** — §9 |
>
> 🔴 **«한쪽이 닫혔다» 고 쓰면 과장이다** (2026-08-08 리뷰 지적 반영). 아웃박스가 바꾼 것은 **유실의 성질**이다:
>
> | | 이전 (dual-write) | 지금 (아웃박스) |
> |---|---|---|
> | 커밋 후 송신 실패 | **통보 의도가 사라진다** — 흔적 없음 | 의도가 행으로 남는다 |
> | 재시도 | 없음 | 자동, **상한 10회** |
> | 상한 초과 후 | — | 터미널 `FAILED` — **여전히 미전달이지만 조회 가능** |
> | 재처리 | 불가 | 가능(행이 있으므로) |
>
> 즉 **«유실 0» 이 아니라 «유실이 관측 가능해졌다»** 다. 지표 `shadowfit_outbox_pending` 의 **기울기**를 보는 이유가 이것이고, 🔴 **`FAILED` 를 사람이 보고 재처리하는 운영 절차는 아직 없다.**
>
> 카프카·RabbitMQ 같은 외부 브로커는 쓰지 않는다(아웃박스는 MySQL 테이블 + 스케줄러).
>
> ⚠️ **«유실 0» 은 실험 결과다.** [`../decisions/outbox-reliable-messaging.md`](../decisions/outbox-reliable-messaging.md) §6 의 실측은 *그 실험 조건에서 상한 안에 전부 전달됐다* 는 뜻이고, **운영 보장으로 인용하면 안 된다.**
>
> ⚠️ MDC 는 ThreadLocal 이라 스레드가 바뀌면 사라진다. 그래서 `@Async`·gRPC 콜백·스케줄러 경계마다 **명시적으로 넘긴다** — 실제로 2026-07-28 에 백그라운드 스레드 경계에서 끊긴 버그를 한 번 고쳤다(`bfa4d50`).

---

## 7. 인프라

`docker-compose.yml` 기준:

| 서비스 | 포트 노출 | 환경변수 (핵심) | 헬스체크 |
|--------|---------|---------------|---------|
| `shadowfit-mysql` | 내부 3306 | `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD` | `mysqladmin ping` |
| `shadowfit-backend` | 외부 8080, 내부 6565 | `DB_HOST`, `INTERNAL_API_TOKEN`, `AI_SERVER_HOST=shadowfit-ai`, `AI_SERVER_GRPC_PORT=8585`, `JWT_SECRET`, `OPENAI_API_KEY` | (별도 정의 시 추가) |
| `shadowfit-ai` | expose만 8000/8585 | `INTERNAL_API_TOKEN`, `POSE_MODEL_COMPLEXITY=1`, `BACKEND_URL=http://shadowfit-backend:8080/api/v1` | `urllib.request.urlopen('http://localhost:8000/health')` |

- 공유 bind mount `./backend/data/reference-videos` → backend `/data/reference-videos`(rw) · ai 같은 경로(ro). 관리자 기준 영상 전달 통로(§3-3 ①). prod compose 는 `REFERENCE_VIDEO_HOST_DIR` 로 호스트 쪽을 바꿀 수 있다

- 컨테이너간 DNS: `shadowfit-mysql`, `shadowfit-backend`, `shadowfit-ai`
- gRPC 주소 설정:
  - Spring: `application.yml` 의 `grpc.client.fastapi-client.address: static://shadowfit-ai:8585`
  - AI: `app/config.py` 의 `SPRING_GRPC_TARGET = "shadowfit-backend:6565"` (또는 환경변수)

라이브러리 (2026-08-08 `requirements.txt`·`build.gradle` 확인):
- AI: `mediapipe==0.10.21`, `opencv-python-headless==4.11.0.86`, `grpcio>=1.62.1`, **`protobuf==4.25.8`**, `dtaidistance==2.3.12`
- Spring: `grpc-{client,server}-spring-boot-starter:3.1.0.RELEASE`, **`io.grpc:* 1.83.1`**, **`protobuf-java 3.25.5`**

> 🔄 **버전 드리프트 정정.** 2026-05-23 판은 AI `protobuf 4.25.3` · Spring `io.grpc 1.62.2` / `protobuf-java 3.25.1` 로 적고 있었다. AI 쪽 protobuf 는 **DoS 취약점 대응으로 4.25.3 → 4.25.8**(`83ad508`, 2026-07-19), Spring gRPC 는 1.62.2 → 1.83.1 로 올라갔다.
>
> ⚠️ **양쪽 protobuf 메이저가 다르다**(AI 4.x / Spring 3.25.x). wire format 은 호환이지만 **같은 `.proto` 를 서로 다른 런타임으로 컴파일하고 있다**는 사실은 알고 있어야 한다 — 그리고 이 둘의 버전은 **아무 장치도 함께 올려주지 않는다**(§9 proto 중복과 같은 뿌리).

### 7-1. 이 문서에 없던 인프라 (2026-08 추가)

| | 내용 |
|---|---|
| **Flyway** | 스키마 마이그레이션 추적. 예전엔 docker initdb 가 `schema.sql` 을 한 번 실행하는 게 전부라 "이 DB 가 어디까지 갔는지" 기록이 없었다. 2026-08-01 도입(#115) — [`../decisions/schema-migration-tracking.md`](../decisions/schema-migration-tracking.md). ⚠️ `mysql/dev-seed.sql`(부하테스트용 세션 801 픽스처)은 **의도적으로 마이그레이션에서 제외** — 배포 환경에 가면 안 되는 데이터라, 부하테스트 전에 손으로 넣어야 한다 |
| **관리 포트 9090** | 액추에이터를 앱 포트(8080)에서 분리(`management.server.port`). `/actuator/prometheus` 를 인증 없이 열어야 하는데 8080 은 외부 노출이라 지표가 공개된다. 🔴 **보호 수단은 인증이 아니라 포트 경계 하나**다 |
| **관측 스택** | Prometheus + Grafana, compose profile `obs` (기본으로 안 뜬다) — [`../../monitoring/README.md`](../../monitoring/README.md). ⚠️ **ai-server 지표는 없다** — FastAPI 에 계측이 없어 타깃으로 넣지 않았다(넣으면 영원히 DOWN 인 타깃이 생긴다). 즉 **관측성은 지금 Spring 쪽만 덮는다** |

---

## 8. 변경 영향 매트릭스

| 변경 항목 | Spring 코드 | AI 코드 | proto 재생성 | DB 마이그레이션 | 동시 배포 |
|---------|-----------|-------|------------|---------------|---------|
| proto 필드 추가 | O | O | O | — | 권장 |
| proto 필드 삭제 | O | O | O | — | 필수 |
| proto 필드 타입 변경 | O | O | O | 데이터 검토 | 필수 |
| `ExerciseReference` 컬럼 추가 | O | O (송수신 코드만) | — | O | Spring 선행 |
| `INTERNAL_API_TOKEN` 변경 | env | env | — | — | 필수 |

| gRPC 포트 변경 | yml | config.py | — | — | 필수 |
| 타임아웃 정책 변경 | O | — | — | — | Spring만 |
| 콜백 재시도 정책 변경 | — | O | — | — | AI만 |
| 새 운동 종목 추가 (proto 변경 없이) | data.sql | analyzer 추가 | — | — | 권장 |
| 새 운동 종목 추가 (`exercise_type` 일반화) | O | O | O | — | 필수 |

---

## 9. 알려진 약점

- **proto 중복 파일** — 양쪽이 손으로 동기화. 한쪽만 바꾸면 런타임에 직렬화 실패까지 잡히지 않음. 실제로 2026-08-07 에 **머지로 계약 불일치 2건이 드러났다**(`e027889`).
- ⚠️ **`ReportFeedbackBatch` 가 반쪽이다** — proto·Spring 수신부·DB 테이블·시드까지 있는데 **AI 가 안 부른다.** TTS 피드백 기능 전체가 시연용 더미로만 존재한다(§3-1). [`../tasks/30-ai-remaining-work.md`](../tasks/30-ai-remaining-work.md) §1 이 1순위로 잡아둔 항목.
- ✅ **`user.proto`/`UserService` 는 삭제됐다(2026-08-12, #133)** — 선언만 있고 양쪽 다 구현·호출이 없었다(§3-1). Java 클래스가 계속 생성되던 것도 같이 사라졌다. **어느 문서에도 안 적혀 있던 것**이라 여기 처음 기록했고, 그 기록이 삭제 결정으로 이어졌다.
- **AI → Spring 완료 콜백은 Spring 이 느리면 «늦어진다»** (2026-09-14, #614) — 콜백 풀이 상한(기본 10)이라 그 이상은 큐에서 기다린다. Spring 이 아예 죽어 있으면 풀 하나가 건당 최대 ~17초(3회×5초+백오프)를 붙잡으므로 큐는 완료율만큼 쌓이고, Spring 이 돌아오면 순서대로 빠진다. 🔴 그동안 Spring 의 `SessionTimeoutScheduler` 가 먼저 세션을 `FAILED` 로 걷어갈 수 있다 — 그 경합의 결말은 §4 «타임아웃» 그대로(AI 결과 우선). 큐가 얼마나 오래 버티는지는 **실측 없음**.
- **양방향 모두 유실이 가능하다 — 성질이 다를 뿐이다.** AI → Spring 완료 콜백은 3회 실패 시 **흔적이 로그뿐**이고, Spring → AI 종료 통보는 상한 10회 초과 시 **`FAILED` 행으로 남는다**(§6). 🔴 **둘 다 «사람이 보고 재처리하는 절차» 는 없다.** «아웃박스로 닫혔다» 는 서술은 과장이라 걷어냈다(2026-08-08 리뷰).
- **AI in-memory 세션 상태** — AI 컨테이너 재시작 시 진행 중 세션 소실은 그대로다. ✅ 다만 **복구 경로가 생겼다** — `ReattachAnalysis`(§4 재부착)로 DB 값에서 되살릴 수 있다. ⚠️ **자동은 아니다** — 프론트가 재부착을 호출해야 하고, 아무도 안 부르면 결국 스케줄러가 `FAILED` 처리한다.
- **단일 AI 인스턴스 가정** — 메모리 `SessionState`가 인스턴스 로컬이라 수평 확장 불가. (재부착은 이 문제를 **줄이지 않는다** — 상태가 여전히 인스턴스 로컬이다.)
- **gRPC reflection / health check 표준 미적용** — 헬스체크는 AI HTTP `/health`만, gRPC 채널 상태는 별도 모니터 없음. ⚠️ 서킷브레이커가 회로를 열어도 **그 사실을 볼 지표가 ai-server 쪽엔 없다**(§7-1 — 관측 스택이 Spring 만 덮는다).
- **proto에 `exercise_type` 없음** — 스쿼트 외 운동 추가 시 proto + 양쪽 코드 변경 필요 ([[project_squat_first]] 결정으로 후순위).

---

## 10. 참고 파일

- 결합 결정·트레이드오프: [`docs/decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md)
- 폴더 구조: [`docs/02-folder-structure.md`](../02-folder-structure.md)
- API 설계: [`docs/07-api-design.md`](../07-api-design.md)
- Docker 셋업: [`docs/13-docker-setup.md`](../13-docker-setup.md)
- 세션 타임아웃: [`docs/15-session-timeout-guide.md`](../15-session-timeout-guide.md)
