# AI 서버 변경 기록: 페르소나별 싱크로율 기준 연결

작성: 2026-07-22 · 재확인: 2026-08-08(코드와 일치, 고칠 내용 없음)

대상: **AI(FastAPI) 담당자**. Python 코드 변경을 최소로 줄이던 방침을 2026-07-22에 완화하면서([`feedback_minimize_python_changes`]) 백엔드 담당자가 Claude와 함께 AI 서버까지 직접 고쳤습니다. AI 담당자는 바뀐 내용만 확인하면 됩니다.

> 2026-08-08에 이 폴더의 문서를 코드와 비교했습니다. `SYNC_THRESHOLDS`는 `ai-server/app/utils/constants.py:44`에 0~100 단위로 있고, `squat_analyzer.py`(당시 367번째 줄)가 `SYNC_THRESHOLDS.get(state.persona, SYNC_THRESHOLDS["BEGINNER"])`로 페르소나별 기준을 사용합니다.
>
> 당시 문서 8개 중 고칠 내용이 없었던 것은 이 문서뿐입니다. 나머지는 이미 끝났는데 완료 표시가 없거나, 2.5개월 동안 시작하지 않았는데 그 사실이 적혀 있지 않았습니다. 요청서는 나중에 상태를 갱신해야 하지만, 이 문서는 작업한 사람이 한 일을 바로 적은 기록이라 차이가 없었습니다.

## 배경

`12-persona-difficulty.md`에는 페르소나별 싱크로율 기준(헬린이 60%, 헬창 85%, 다이어트 70%, 재활 50%)이 있었지만 실제 판정에는 쓰이지 않았습니다.

- Spring DB에는 beginner와 advanced 컬럼 2개만 있었습니다.
- AI 서버 `constants.py`에는 4개 값이 0~1 단위로 있었지만 아무 코드도 읽지 않았습니다.
- 세션 판정은 페르소나와 관계없이 고정값(`sync_rate >= 70/40`)을 썼습니다.

이번 작업에서 페르소나별 기준을 실제 판정에 연결했습니다.

---

## 0. 요약

| 항목 | 내용 |
|---|---|
| 연결한 흐름 | Member의 `selectedPersona` → gRPC `AnalyzeRequest.persona` → AI 서버 `SessionState.persona` → 1회를 판정할 때 페르소나별 기준 적용 |
| Spring 변경 | 컬럼 2개 추가, 기준값 관리자 API를 4종으로 확장, gRPC 세션 시작 요청에 persona 필드 추가 |
| AI 서버 변경 | proto 필드 추가, pb2 재생성, 세션 상태에 persona 저장, 고정값 70/40을 페르소나별 계산으로 교체 |
| AI 서버 코드 변경량 | 약 20줄(proto 1줄, session_state 2곳, servicer 3줄, constants 단위 수정, squat_analyzer 판정 코드) |
| 테스트 | Spring은 `compileJava`와 `compileTestJava`를 통과했습니다. AI 서버는 관련 모듈을 import할 수 있는지만 확인했습니다. pytest가 설치돼 있지 않아 테스트를 실행하지 못했습니다. 기존 `tests/test_squat_analyzer.py`는 바꾼 코드를 거치지 않습니다 |

---

## 1. AI 서버(`ai-server/`) 변경 파일

### `app/proto/exercise.proto` (원본)

`AnalyzeRequest`에 필드를 추가했습니다.

```proto
message AnalyzeRequest {
  int64 exercise_id = 1;
  int64 session_id = 3;
  string reference_source = 2;
  repeated PoseDataRequest reference_poses = 4;
  string persona = 5;   // 추가. 빈 문자열이면 AI측에서 BEGINNER로 취급
}
```

Spring이 쓰는 `backend/src/main/proto/exercise.proto`도 똑같이 고쳤습니다. 당시에는 두 파일을 사람이 직접 맞춰야 했습니다(분기 B, 하나로 합칠지 미정).

### `exercise_pb2.py`, `exercise_pb2_grpc.py` (ai-server **최상위 폴더**, 재생성)

`app/grpc/exercise_servicer.py`가 `import exercise_pb2`로 **최상위 폴더의 pb2**를 읽기 때문에 그 파일만 다시 만들었습니다(§3 참고). 명령은 `grpc_tools.protoc -I app/proto --python_out=. --grpc_python_out=. app/proto/exercise.proto`입니다. 메시지 필드만 추가하고 RPC는 바꾸지 않아 `exercise_pb2_grpc.py`는 달라지지 않았습니다.

### `app/grpc/session_state.py`

`SessionState` dataclass에 `persona: str = "BEGINNER"`를 추가하고, `SessionStateRegistry.create()`가 `persona`를 받아 넘기도록 고쳤습니다.

### `app/grpc/exercise_servicer.py`

`StartAnalysis`가 `request.persona`를 읽어 `get_registry().create(...)`에 넘깁니다. 값이 없으면 `"BEGINNER"`를 씁니다.

### `app/utils/constants.py`

```python
# 변경 전 (0~1 스케일 — 어디서도 참조 안 되던 죽은 dict)
SYNC_THRESHOLDS = {"BEGINNER": 0.60, "ADVANCED": 0.85, "DIET": 0.70, "REHAB": 0.50}
# 변경 후 (sync_rate와 동일한 0~100 스케일)
SYNC_THRESHOLDS = {"BEGINNER": 60.0, "ADVANCED": 85.0, "DIET": 70.0, "REHAB": 50.0}
```

### `app/core/squat_analyzer.py`

`_summarize_rep`의 고정값 판정을 페르소나별 판정으로 바꿨습니다.

```python
# 변경 전
if sync_rate >= 70:
    msg = "자세 양호"
elif sync_rate >= 40:
    msg = "자세 보정 필요"
else:
    msg = "즉시 자세 수정 필요"

# 변경 후
pass_threshold = SYNC_THRESHOLDS.get(state.persona, SYNC_THRESHOLDS["BEGINNER"])
low_threshold = pass_threshold * _LOW_CUT_RATIO   # = 40/70, 기존 두 컷의 비율 유지
if sync_rate >= pass_threshold:
    msg = "자세 양호"
elif sync_rate >= low_threshold:
    msg = "자세 보정 필요"
else:
    msg = "즉시 자세 수정 필요"
```

«즉시 수정» 기준은 모든 페르소나에 같은 값을 쓰거나 페르소나별로 비례해 조정할 수 있었습니다. 2026-07-22 대화에서 기존 비율(40/70 ≈ 0.57)을 유지하기로 정했습니다.

---

## 2. Spring 변경 (참고)

- `mysql/schema.sql`: `exercises`에 `sync_threshold_diet`, `sync_threshold_rehab` 컬럼을 추가했습니다. 형식은 기존 beginner, advanced와 같습니다.
- `Exercise.java`, `ExerciseThresholdResponseDto`, `ThresholdUpdateDto`, `AdminExerciseService`: 관리자 API에서 4개 기준값을 모두 다룹니다. beginner < advanced 검증은 그대로 두었습니다. diet와 rehab은 난이도 순서가 아니어서 크기를 비교하지 않습니다.
- `ExerciseAnalysisService.sendAnalysisRequestToFastApi`: `member.getSelectedPersona().name()`을 gRPC `AnalyzeRequest.persona`로 보냅니다.

---

## 3. 발견했지만 이번에 고치지 않은 것

- **`ai-server/app/proto/exercise_pb2.py`와 `exercise_pb2_grpc.py`가 오래된 버전입니다.** `.proto`는 최신이지만 생성된 파일에는 지금 없는 `GetFinalPoseData`, `SessionRequest`, `PoseDataList`가 있고 `StopAnalysis`와 `ReportFeedbackBatch`는 없습니다. 실제로는 ai-server **최상위 폴더**의 `exercise_pb2.py`를 읽으므로 쓰이지 않는 파일입니다. proto를 하나로 합치는 문제(분기 B)와 함께 따로 정리해야 합니다.
- **`POST /sync`(`app/api/endpoints/sync.py` → `dtw_calculator.classify_sync_visual_cue`)는 여전히 고정값 70/40을 씁니다.** 세션과 페르소나 정보를 받지 않는 별도 REST API라 이번 범위에서 뺐습니다. 온보딩 안내에만 쓰는 것으로 보이며, 필요하면 따로 논의합니다.
- `mysql/data.sql`에도 `CREATE TABLE`이 있어, 컨테이너 초기화 순서에 따라 `schema.sql`의 결과를 덮어쓸 수 있습니다. 이번 작업과 별도로 처리하기로 했습니다(2026-07-22 사용자 확인).

---

## 관련 문서

- [`PRD.md`](../PRD.md) §5-2: 페르소나별 기준 요구사항의 상태
- [`12-persona-difficulty.md`](../12-persona-difficulty.md): 페르소나 정의와 기준값 원본
- [`decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md): Spring과 AI 서버를 연결하는 방식
