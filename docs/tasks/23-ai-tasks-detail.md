# AI Server 작업 상세: AI-01 ~ AI-03

> ## 🔴 «전부 보류»는 오래된 판단이고, 가장 먼저 할 일은 이 목록에 없습니다 (2026-08-08)
>
> 아래 3건은 모두 **🟦 보류 / 의존: 새 운동 추가 결정**으로 적혀 있지만, [`30-ai-remaining-work.md`](./30-ai-remaining-work.md)에서 판단을 바꿨습니다. 시연용 동작에 추가 작업이 없다는 것이 보류한 이유였는데 이후 요구사항이 달라졌습니다. 2학기 계획에서 종목 추가를 Week 3~4로 정했고, TTS 피드백은 시연용 가짜 데이터로만 동작합니다. AI-01~03은 **보류할 일이 아니라 순서를 정해야 할 일**입니다.
>
> 🔴 **지금 AI 작업의 1순위는 이 문서에 없습니다.**
>
> | | 상태 |
> |---|---|
> | **자세 오류 분류 → `ReportFeedbackBatch` 전송** | 전부 구현 전. proto, Spring 수신 코드, DB 테이블, 초기 데이터는 있지만 **AI 서버가 호출하지 않습니다**(2026-08-08 확인, `ai-server/`에서 `FeedbackBatch` 사용 0건) |
>
> 이 문서는 2026-05-24에 *"시연용 동작에 추가 필요한 작업 없음"* 이라고 적었습니다. **다음 날(2026-05-25) `ReportFeedbackBatch` 요청서**([`../handoff/ai-tts-feedback-batch.md`](../handoff/ai-tts-feedback-batch.md))를 만들었지만 이 목록에 넣지 않았습니다. **AI-01~03 번호에 들어가지 않은 작업이 생겼고, «AI 작업은 거의 없음»이라는 내용이 2.5개월 동안 그대로 남았습니다.**
>
> 📌 **AI 서버의 남은 일은 [`30-ai-remaining-work.md`](./30-ai-remaining-work.md)**(2026-08-07 작성)를 기준으로 봅니다. 이 문서는 AI-01~03을 **시작할 때 필요한 자세한 내용**만 참고합니다.

마지막 업데이트: 2026-05-24 · 판단 정정: **2026-08-08**
출처: [`21-task-assignment.md`](./21-task-assignment.md) §3의 항목별 설명
범위: 작업마다 **어떤 파일을, 무엇을, 왜, 어디까지** 바꿔야 하는지와 현재 코드 상태를 적었습니다. 담당자(ai-server 원작자)가 읽고 바로 시작할 수 있는 단위로 나눴습니다.

> **정책** ([[feedback_minimize_python_changes]])
> ai-server는 다른 사람이 설계했습니다. 이 문서의 작업은 **원작자가 진행하거나, 진행 전에 사용자에게 확인**합니다. Spring 작업자가 임의로 바꾸지 않습니다.
>
> ~~**현재 상태**: 시연용 동작에 추가 필요한 작업 없음. 모든 항목은 [[project_squat_first]] 정책상 **새 운동 추가 결정 시점**까지 보류.~~
>
> 🔴 **위 «현재 상태»는 2026-05-24의 기록이며 지금 상태가 아닙니다**(2026-08-08). *"추가 필요한 작업 없음"* 은 두 가지가 틀렸습니다. ① 종목 추가를 2학기 Week 3~4로 정해 **AI-01~03은 보류가 아니라 순서를 정해야 할 일**입니다. ② 이 목록에 **없는 항목**(자세 오류 분류 → `ReportFeedbackBatch` 전송)이 AI 작업의 **1순위**입니다. 현재 상태는 [`30-ai-remaining-work.md`](./30-ai-remaining-work.md)에 있습니다.
>
> ⚠️ `project-squat-first` 정책은 계속 유효합니다. *"그래서 지금 할 일이 없다"* 는 결론만 바뀌었습니다.

읽는 법:
- **현재 상태**: 코드를 직접 확인한 결과(📁 = 있음, ❌ = 없음, ⚠️ = 일부 구현)
- **바꿀 파일**: 새로 만들거나 고칠 파일(파일:라인)
- **완료 기준**: 무엇이 되면 끝난 것으로 볼지
- **위험/의존**: 시작 전에 정해야 할 것

---

## AI-01: `ExtractReferenceData` 실제 구현 (YouTube 다운로드 + MediaPipe 추출)

**우선**: ⚪ | **추정**: 6h | **상태**: 🟦 보류 | **담당**: 원작자 | **의존**: 새 운동 추가 결정

### 현재 상태
- 📁 proto 정의: `ai-server/app/proto/exercise.proto:42-52`. `ExtractRequest{exercise_id, youtube_url, extracted_poses[]}` / `ExtractResponse{success, exercise_id, extracted_poses[]}`
- ⚠️ 구현: `ai-server/app/grpc/exercise_servicer.py:124-139`. **stub**이라 로그만 남기고 빈 배열을 반환
- ❌ YouTube 다운로드 라이브러리(`yt-dlp` / `pytube`)가 `requirements.txt`에 **없음**
- ❌ YouTube 다운로드용 임시 폴더와 캐시 정책 **없음**
- 📁 기존 기준 자세 생성: `ai-server/app/core/reference_builder.py`. **업로드한 로컬 영상**에서 rep 구간을 뽑아 평균을 냄(YouTube는 지원하지 않음)
- 📁 영상 처리: `ai-server/app/core/video_processor.py`. 로컬 파일을 받아 MediaPipe 좌표를 추출
- 📁 호출하는 곳(Spring): `service/exercise/ExerciseAnalysisService.java:extractReferencePoses`. 04-15 4eb153b에서 추가. **지금 호출하면 AI 서버가 빈 배열을 반환함**

### 바꿀 파일
1. `ai-server/requirements.txt`: `yt-dlp` 추가(`pytube`는 YouTube 차단에 잘 대응하지 못해 `yt-dlp` 추천)
2. `ai-server/app/core/youtube_downloader.py` 새로 작성
   - `download_to_tempfile(url: str) -> Path`: `yt-dlp`로 mp4를 저장하고, 호출한 쪽이 `finally`에서 삭제
   - 차단되거나 없는 URL 등의 예외 정의(`YoutubeDownloadError`)
   - 파일 크기 제한(예: 200MB)으로 너무 큰 파일을 받지 않게 함
3. `ai-server/app/grpc/exercise_servicer.py:124-139`: `ExtractReferenceData` 메서드 실제 구현
   - `youtube_downloader.download_to_tempfile(request.youtube_url)`
   - `video_processor.analyze_video(temp_path)` → landmarks 시퀀스
   - `reference_builder.build_reference_sequence(landmarks, exercise_type)` → rep 평균 좌표
   - `ExtractResponse(success=True, extracted_poses=[...])` 반환
   - 실패하면 `success=False`, gRPC `INTERNAL` 또는 `INVALID_ARGUMENT` 상태 코드
4. `ai-server/Dockerfile`: `yt-dlp`에 `ffmpeg`가 필요할 수 있음(`apt-get install -y ffmpeg`)
5. `ai-server/tests/test_extract_reference_data.py` 새로 작성
   - 정상 YouTube URL(짧은 공개 영상 1개로 고정), 잘못된 URL, 비공개 URL

### 완료 기준
- Spring에서 `extractReferencePoses`를 호출하면 AI 서버가 실제 좌표 배열을 반환
- 성공하든 실패하든 응답한 뒤 임시 mp4 파일이 남지 않음
- 단위 테스트 통과

### 위험/의존
- **YouTube ToS**: 다운로드가 약관에 맞는지 분명하지 않습니다. 시연/연구 용도라고 밝혀야 합니다.
- **저작권**: 운영자가 직접 등록한 기준 영상만 허용하는 정책을 추천합니다.
- **차단**: YouTube가 주기적으로 차단을 강화하므로 `yt-dlp` 버전을 고정하고 정기적으로 업데이트해야 합니다.
- **다운로드 시간**: 5분 영상도 30초+ 걸릴 수 있습니다. gRPC 제한 시간(Spring의 deadline)을 확인해야 합니다.
- **운동별 처리**: `reference_builder.build_reference_sequence`가 `exercise_type`을 받아 운동마다 rep 경계를 다르게 잡아야 합니다. → **AI-02를 먼저 해야 합니다.**

---

## AI-02: 런지·플랭크 분석기 추가

**우선**: ⚪ | **추정**: 운동당 4h+ | **상태**: 🟦 보류 | **담당**: 원작자 | **의존**: 새 운동 추가 결정

### 현재 상태
- 📁 스쿼트 분석기: `ai-server/app/core/squat_analyzer.py`(당시 236~330번째 줄)의 `StreamingSquatAnalyzer` 클래스
- 📁 운동 종류 인자: `StreamingSquatAnalyzer.__init__(exercise_type="squat", ...)`. 인자는 받지만 **실제로는 스쿼트만 처리**
- 📁 각도 정의: `ai-server/app/utils/constants.py`의 `EXERCISE_ANGLES` dict에 스쿼트만 있음
- 📁 각도 추출: `ai-server/app/core/angle_calculator.py:25-31`의 `extract_angles(landmarks, exercise_type)`가 `EXERCISE_ANGLES.get(exercise_type)`로 운동을 구분(일부는 이미 여러 운동에 쓸 수 있음)
- 📁 phase 전환: `squat_analyzer.py:91-100`에서 `knee_angle`의 standing/bottom threshold로 rep을 셈(스쿼트 전용)
- ⚠️ 운동 ID → exercise_type 변환: `exercise_servicer.py:69-70`에 **"squat"으로 고정**
- 📁 DTW/필터/감지기: `dtw_calculator.py`, `pose_filter.py`, `mediapipe_detector.py`는 **운동과 관계없어** 그대로 쓸 수 있음

### 바꿀 파일
1. `ai-server/app/utils/constants.py`: `EXERCISE_ANGLES`에 `"lunge"`, `"plank"` 추가
   - 런지: front knee angle, back knee angle, hip flexion
   - 플랭크: shoulder-hip-ankle 각도(몸이 일직선인지 측정)
2. **분석기를 나누는 두 가지 방법**

   **선택지 A: 클래스 분리 (추천)**
   - `ai-server/app/core/lunge_analyzer.py` 새로 작성: `StreamingLungeAnalyzer`
   - `ai-server/app/core/plank_analyzer.py` 새로 작성: `StreamingPlankAnalyzer`
   - `squat_analyzer.py`는 그대로 둠
   - `exercise_servicer.py`에서 `exercise_type`을 보고 클래스를 선택

   **선택지 B: 공통 클래스로 변경 (중복은 적지만 위험)**
   - `squat_analyzer.py` → `streaming_exercise_analyzer.py`로 이름 변경
   - phase 전환 코드를 운동별 strategy 패턴으로 분리
   - 기존 단위 테스트가 모두 영향을 받아 회귀 위험이 있음

3. `ai-server/app/grpc/exercise_servicer.py:69-70`: `exercise_type` 변환 함수 구현
   - 입력: `request.exercise_id`(Spring이 보냄)
   - 출력: `"squat"` / `"lunge"` / `"plank"`
   - 변환 기준: AI 서버의 dict에 고정(간단) **또는** Spring이 `exercise_type` 문자열을 함께 보내도록 proto 확장(B안, 두 서버의 결합도가 높아짐)
4. `ai-server/tests/test_lunge_analyzer.py`, `test_plank_analyzer.py` 새로 작성
   - 직접 만든 landmarks로 rep/hold를 정확히 세는지 확인

### 완료 기준
- Spring이 런지나 플랭크의 `exercise_id`로 세션을 시작하면 AI 서버가 맞는 분석기로 처리
- rep 수와 hold 시간이 정확함
- 기존 스쿼트 테스트가 모두 통과

### 위험/의존
- **플랭크는 rep으로 세기 어렵습니다.** "hold 지속 시간(초)"으로 재는 것이 자연스럽습니다. `PoseDataRequest` / `CompleteRequest`의 의미를 맞춰야 합니다(예: 플랭크에서는 `total_reps`를 `hold_seconds`로 사용?). → **두 서버 담당자가 합의할 사항**
- **선택지 A와 B 중 결정**: A는 중복이 있지만 위험이 적습니다. 시연용으로는 A를 추천합니다.
- **`exercise_id → exercise_type` 변환 위치**: AI 서버에 고정하면 빠르고, proto를 확장하면 결합도가 높아집니다. proto 확장이 더 깔끔하지만 양쪽을 함께 바꿔야 합니다(현재 proto를 맞추는 방법은 [`architecture/ai-backend-monthly-log.md`](../architecture/ai-backend-monthly-log.md) 참고).

---

## AI-03: 운동 세트 자동 구분 분석

**우선**: ⚪ | **추정**: 4h | **상태**: 🟦 보류 | **담당**: 원작자 | **의존**: BE-09와 협의 (proto / DB 양쪽)

### 현재 상태
- 📁 rep 세기: `squat_analyzer.py:290`의 `state.rep_count++`. **이미 구현**
- ❌ 세트 구분 **없음**. 멈춤이나 휴식을 감지하지 않음
- 📁 세션 상태: `ai-server/app/grpc/session_state.py:32-50`에 `rep_count`, `sync_rates[]`, `feedback_messages[]`가 있음. **`set_count`, `completed_sets[]`는 없음**
- ❌ proto의 `PoseDataRequest`·`CompleteRequest`에 세트 필드 **없음**
- 📁 움직임 기준 후보: `pose_filter.py`는 좌표를 부드럽게 만드는 코드. 멈춤 감지는 좌표 변화량을 이용해 따로 구현해야 함

### 바꿀 파일
1. **proto** (BE-09와 꼭 함께 진행, 양쪽 파일을 맞춤)
   - `backend/src/main/proto/exercise.proto` + `ai-server/app/proto/exercise.proto`
     - `PoseDataRequest`에 `set_index(5)`, `rep_index_in_set(6)` 추가
     - `CompleteRequest`에 `int32 total_sets`, `repeated SetMetrics sets` 추가(`SetMetrics{set_index, rep_count, avg_sync_rate, duration_sec}`)
2. `ai-server/app/grpc/session_state.py`: 필드 추가
   - `set_count: int = 1`
   - `completed_sets: list[SetMetrics] = []`
   - `last_motion_frame_index: int = 0`(멈춤 판정용)
   - `current_set_start_rep: int = 0`
3. `ai-server/app/core/squat_analyzer.py:278-293`: phase 전환 코드 확장
   - 새 상태 `"idle"` 추가
   - 움직임이 기준보다 작으면(예: 3초 동안 landmarks 변화량이 기준 미만) `idle`로 전환
   - `idle` → `ready`로 돌아올 때 세트 경계 판정 → `completed_sets.append(...)`, `set_count++`
4. `ai-server/app/grpc/spring_client.py:report_complete_analysis`: `total_sets`, `sets`를 채워 전송
5. `ai-server/app/grpc/exercise_servicer.py`: `SavePoseDataBatch`에서 `set_index`, `rep_index_in_set`을 채워 전송
6. `ai-server/tests/test_set_detection.py` 새로 작성
   - 직접 만든 시퀀스로 확인: rep 5개 → 5초 idle → rep 5개 → 세트 2개로 인식

### 완료 기준
- 세션이 끝나면 Spring이 `total_sets`, `sets[]`를 받음
- 각 PoseData를 `set_index`와 함께 DB에 저장
- 단위 테스트로 멈춤 감지 확인(rep 사이의 짧은 휴식은 같은 세트, 3초+ 휴식은 새 세트)

### 위험/의존
- **세트의 경계가 분명하지 않습니다.** 3초+ 멈춤, "다음 세트" 음성 명령, UI 버튼 중에서 골라야 합니다. → **시연용으로는 시간 기준이 자연스럽습니다.**
- **BE-09(백엔드 세트 컬럼)와 꼭 함께 진행해야 합니다.** proto를 한쪽만 바꾸면 통신이 깨집니다.
- **플랭크처럼 시간을 재는 운동에는 맞지 않습니다.** 플랭크의 "1세트"는 한 번 버틴 시간입니다. 운동마다 세트를 다르게 구분해야 하므로 AI-02와 협의합니다.
- **기준값을 조정하는 데 시간이 듭니다.** motion threshold는 실제 사용자 영상으로 측정해 정해야 합니다.

---

## 추천 순서 (보류를 풀었을 때)

1. **AI-02 먼저**: 분석기를 나눠야 AI-01의 `reference_builder`와 AI-03의 세트 구분도 운동마다 다르게 처리할 수 있습니다.
2. **AI-01**: YouTube 다운로드와 ExtractReferenceData를 완성합니다(AI-02의 `exercise_type` 구분 사용).
3. **AI-03**: proto 확장과 BE-09를 함께 진행해 세트를 자동으로 구분합니다.

---

## 시작 전에 정할 것

| 작업 | 결정 사항 | 추천 |
|------|---------|------|
| AI-01 | YouTube 다운로드 ToS / 저작권 정책 | 운영자가 등록한 URL만 허용 |
| AI-01 | gRPC deadline (긴 영상 처리) | 60초 + 별도 큐를 쓰는 비동기 처리 검토 |
| AI-02 | 분석기 분리(A) vs 공통 클래스(B) | A (클래스 분리, 회귀 위험 낮음) |
| AI-02 | `exercise_id → exercise_type` 변환 위치 | proto에 `exercise_type` 필드 추가 (Spring이 보냄) |
| AI-02 | 플랭크의 "rep" 의미 | `hold_seconds`로 정하고 proto 주석에 적음 |
| AI-03 | 세트 경계 | 3초+ 멈추면 새 세트 |
| AI-03 | BE-09와 proto를 함께 바꿀 일정 | 같은 PR/스프린트에 묶기 |

---

## 관련 문서
- [`21-task-assignment.md`](./21-task-assignment.md): 작업 분배표(AI-01~03 요약)
- [`22-backend-tasks-detail.md`](./22-backend-tasks-detail.md): BE-09(세트 도입)의 백엔드 작업
- [`20-feature-roadmap.md`](./20-feature-roadmap.md): PPT 요구사항과 코드 비교
- [`../architecture/ai-backend-integration.md`](../architecture/ai-backend-integration.md): 현재 연동 상태
- [`../architecture/ai-backend-monthly-log.md`](../architecture/ai-backend-monthly-log.md): proto 양쪽을 맞추는 방법(04-14 이후)
- `ai-server/docs/grpc_ai_server_design.md`: AI 서버 설계 문서(원작자 작성, e8e1b65)
