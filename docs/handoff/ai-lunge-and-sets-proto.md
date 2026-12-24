# AI 서버 작업 요청: 런지 분석기, 세트 구분, proto 확장 (②)

작성: 2026-09-22 · 대상: **ai-server 담당자**

배경: [`../decisions/lunge-and-set-backend.md`](../decisions/lunge-and-set-backend.md) §7(결정 기록), §3-E(합의할 항목)

출처: 캡스톤 디자인 I 1회차 보고. [AI] *런지 피드백 / 운동 세트 / TTS*, [백엔드] *운동 종목 선택 / 운동 세트(AI 연동) / 런지 횟수 측정*

> **상태(2026-09-22): Spring 쪽만 먼저 반영했습니다.** §1의 필드가 `proto/exercise.proto`에 있고 Spring이 값을 채워 보냅니다. pb2도 다시 생성해 커밋했습니다.
>
> AI 서버는 아직 이 값을 읽지 않습니다. 필드 이름이나 번호를 바꾸고 싶다면 **AI 서버가 읽기 시작하기 전에** 알려 주세요. Spring에서 맞추겠습니다.

## 0. 요약

Spring은 세션을 시작할 때 **종목 코드와 세트 목표**를 보냅니다. AI 서버는 **횟수가 목표에 도달하면 «n세트 완료» 안내를 보냅니다.** 세트는 목표 횟수로만 나누므로 휴식 시간 기준값은 필요하지 않습니다.

> **2026-09-22 변경(③ 시작):** 세트별 요약(횟수, 평균 싱크로율, 시각)은 **Spring이 세션 완료 시점에 `pose_data`로 계산합니다.** 따라서 AI 서버가 `SetResult`를 보낼 필요가 없습니다. AI 서버가 할 일은 §2-1의 종목 코드와 §2-2의 안내, `ReportFeedbackBatch(set_no)`입니다. 초안에 있던 `SetResult`와 `SessionCompleteRequest.sets`는 취소선으로 남겼습니다.

## 1. proto 초안 (`proto/exercise.proto`)

```proto
message AnalyzeRequest {
  // … 기존 1~6 그대로 …
  // 종목 코드 (exercises.code, V25) — 분석기 레지스트리의 키. 빈 문자열이면 구버전 Spring: exercise_id 로 폴백.
  string exercise_code = 7;          // "SQUAT" | "LUNGE" | …  (AI 쪽 키는 소문자면 경계에서 lower())
  // 세트당 목표 횟수. rep 이 이 값에 닿으면 세트가 닫힌다. 0 이면 «세트 없음» = 지금 동작(BT-NONE, set_no=1 고정).
  int32 target_reps_per_set = 8;
  // 목표 세트 수. 0 = 열린 세트(사용자가 끝낼 때까지). 마지막 세트 완료 cue 에만 쓰고, 세션 종료는 여전히 사용자.
  int32 target_sets = 9;
}

message ReattachRequest {
  // … 기존 1~7 그대로 …
  string exercise_code = 8;
  int32 target_reps_per_set = 9;     // AI 는 initial_rep_count 로 current_set_no·reps_in_set 을 역산한다 (§2-3)
  int32 target_sets = 10;
}

message ExtractRequest {
  // … 기존 1~3 그대로 …
  string exercise_code = 4;          // 기준 영상 rep 분절에 어느 분석기를 쓰나. 지금은 analyze_video(path, "squat") 하드코딩
}

// ~~message SetResult { … }~~  ← 취소(2026-09-22). 세트 요약은 Spring 이 pose_data 로 만든다.
// ~~SessionCompleteRequest.sets~~ 도 같이 취소 — CompleteAnalysis 는 지금 그대로.
```

- `FeedbackBatchRequest`에는 `set_no`와 `is_final`이 **이미 있습니다.** 세트가 끝나면 `set_no=n, is_final=false`로, 세션이 끝나면 `is_final=true`로 보내면 됩니다(BT-SET, [`tts-design.md`](../decisions/tts-design.md) §2.A.BT).
- `PoseDataRequest`는 **바꾸지 않습니다.** 프레임이 몇 세트인지는 Spring이 `ceil(rep_number / target_reps_per_set)`로 계산합니다. 파티션 테이블인 `pose_data`에 `set_index` 컬럼을 추가하지 않기 위해서입니다. 세트별 요약도 같은 계산식으로 만듭니다(`SessionSetAssembler`, V26).
- 새 필드는 모두 proto3 기본값(0 또는 "")이 «값 없음»을 뜻합니다. **한쪽만 먼저 배포해도 기존 기능은 그대로 동작합니다.**

## 2. AI 서버 작업 목록

### 2-1. 종목 코드로 분석기 찾기

- `analyzer_registry.py`: `_EXERCISE_ID_TO_TYPE` 대신 `exercise_code`로 분석기를 찾습니다(`"LUNGE"` → `"lunge"`). 빈 문자열이면 지금처럼 id로 찾고, 이 예외는 다음 릴리스까지만 유지한 뒤 지웁니다.
- `ExtractReferenceData`와 `reference_builder.build_reference_sequence`: 코드에 고정된 `"squat"`을 `exercise_code`로 바꿉니다.

### 2-2. 안내에 쓸 세트 카운터 (`session_state.py`)

```
current_set_no = 1, reps_in_set = 0
rep 완성 시:
  reps_in_set += 1
  if target_reps_per_set > 0 and reps_in_set == target_reps_per_set:
      report_feedback_batch(set_no=current_set_no, is_final=False)   # 이미 있는 RPC·필드
      /pose 응답 cue 에 «n세트 완료» (target_sets 에 닿으면 «마지막 세트 완료»)
      current_set_no += 1; reps_in_set = 0
세션 종료 시: 지금처럼 CompleteAnalysis — 세트 요약은 안 보낸다(Spring 이 만든다)
```

- 세트는 «목표 횟수 도달»로만 나눕니다. 휴식 시간으로 나누지 않는 이유는 몇 초를 기준으로 할지 근거가 없기 때문입니다.
- 이 카운터가 있으면 세트가 끝난 뒤부터 다음 첫 회까지를 휴식 구간으로 볼 수 있습니다. 휴식 중에도 프레임을 처리하는 문제([#92](https://github.com/Shadowfit/init/issues/92))를 해결하는 데 먼저 필요한 작업입니다. 이번 범위에 넣지 않아도 됩니다.

### 2-3. 재부착

- 안내가 이어지도록 `ReattachRequest.initial_rep_count`와 `target_reps_per_set`으로 `current_set_no = initial // T + 1`, `reps_in_set = initial % T`를 계산합니다. 저장은 Spring이 하므로 AI 서버가 세트를 따로 보관하지 않아도 됩니다.

### 2-4. 런지 분석기 (§3-E, 답변을 주시면 Spring에서 맞추겠습니다)

#784의 `SquatCounter`는 각도 기준, 자세를 유지한 시간(초), 끊겼을 때의 초기화를 처리합니다. 관절과 각도 표만 앞무릎과 뒷무릎으로 바꾸면 런지에도 쓸 수 있습니다. 상태 판정 코드를 새로 만들기보다 `SquatThresholds` 같은 설정을 종목별로 두는 방법을 권합니다.

| 질문 | Spring이 알아야 하는 이유 |
|---|---|
| 런지의 «깊이»로 `PoseDataRequest.smoothed_knee_angle`에 무엇을 보낼까요? 앞무릎 각도인가요, 좌우 평균인가요? | 리포트의 대표 프레임을 이 값이 가장 작은 프레임으로 고릅니다(`SessionAnalysisCalculator`). 런지에서는 좌우 평균이 의미가 없습니다. 필드 이름을 `depth_metric`처럼 종목과 관계없는 이름으로 바꿀지도 함께 정해야 합니다 |
| 런지 판정에서 어떤 `feedback_type`을 보내나요? | `FeedbackType` enum 8종과 템플릿 초기 데이터(페르소나별 4행)를 맞춰야 합니다. 지금 있는 런지 템플릿 3행은 스쿼트 유형을 다른 뜻으로 쓴 것입니다(`HIP_HIGH` → «뒷무릎을 더 굽혀주세요») |
| 왼쪽과 오른쪽 다리를 따로 세나요? | 따로 센다면 `rep_number`만으로 나타낼 수 없어 proto와 리포트에 «다리» 구분을 추가해야 합니다(A-3). 따로 세지 않으면 지금 형식을 그대로 씁니다 |
| 런지 기준 영상은 어떻게 1회씩 나누나요? | `reference_builder`는 스쿼트의 cycle_stage로 나눕니다. 런지용이 따로 필요한지 확인해야 합니다 |
| 런지의 `sync_rate`는 어떻게 분포하나요? | `exercises`에 있는 페르소나별 기준값 4개가 런지도 초기값(60/85/70/50)인데, 런지에 맞는지 확인한 근거가 없습니다. 실제로 재기 전까지는 «스쿼트와 같다고 가정»한다고 적어 둡니다 |

## 3. Spring 작업: ③은 2026-09-22에 구현했습니다 (②와 무관)

- ✅ `POST /exercises/sessions`가 `targetRepsPerSet?`과 `targetSets?`를 받습니다. 값이 없으면 `RecommendationService`가 계산합니다. 확정한 값은 이 응답과 `GET /sessions/active`에 들어갑니다.
- ✅ V26에서 `exercise_sessions.target_reps_per_set`, `target_sets`와 `exercise_session_sets` 테이블을 추가했습니다.
- ✅ `SessionCompletionTx`가 `pose_data`를 횟수별로 집계해 세트 행을 저장합니다. `SetSummaryFormatter`는 이 테이블을 읽고, 리포트에는 `sets`가 들어갑니다.
- ✅ `Session.difficultyLevel`에 추천 난이도를 저장합니다.
- ✅ ②의 Spring 쪽도 구현했습니다(2026-09-22). `ExerciseAnalysisService`, `ReattachRequestBuilder`, `extractReferencePoses`가 `exercise_code`와 세트 목표를 보냅니다. AI 서버가 이 값을 읽는 §2-1과 2-2가 남았습니다.

## 4. 순서

1. ~~proto PR~~ → Spring 쪽을 먼저 반영했습니다. §1의 필드 이름이나 번호를 바꾸고 싶다면 지금 알려 주세요.
2. AI: §2-1과 2-2를 구현하고 스쿼트로 세트 안내가 나오는지 먼저 확인합니다. 런지 분석기를 만들기 전에 끝낼 수 있습니다.
3. ~~Spring: §3~~ 완료(#786)
4. AI: §2-4의 질문에 답변 → 런지 분석기 구현 → 관리자가 런지 mp4 업로드 → `PATCH /admin/exercises/2/analysis-support`
