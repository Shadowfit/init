# AI 서버 작업 요청: TTS 피드백 분류와 전송

마지막 업데이트: 2026-05-26(gRPC 통일 결정 반영) · 시작 여부 확인: **2026-08-08**

대상: **ai-server 담당자**

배경: [`../decisions/tts-design.md`](../decisions/tts-design.md)에서 2026-05-25에 분기 1, 2, 3, 7, 8을 결정했습니다. MVP에서는 휴대폰에 내장된 TTS를 씁니다(8-A). AI 서버는 자세 오류를 8종 enum으로 분류하고, 세트와 세션이 끝날 때 모아서 보냅니다.

> ## 🔴 2026-08-08 확인: 2.5개월 동안 시작되지 않았습니다
>
> 아래 «2026-05-26 추가 결정»에는 *"AI 담당자는 **pb2 재생성과 `spring_client` 함수 추가만** 하면 된다"* 고 적었습니다. **두 가지 모두 아직 하지 않았습니다.**
>
> | 확인한 것 | 결과 |
> |---|---|
> | `ai-server/` 전체에서 `FeedbackBatch`, `feedback_batch` 사용 | **0건** |
> | `ai-server/app/grpc/spring_client.py`가 호출하는 RPC | `report_pose_data_batch`, `report_complete_analysis` **2개뿐** |
> | Spring 수신 코드 | ✅ 있음. `ExerciseGrpcService.java:120` → `FeedbackLogService` |
> | 양쪽 proto | ✅ 있음. `exercise.proto:34` |
>
> **받는 쪽은 준비됐지만 보내는 코드가 없습니다.** 그래서 TTS 피드백은 **시연용 가짜 데이터로만** 동작합니다.
>
> 이 작업은 AI 서버의 남은 일 중 1순위입니다([`../tasks/30-ai-remaining-work.md`](../tasks/30-ai-remaining-work.md) §1).
>
> ⚠️ **«남은 일은 두 가지뿐»이라는 설명도 맞지 않습니다.** 2026-05-26 기준이고, **자세 오류를 8종으로 분류하는 코드 자체**가 아직 없습니다. pb2는 명령만 실행하면 다시 만들 수 있지만, **어떤 자세를 어떤 enum으로 분류할지는 더 설계해야 합니다.**
>
> 🔴 **pb2를 다시 만들 때 주의할 점:** 생성된 파일이 `ai-server/` 최상위 폴더와 `app/proto/` 두 곳에 있고, **실제로 읽는 것은 최상위 폴더의 파일**입니다([#132](https://github.com/Shadowfit/init/issues/132)). `app/proto/`에만 만들면 **실행할 때는 예전 형식을 그대로 씁니다.**

> **2026-05-26 추가 결정:** 피드백을 보내는 방식을 **REST에서 gRPC로 통일했습니다.** `POST /internal/feedback/batch`를 없애고 gRPC `ReportFeedbackBatch`만 씁니다. AI 서버가 Spring을 호출하는 다른 두 기능(`SavePoseDataBatch`, `CompleteAnalysis`)이 이미 gRPC라, 호출과 인증 방식을 맞추기 위해서입니다. **양쪽 proto 수정, Spring 처리 코드, 기존 REST 삭제는 끝났습니다.** AI 담당자는 *pb2 재생성과 spring_client 함수 추가*를 하면 됩니다.

---

## 0. 작업 요약

| 항목 | 값 |
|------|---|
| AI 서버 코드 변경량 | 약 60줄(BT-SET 포함. httpx 대신 gRPC를 써서 줄어듦) |
| 예상 시간 | 4~6시간(분류 기준 조정 제외) |
| 우선순위 | 🔴 시연에 필요. TTS 피드백 전체가 이 작업에 달려 있음 |
| 영향(AI) | pb2 재생성, `squat_analyzer` 분류 코드, `session_state` 세트 카운터, `spring_client.report_feedback_batch` |
| 먼저 필요한 작업 | **완료**. Spring BE-13과 2026-05-26 gRPC 통일(proto 수정, 처리 코드, REST 삭제). AI 서버에서 바로 시작할 수 있음 |
| 통신 방식 | **gRPC unary**(기존 `report_complete_analysis`와 같은 방식) |

---

## 1. 필요한 이유

1. 요구사항 §6은 자세 오류를 8종 enum(`KNEE_OUT`, `KNEE_IN`, `HIP_LOW`, `HIP_HIGH`, `BACK_BENT`, `SHOULDER_TILT`, `ELBOW_BENT`, `HEAD_DOWN`)으로 분류하도록 정했습니다. 지금 `squat_analyzer._summarize_rep`는 정해진 형식 없는 문자열(`"자세 양호" | "자세 보정 필요"`)만 보냅니다.
2. 요구사항 §5는 AI 서버가 피드백을 모아 보내도록 정했습니다. 운동 중에 매번 호출하지 않고 세션이 끝날 때 보냅니다. 2026-05-26부터 gRPC `ReportFeedbackBatch`만 씁니다.
3. AI 서버가 분류하고(분기 1의 1-B), AI 서버가 보내며(분기 2의 2-A), HTTP 응답에 결과를 추가하기로(분기 7의 7-1) 정했습니다. 모두 AI 서버를 고쳐야 합니다.

---

## 2. 코드 변경 (AI 담당자)

### A. proto **수정 완료. pb2만 다시 만들면 됩니다** ✅

**proto 파일은 Spring 쪽에서 두 곳 모두 고쳤습니다**(`ai-server/app/proto/exercise.proto`, `backend/src/main/proto/exercise.proto`).

추가한 RPC와 메시지:

```proto
service ExerciseService {
  // ... 기존
  rpc ReportFeedbackBatch (FeedbackBatchRequest) returns (FeedbackBatchResponse);
}

message FeedbackEvent {
  string feedback_type = 1;                    // 8종 enum 중 하나
  double sync_rate_at_trigger = 2;
  google.protobuf.Timestamp occurred_at = 3;
}

message FeedbackBatchRequest {
  int64 session_id = 1;
  int32 set_no = 2;
  bool is_final = 3;
  repeated FeedbackEvent events = 4;
}

message FeedbackBatchResponse {
  int64 session_id = 1;
  int32 saved_count = 2;
}
```

**AI 담당자가 할 일**: pb2 재생성

```bash
cd ai-server
python -m grpc_tools.protoc \
  -I app/proto \
  --python_out=. \
  --grpc_python_out=. \
  app/proto/exercise.proto
# 또는 기존 코드가 두 경로 (`./exercise_pb2.py` + `app/proto/exercise_pb2.py`) 를 사용중이라면 둘 다 갱신
```

만든 뒤 import 경로를 확인합니다. 현재 코드는 최상위 폴더의 파일을 `import exercise_pb2`로 읽습니다.

### B. `PoseResponse.feedback_type` 추가 (분기 7-1). gRPC 통일과 무관하게 그대로 진행

**위치**: `ai-server/app/models/pose.py`

```python
class PoseResponse(BaseModel):
    success: bool
    # ... 기존 필드
    rep_completed: bool | None = None
    sync_rate: float | None = None
    feedback_type: str | None = None    # ← 신규. 정상이면 None
```

`ai-server/app/api/endpoints/pose.py`에서 1회를 마쳤을 때 `feedback_type`을 채워 응답합니다.

### C. 스쿼트 자세 오류 4종 분류 함수 추가 (★). gRPC 통일과 무관하게 그대로 진행

**위치**: `ai-server/app/core/squat_analyzer.py`

```python
PRIORITY = {
    "BACK_BENT": 5,
    "KNEE_OUT": 10,
    "KNEE_IN": 20,
    "HIP_HIGH": 30,
}

def classify_rep(landmarks, angles) -> str | None:
    """rep 단위 결함 분류. 다중 검출 시 priority 최솟값 1개 반환.

    스쿼트 한정 4종. 나머지 4종(HIP_LOW, SHOULDER_TILT, ELBOW_BENT, HEAD_DOWN)은
    스쿼트와 무관하여 미분류 (project-squat-first).
    HIP_LOW(엉덩이 처짐)는 플랭크 전용. 스쿼트의 "충분히 못 내려감"은 HIP_HIGH.
    """
    candidates = []

    # 임계값은 영상 5~10건 튜닝으로 조정 필요
    if angles.knee_distance_ratio > 1.2:
        candidates.append("KNEE_OUT")
    if angles.knee_distance_ratio < 0.8:
        candidates.append("KNEE_IN")
    if angles.min_hip_angle > 100:
        candidates.append("HIP_HIGH")
    if angles.max_back_angle > 30:
        candidates.append("BACK_BENT")

    if not candidates:
        return None  # 정상 — GOOD_FORM 발화 안 함 (분기 6: 6-A)
    return min(candidates, key=PRIORITY.get)
```

priority는 `mysql/data.sql:130-134`의 초기 데이터와 같습니다.

### D. 판정 결과를 세션 메모리에 모으기. gRPC 통일과 무관하게 그대로 진행

**위치**: `ai-server/app/grpc/session_state.py`

```python
class SessionState:
    # ... 기존 필드
    feedback_events: list = []  # 신규

    def append_feedback(self, feedback_type: str, sync_rate: float, occurred_at: datetime):
        self.feedback_events.append({
            "feedback_type": feedback_type,
            "sync_rate_at_trigger": sync_rate,
            "occurred_at": occurred_at,
        })
```

1회를 마쳤고 `classify_rep`의 결과가 None이 아닐 때 추가합니다.

### E. 세트가 끝날 때마다 보내고 휴식 시간에 재시도 (gRPC 통일 반영) (★)

**분기 2.A.BT에서 BT-SET을 선택했습니다.** 세트가 끝날 때마다 모아 보내고, 세션이 끝나면 마지막으로 한 번 더 보냅니다.

**REST, httpx, asyncio 대신 gRPC, 동기 호출, threading을 씁니다.** `spring_client.py`의 `report_complete_analysis`가 이미 *동기 gRPC와 threading.Thread*를 쓰고 있어 같은 방식으로 맞춥니다.

**위치**: `ai-server/app/grpc/spring_client.py`에 함수 추가

```python
from google.protobuf.timestamp_pb2 import Timestamp

# BT-SET retry: 휴식 시간(30~90초) 안에 거의 100% 성공 보장
_FEEDBACK_RETRY_DELAYS = (0.0, 5.0, 15.0, 35.0)  # 총 worst-case 55초

def report_feedback_batch(
    session_id: int,
    set_no: int,
    is_final: bool,
    events: list[dict],
) -> None:
    """BT-SET 모드: 세트 경계 또는 세션 종료 시 호출.

    events 각 원소 = {"feedback_type": str, "sync_rate_at_trigger": float, "occurred_at": datetime}
    """
    if not events and not is_final:
        return  # 빈 set + 비-final 은 skip

    # proto FeedbackEvent 변환
    proto_events = []
    for e in events:
        ts = Timestamp()
        ts.FromDatetime(e["occurred_at"])  # datetime → google Timestamp
        proto_events.append(exercise_pb2.FeedbackEvent(
            feedback_type=e["feedback_type"],
            sync_rate_at_trigger=e["sync_rate_at_trigger"],
            occurred_at=ts,
        ))

    request = exercise_pb2.FeedbackBatchRequest(
        session_id=session_id,
        set_no=set_no,
        is_final=is_final,
        events=proto_events,
    )

    last_error = None
    for attempt, delay in enumerate(_FEEDBACK_RETRY_DELAYS, start=1):
        if delay > 0:
            time.sleep(delay)
        try:
            response = get_stub().ReportFeedbackBatch(request, metadata=auth_metadata())
            logger.info(
                "[AI → Spring] ReportFeedbackBatch 성공 (session=%s, set_no=%s, is_final=%s, saved=%s, attempt=%d)",
                session_id, set_no, is_final, response.saved_count, attempt,
            )
            return
        except grpc.RpcError as e:
            last_error = e
            logger.warning(
                "[AI → Spring] ReportFeedbackBatch 실패 (session=%s, set_no=%s, attempt=%d): %s",
                session_id, set_no, attempt, e.details(),
            )
    logger.error(
        "[AI → Spring] ReportFeedbackBatch 최종 실패 (session=%s, set_no=%s): %s",
        session_id, set_no, last_error.details() if last_error else "unknown",
    )
    # 최종 실패 시 events_buffer 유지 — 다음 set/final batch 시 함께 송신할지는 호출 측 정책
```

**호출하는 코드(session_state.py)**:

```python
# threading 기반 — 운동 메인 루프 블로킹 회피
import threading

class SessionState:
    target_reps_per_set: int       # 12-persona-difficulty.md 의 targetReps 공식 계산
    current_set_reps: int = 0
    current_set_no: int = 1
    events_buffer: list = []

    def on_rep_completed(self, event):
        if event.get("feedback_type"):
            self.events_buffer.append(event)
        self.current_set_reps += 1

        if self.current_set_reps >= self.target_reps_per_set:
            buffer_snapshot = list(self.events_buffer)
            set_no = self.current_set_no
            self.events_buffer = []
            self.current_set_reps = 0
            self.current_set_no += 1

            # 휴식 시간 백그라운드 송신
            threading.Thread(
                target=spring_client.report_feedback_batch,
                args=(self.session_id, set_no, False, buffer_snapshot),
                daemon=True,
            ).start()

    def on_session_end(self):
        buffer_snapshot = list(self.events_buffer)
        self.events_buffer = []
        threading.Thread(
            target=spring_client.report_feedback_batch,
            args=(self.session_id, self.current_set_no, True, buffer_snapshot),
            daemon=True,
        ).start()
```

**상황별 데이터 손실(BT-SET, gRPC)**:

| 상황 | 동작 | 손실 |
|---|---|---|
| 운동을 정상 종료 | 세트마다 보내고 마지막에 한 번 더 전송 | 0 |
| 세트 도중 강제 종료 | 진행 중이던 세트의 기록을 잃음 | 최대 1세트 |
| 휴식 중 강제 종료 | 직전 세트는 재시도로 전송 완료 | 0 |
| 네트워크가 잠시 끊김 | 휴식 시간에 재시도해 복구 | 0(휴식 30~90초 안) |
| Spring이 잠시 5xx 응답 | gRPC 재시도로 복구 | 0 |
| AI 서버가 죽거나 재시작 | 메모리에 있던 기록을 잃음 | 전체(옵션 C로 디스크에 저장하면 0) |

### F. 세션 종료 신호 받기 (분기 2.A.ET → **✅ 2026-05-26 ET-H로 결정**)

**최종 결정(2026-05-26)**: 앱은 Spring의 `PATCH /sessions/{id}/end`를 **한 번만** 호출합니다. Spring은 DB 커밋 후(afterCommit) AI 서버에 gRPC `StopAnalysis`를 보냅니다. AI 서버는 **기존 `StopAnalysis` 처리 코드를 그대로 쓰므로** 새 endpoint가 필요 없습니다. 검토 내용은 [`../decisions/session-end-trigger.md`](../decisions/session-end-trigger.md)에 있습니다.

**AI 담당자가 할 일**: 기존 `StopAnalysis`(`ai-server/app/grpc/exercise_servicer.py:98`) 안에 `state.on_session_end()` 호출을 **한 줄 추가**합니다.

```python
def StopAnalysis(self, request, context):
    session_id = request.session_id
    state = get_registry().remove(session_id)
    if state is None:
        return exercise_pb2.StopResponse(success=False, ...)

    # 신규: BT-SET final batch (별도 스레드, on_rep_completed 와 동일 패턴)
    state.on_session_end()

    # 기존: CompleteAnalysis 콜백 스레드
    threading.Thread(target=_send_complete_analysis, args=(state,), daemon=True).start()

    return exercise_pb2.StopResponse(success=True, ...)
```

**중요**: ET-H로 결정했으므로 *앱이 AI 서버를 HTTP로 직접 호출하는 종료 endpoint는 만들지 않습니다*. 이전 요청서에 있던 "옵션 1/2"는 더 이상 유효하지 않습니다.

---

## 3. 협의할 항목 (참고, 2026-05-26 갱신)

자세한 내용은 `tts-design.md` §12.2에 있습니다.

| 항목 | 협의 대상 | 상태 |
|---|---|---|
| ~~`POST /internal/feedback/batch` payload schema~~ → **proto `FeedbackBatchRequest` 정의** | Spring 담당자 | ✅ 완료(2026-05-26 gRPC 통일) |
| proto `feedback_type` enum 8종 표기(UPPER_SNAKE) | Spring, 프론트, AI | 🟢 정함(proto 문자열 + 허용 목록) |
| 분류 기준값과 priority를 둘 위치 | AI 담당자(결과 공유 권장) | 🟡 |
| 종료 신호 형식(ET-A와 ET-B) | 프론트 담당자 | 🔴 코드와 문서가 다름 |
| 재시도, 중복 처리, 일부 실패 | Spring 담당자 | 🟢 INSERT IGNORE와 uniqueKey로 완료 |
| 시간대와 시간 형식(Asia/Seoul) | 세 담당자 모두 | 🟢 정함 |
| 내부 토큰 관리(gRPC `Authorization: Bearer`) | Spring 담당자 | 🟢 정함(`InternalAuthInterceptor`) |

---

## 4. *하지 않기로 한* 일

| 하지 않을 일 | 이유 |
|---|---|
| 8종 중 스쿼트와 관계없는 4종(`HIP_LOW`, `SHOULDER_TILT`, `ELBOW_BENT`, `HEAD_DOWN`) 분류 | [[project-squat-first]]. 다른 운동을 추가할 때 진행 |
| `GOOD_FORM` 전송 | 요구사항 §6의 8종 enum에 없음. 분기 6-A |
| 운동 중 매회 바로 전송(BT-REP) | 분기 2.A.BT에서 제외. Spring 호출이 많아지고 재시도할 시간이 부족함 |
| LLM으로 분류 | 분기 1의 1-B 결정. LLM이 분류에 맞지 않다고 봄 |
| TTS 음성을 만들거나 언제 말할지 결정 | 앱과 OS가 담당(분기 8의 8-A) |
| Spring의 `session_feedback_logs`에 직접 insert | Spring이 담당. AI 서버는 gRPC `ReportFeedbackBatch`만 호출 |
| REST `POST /internal/feedback/batch` 호출 | **삭제됨**(2026-05-26). gRPC만 사용 |

---

## 5. 확인 방법

| 항목 | 확인할 내용 |
|---|---|
| 분류 정확도 | 사용자 영상 5건에서 사람의 판정과 AI 분류가 얼마나 일치하는지(스쿼트에 쓰는 4종만) |
| 1회에 안내 1번 | 한 회에 `feedback_type`을 1개까지만 보내는지 |
| 전송 누락 | 세션 종료 후 `session_feedback_logs` 행 수와 AI 서버가 센 개수가 같은지(중복 전송 제외) |
| gRPC 재시도 | Spring이 일부러 5xx를 반환하게 하고 로그에 시도 4번이 남는지 |
| 자세가 정상인 회 | `feedback_type=null`로 응답하고 전송 목록에 넣지 않는지 |

---

## 6. 관련 문서

- [`../decisions/tts-design.md`](../decisions/tts-design.md): TTS 전체 설계(분기 1, 2, 3, 7, 8 결정)
- [`../REQUIREMENTS.md`](../REQUIREMENTS.md) §5, 6, 8: 요구사항
- [`../tasks/23-ai-tasks-detail.md`](../tasks/23-ai-tasks-detail.md): AI 작업 항목
- [`./ai-h2-auth-middleware.md`](./ai-h2-auth-middleware.md): 먼저 끝내야 하는 작업(H2 인증 미들웨어, 별도 요청)
- `backend/src/main/java/com/shadowfit/service/exercise/ExerciseGrpcService.java:104`: gRPC `reportFeedbackBatch` 처리 코드(참고용)
- `backend/src/main/java/com/shadowfit/service/exercise/FeedbackLogService.java`: proto를 받아 저장. INSERT IGNORE로 중복 처리
