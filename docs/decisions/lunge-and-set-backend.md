# 런지·세트·종목 선택: 백엔드에서 정해야 할 세 가지

> **상태**: ✅ 2026-09-22 사용자 확인으로 확정(§7). 백엔드의 종목 코드·세트 저장과 런지 횟수 측정까지 구현됐습니다. §3의 후보 비교는 기록으로 남깁니다.
> **출처**: 캡스톤 디자인 I 1회차 보고(2026-09-22, 팀 HOMINI) «향후 구현 항목».
> [백엔드] *운동 종목 선택 / 운동 세트(AI 연동) / 런지 횟수 측정*, [AI] *런지 피드백 / 운동 세트 / TTS*.
> **관련 문서**: [`../usecase/README.md`](../usecase/README.md) B-06(세트)·B-05(런지), [`../tasks/22-backend-tasks-detail.md`](../tasks/22-backend-tasks-detail.md) BE-09, [`tts-design.md`](./tts-design.md) §2.A.BT, [`../12-persona-difficulty.md`](../12-persona-difficulty.md), 이슈 [#147](https://github.com/Shadowfit/init/issues/147)·[#92](https://github.com/Shadowfit/init/issues/92)
>
> **2026-12-25 코드 기준 안내:** §2는 2026-09-22의 코드입니다. 지금은 `exercises.code`(V25)와 세트 표(V26)가 있고, AI는 `exercise_code`로 런지 분석기를 고릅니다. 런지는 V28에서 켰으며 **횟수만 세고** 싱크로율은 내지 않습니다(`repetition_only`). AI 서버 코드는 아직 `target_reps_per_set`·`target_sets`를 읽지 않습니다. 페르소나별 임계값 4컬럼은 V34에서 없어졌습니다.

## 0. 요약

세 항목은 백엔드 API를 새로 만드는 일이 아니라, **스쿼트 하나만 있다고 가정한 코드 6곳을 종목과 세트를 다룰 수 있게 바꾸는 일**입니다. 그중 절반은 AI와 proto를 함께 바꿔야 합니다. 그래서 이 문서는 **백엔드가 먼저 할 수 있는 것과 AI 담당자와 한 PR로 묶어야 하는 것**부터 나눕니다.

## 1. 09-11 결정의 전제가 바뀌었습니다

[`../usecase/README.md`](../usecase/README.md)의 B-06(세트)·B-05(런지)는 **2026-09-11에 «이번 학기 제외»로** 정했습니다. 이유는 하나였습니다. *AI의 세트 인식과 런지 분석기가 이번 학기에 나오지 않으니 백엔드만 만들면 쓰이지 않는 코드가 된다*는 것이었습니다.

1회차 보고 PDF에는 AI 파트 항목으로 **런지 피드백 · 운동 세트**가 적혀 있어 그 전제가 바뀌었습니다. 다만 이 문서는 PDF만 근거로 삼았고 **AI 담당자가 실제로 무엇을 언제 내놓는지는 확인하지 않았습니다**. 그래서 §5의 첫 질문으로 뒀습니다.

## 2. 당시 코드에서 스쿼트만 가정한 곳 (2026-09-22 확인)

### 2-1. 종목 선택

| 자리 | 현재 | 근거 |
|---|---|---|
| 회원용 종목 목록 API | **없음.** `GET /admin/exercises`만 있고 회원 경로는 `POST /exercises/sessions` 하나 | `ExercisesController.java:33,55` · `AdminExerciseController.java:39` |
| 프론트 종목 선택 | 라우트 param 없으면 `exerciseId = 1` 고정. «추후 종목 선택 UI 추가 시 정리» 주석 | `frontend/app/(tabs)/exercise.tsx:56` |
| 종목 식별자 | `exercises`에 코드 컬럼이 없고 `name`은 한국어. 그래서 **DB id를 3곳에 고정해 적음**: AI `_EXERCISE_ID_TO_TYPE = {1: "squat"}`, 프론트 `exerciseTypeOf()` switch, 시드 `REPLACE INTO … (id, …)` | `analyzer_registry.py:38-49` · `exercise.tsx:44-52` · `V2__seed_master_data.sql:26-33` |
| 세션 시작 가드 | `analysis_supported=FALSE`면 W007. 관리자 `PATCH /analysis-support`는 기준 좌표 1건 이상일 때만 켜짐(W012) | `SessionService.java:104-108` · `ErrorCode.java:62,99` |

`analyzer_registry.py` 주석에도 이 방식의 약점이 적혀 있습니다. *«시드가 바뀌면 이 표는 조용히 틀린다. 제대로 하려면 Spring이 종목 코드를 실어 보내야 하는데 컬럼 추가 마이그레이션이 따라온다. 그건 별도 결정으로 둔다»*. 이 문서에서 그 «별도 결정»을 합니다.

### 2-2. 세트

| 자리 | 현재 | 근거 |
|---|---|---|
| 스키마 | `Session.totalReps`만. `setCount`·세트 표 없음. `pose_data`에 `set_index` 없음 | `Session.java:56` · `V6__add_pose_data_idempotency_key.sql` |
| 화면 표기 | `SetSummaryFormatter.FIXED_SET_COUNT = 1` → 항상 «1세트 x N회». 주석에 *«BE-09 때 Session.setCount로 교체할 자리»*라고 적혀 있음 | `SetSummaryFormatter.java:14` |
| proto에 이미 있는 것 | `FeedbackBatchRequest.set_no`·`is_final` (BT-SET용으로 미리 넣음). AI는 `set_no=1, is_final=true` 한 번만 보냄(BT-NONE) | `proto/exercise.proto` §4 · `FeedbackLogService.java:92`는 로깅만 |
| proto에 없는 것 | `AnalyzeRequest`에 세트 목표 없음. `PoseDataRequest`에 세트 없음. `SessionCompleteRequest`에 세트별 요약 없음 | `proto/exercise.proto` |
| 세트 목표값 공식 | `targetReps = baseReps + (level-1)*2` (REHAB 5, 그 외 10), `restTimeSec = max(90-(level-1)*5, 30)`. `RecommendationService.buildRecommendation`에 자바로 옮겨져 있고 `GET /recommendations/next-session`이 돌려줌. **세션을 시작할 때는 이 값을 쓰지 않음**. `Session.difficultyLevel`은 «세션 생성 흐름 어디서도 채워지지 않아 항상 1»(같은 파일 클래스 주석). **세트 수 공식은 어디에도 없음** | `RecommendationService.java:127-142` · `Session.java:71` |
| AI 세션 상태 | `SessionState`에 세트 필드 없음. #784로 `SquatCounter` FSM이 들어왔지만 세트 경계는 모름 | `session_state.py:100-139` (origin/main) |

### 2-3. 런지

| 자리 | 현재 | 근거 |
|---|---|---|
| 카탈로그 행 | `id=2 '런지' LOWER`, `analysis_supported=FALSE`. 기준 좌표(`exercise_references`) 없음 → W012로 켤 수 없음 | `V2__seed_master_data.sql:29-30` |
| 피드백 템플릿 | 3행, persona NULL. **스쿼트용 타입을 런지에 다른 뜻으로 씀**: `HIP_HIGH` → «뒷무릎을 더 굽혀주세요», `KNEE_OUT` → «앞 무릎이 발끝을 넘지 않게». 타입 이름과 뜻이 어긋남 | `V2__seed_master_data.sql:61-65` · `FeedbackType.java` 8종 |
| 기준 좌표 추출 | `ExtractReferenceData`가 **`analyze_video(path, "squat")` 하드코딩** → 런지 mp4를 올려도 스쿼트 방식으로 횟수를 나눠 기준을 만듦. `ExtractRequest`에 종목 타입이 없어 AI가 알 수도 없음 | `exercise_servicer.py:89` · `reference_builder.py:131` |
| 프레임 지표 | `PoseDataRequest.smoothed_knee_angle` = «좌우 무릎각 평균». 리포트 대표 프레임을 이 값 최소로 고름(«가장 깊게 앉은 순간»). 런지는 앞무릎과 뒷무릎의 각도가 달라 **평균이 의미가 없음** | `SessionAnalysisCalculator.java:154-182` · proto `PoseDataRequest.6` |
| 칼로리 | AI가 `calories_burned=0.0` 고정 («추후»). 모든 종목에서 미구현 | `exercise_servicer.py:549` |
| 분석기 | `squat_analyzer.py`·`squat_counter.py`뿐. 각도 정의표 `EXERCISE_ANGLES`는 rep 세기와 무관(registry 주석) | `analyzer_registry.py` 모듈 주석 |

## 3. 정해야 할 것

### 3-A. 백엔드가 «런지 횟수 측정»을 맡는다는 말의 뜻: 가장 먼저 정해야 합니다

PDF가 횟수 측정을 백엔드 칸에 둔 것이 의도인지, 편의상 배치한 것인지에 따라 작업이 완전히 달라집니다.

| 해석 | 내용 | 백엔드 작업 | 문제 |
|---|---|---|---|
| **A-1** AI가 세고 백엔드는 저장·집계 | 스쿼트와 같은 방식. AI 런지 분석기가 `rep_number`를 넣어 보내면 `pose_data`·`total_reps`에 그대로 저장 | 스쿼트만 가정한 곳(§2-3)을 고치는 것뿐 | PDF의 «백엔드: 런지 횟수 측정»이 실제로는 «AI: 런지 피드백»에 딸린 일이 됨. 발표 자료와 어긋나는지 확인 필요 |
| **A-2** 백엔드가 좌표로 다시 계산 | `pose_data.joint_coordinates`로 서버에서 횟수를 셈 | 자바 카운터 신설 | AI와 **판정이 둘**이 됨. [pose JSON 재검증 문서](./pose-json-backfill-query.md)(PR #783)에서 «저장된 좌표로 판정 재현»을 이미 해 봤고, z=0으로 재생하니 6세션 중 3세션의 횟수가 달라졌음. 서버 판정을 정답으로 볼 근거가 없음 |
| **A-3** 왼쪽·오른쪽 다리를 따로 셈 | 왼발 앞 N회·오른발 앞 N회. proto·DB·리포트에 «다리» 구분 추가 | proto 확장 + 리포트 | AI가 좌우를 판정해 줘야 함. 스쿼트에는 없는 구분이라 `rep_number` 하나로는 담을 수 없음 |

**추천**: A-1로 하고, A-3은 AI 담당자가 «좌우를 판정한다»고 확답할 때만 합니다. A-2는 하지 않습니다.

### 3-B. 종목 식별: 3곳에 고정된 DB id를 어떻게 없앨까

| 안 | 내용 | 바뀌는 곳 | 장단점 |
|---|---|---|---|
| **B-1** `exercises.code` 컬럼 + proto에 `exercise_code` | `SQUAT / LUNGE / PLANK` unique 컬럼(V25). `AnalyzeRequest`·`ReattachRequest`·`ExtractRequest`에 `string exercise_code` 추가. AI registry는 코드로 분석기를 찾고, 프론트는 응답의 code를 씀 | Flyway 1개 · 엔티티 · proto 3메시지 · AI registry · 프론트 switch 제거 | proto가 바뀌므로 **AI와 같은 PR**이어야 함. 대신 3곳의 고정 값이 한 번에 없어지고, 관리자가 종목을 추가해도 코드만 맞추면 됨 |
| **B-2** 그대로 두고 AI 표에 `2: "lunge"` 추가 | 한 줄 | AI만 | 가장 간단함. 그러나 registry 주석이 경고한 «시드가 바뀌면 조용히 틀림» 문제가 남음. 관리자가 만든 종목은 연결할 수 없음 |
| **B-3** 지원 종목을 묻는 RPC (#147 ㄴ) | `ListSupportedExercises` 신설. Spring이 `PATCH /analysis-support` 때 AI에 물어 검증 | proto RPC 1개 · Admin 서비스 | B-1/B-2와 함께 쓸 수 있음. 기준 좌표가 있는지만 보던 검사(W012)를 «AI가 실제로 지원하는가»까지 넓힘. 다만 RPC가 하나 늘고 AI가 죽어 있으면 종목을 켤 수 없음 |

**추천**: B-1. B-3은 B-1 뒤에 필요하면 합니다.

### 3-C. 회원용 종목 목록 API

| 안 | 내용 | 비고 |
|---|---|---|
| **C-1** `GET /exercises` 신설 | `id, code, name, categoryId, categoryName, description, preferredUrl, expectedDurationMinutes, analysisSupported`(구현 기준으로 정정함. `hasReferenceVideo`는 회원 화면에 쓸 값이 아니라서 뺌). `analysisSupported=false`도 내려서 화면이 «준비 중»으로 표시하게 함 | 캐시하지 않음. 관리자 쓰기 5곳에 빠짐없이 캐시 삭제를 넣어야 하는데 행 수는 한 자리라 이득이 작음(`ExerciseCatalogService` 주석) |
| C-2 프론트가 `/admin/exercises` 재사용 | — | ADMIN 권한 필요. 불가 |

지원하지 않는 종목을 목록에서 뺄지 «준비 중»으로 보일지는 프론트가 정합니다. API는 플래그만 내려 줍니다.

### 3-D. 세트: 경계를 누가 정하고 어디에 저장할까

세트는 «목표 횟수에 닿으면 끝나고, 쉰 뒤 다음 세트를 시작하는» 단위입니다. 경계를 정하는 주체는 아래 셋 중 하나여야 합니다.

| 안 | 경계를 정하는 곳 | 계약 | 장단점 |
|---|---|---|---|
| **D-1** AI가 인식 | Spring이 세션을 시작할 때 `target_reps_per_set`·`target_sets`를 `AnalyzeRequest`에 실어 보냄 → AI는 목표 횟수에 닿으면 세트를 끝내고, `PoseDataRequest.set_index`를 넣고 세트마다 `ReportFeedbackBatch(set_no)`를 보냄. `SessionCompleteRequest`에 `repeated SetResult{set_no, reps, avg_sync_rate, started_sec, ended_sec}` | proto 4메시지 확장(**AI와 동시에**). [`tts-design.md`](./tts-design.md) §2.A.BT가 2026-05-25에 이미 이 형태(BT-SET)를 추천함 | AI가 휴식을 알게 되므로 [#92](https://github.com/Shadowfit/init/issues/92)(휴식 중 프레임 낭비)를 풀 준비도 됨. 대신 AI 작업이 가장 큼 |
| D-2 백엔드가 나중에 나눔 | `pose_data`의 `rep_number` + `timestamp_sec` 간격으로 «N초 이상 비면 세트 경계» | proto 변경 없음 | **휴식 간격의 기준값에 근거가 없음.** 근거 없는 상수를 쓰지 않는다는 원칙에 어긋남. 사용자가 세트 중간에 멈춰도 세트가 나뉘고, 실시간 음성(«3세트 시작»)도 할 수 없음 |
| D-3 프론트에서 누름 | 사용자가 «세트 종료»를 누름 → `POST /sessions/{id}/sets/{n}/end` → Spring이 AI에 `NextSet` RPC | proto RPC 1개 + REST 1개 | 사용자의 의도를 가장 정확히 반영함. 그러나 PDF의 «자동 구분»과 어긋나고 화면과 AI를 모두 바꿔야 함 |

**추천**: D-1. D-1 안에서 두 가지를 더 정해야 합니다.

- **D-1-ⅰ 세트 목표값의 출처**: ⓐ 세션 시작 요청 body로 `targetSets`·`targetRepsPerSet`를 받기(사용자가 정함) / ⓑ `12-persona-difficulty.md` 공식으로 Spring이 계산하기(`Session.difficultyLevel`이 이미 있음) / ⓒ ⓑ를 기본값으로 두고 ⓐ로 덮어쓰기. 공식은 이미 `RecommendationService`에 있으므로 ⓑ·ⓒ는 그 서비스를 세션 시작에서 다시 쓰면 됩니다. 세트 «수»를 정하는 공식은 어느 문서나 코드에도 없으므로 근거 없는 수를 넣지 않습니다.
- **D-1-ⅱ 저장 형태**: ⓐ `exercise_session_sets` 표 신설(`session_id, set_no, target_reps, reps, avg_sync_rate, started_at, ended_at`, PK `(session_id, set_no)`) + `pose_data.set_index` / ⓑ `pose_data.set_index`만 두고 세트 요약은 조회할 때 집계 / ⓒ 세트 표만 두고 `pose_data`는 그대로. **`pose_data`는 파티션 표(`V1__baseline.sql:209`)라** 컬럼을 추가하는 ALTER의 비용과 잠금은 측정해 봐야 압니다. ⓐ·ⓑ를 고르면 먼저 측정해야 합니다. ⓒ는 프레임이 속한 세트를 `rep_number` 범위로 찾으므로 ALTER가 필요 없습니다.

  추천은 ⓒ(세트 표 + rep 범위)입니다. 리포트의 «세트별 최악 구간»은 rep 범위로 충분히 찾을 수 있습니다. 재부착도 `MAX(rep_number)`만 넘기던 것을 «세트 표의 마지막 행»까지 넘기도록 넓히면 됩니다.

### 3-E. 런지가 들어오면 맞지 않는 스쿼트 가정: AI 담당자와 합의할 것

백엔드 혼자 정할 수 없고 **AI가 무엇을 내놓는지에 따라 달라집니다**. 그래서 합의할 안건만 적습니다.

| 자리 | 백엔드가 할 것 | AI에 물을 것 |
|---|---|---|
| `ExtractReferenceData` 스쿼트 하드코딩 | B-1의 `exercise_code`를 `ExtractRequest`에도 실음 | 런지 기준 영상에서 rep을 어떻게 나누나 (`reference_builder.py`는 스쿼트 cycle_stage 기반) |
| `PoseDataRequest.smoothed_knee_angle` | 런지에서 이 값이 «앞무릎»인지 «평균»인지에 따라 대표 프레임 선정(`SessionAnalysisCalculator`)을 종목별로 나눠야 함. 필드 이름을 `depth_metric`처럼 종목 중립으로 바꿀지 | 런지의 «깊이」를 어떤 값으로 보낼 것인가 |
| `FeedbackType` 8종 | 런지 고유 타입(예: 앞무릎 전방 이탈·뒷무릎 미굴곡·상체 기울기)이 필요하면 enum + 템플릿 시드 V25 + 페르소나 4행씩 | 런지 판정기가 내는 타입 집합. `spring_client.py:260` 주석은 «값 집합은 미정» |
| 페르소나 임계값 4컬럼 | 이미 종목별로 있음. 런지 값은 시드 기본값(60/85/70/50) 그대로인데 **근거 없음**. 측정하기 전에는 비워 두거나 스쿼트와 같다고 명시 | 런지 sync_rate 분포 |
| 리포트 «최악 구간»·주간 패턴 | 종목이 섞이면 주간 집계를 `exercise_id`별로 나눠야 함. `SessionAnalysisCalculator`·주간 리포트 LLM 프롬프트(VERSION 상향) 점검 | — |

### 3-F. 플랭크

PDF에는 없습니다. 플랭크는 횟수가 아니라 **버틴 시간**을 재는 종목이라 `total_reps`·`rep_number`에 맞지 않습니다. 넣으려면 따로 설계해야 하므로 **이번 범위에서 빼는 것**을 추천합니다.

## 4. 순서: 백엔드만 먼저 해도 쓰이는 것부터

| 단계 | 내용 | AI 의존 | 비고 |
|---|---|---|---|
| ① | C-1 `GET /exercises` + B-1 `exercises.code`(V25) + 프론트 하드코딩 제거 | 없음(proto 제외) | 스쿼트만 있어도 «종목 선택» 화면을 만들 수 있음. proto의 `exercise_code`는 ②로. **백엔드 몫은 이 문서와 같은 PR에서 구현**(V25·`GET /exercises`·관리자 `code` CRUD·W018~W020). 프론트 하드코딩 제거는 프론트 트랙(35-frontend-api-handoff.md) |
| ② | proto 확장 — `exercise_code`(3메시지), `target_reps_per_set`·`target_sets`(`AnalyzeRequest`·`ReattachRequest`). ~~`SetResult`~~ 는 ③에서 취소. **Spring 쪽은 2026-09-22 구현**(proto·pb2 재생성·송신부), AI가 읽는 부분은 [`../handoff/ai-lunge-and-sets-proto.md`](../handoff/ai-lunge-and-sets-proto.md) §2-1·2-2 | AI가 읽는 부분만 | `gen_proto.sh` 재생성 커밋 + CI proto 검사. AI는 필드를 받아서 무시하는 것부터 시작해도 됨(proto3 기본값) |
| ③ | 세트 표(V26) + `SessionSetAssembler` + `SetSummaryFormatter` 교체 + 리포트 `sets` + 세션 시작 body `targetRepsPerSet`·`targetSets` + 값이 없으면 추천값 사용 + `difficultyLevel` 채움 | **없음** — 세트 요약을 Spring이 `pose_data`로 만들기로 해서(§7 3-D-ⅱ) ②나 AI를 기다리지 않음. 2026-09-22 구현(PR 별도) | 세트 도입 전 세션은 세트 행이 없으므로 «1세트 x N회»로 표시 |
| ④ | 런지 활성화 절차 — 관리자 mp4 업로드 → 추출(종목 코드 반영) → `PATCH /analysis-support`. 템플릿 시드·`FeedbackType` 확장 | AI 런지 분석기를 병합한 뒤 | 그 전에는 W007 그대로. 3-E의 안건을 먼저 합의해야 함 |

①·②는 이번 주에 백엔드가 시작할 수 있습니다. ③은 ②의 계약이 정해지면 AI 구현을 기다리지 않아도 됩니다. AI를 기다려야 하는 것은 ④뿐입니다.

## 5. 당시 사용자에게 물은 것 (답은 §7)

1. **AI 담당자 확인**: PDF의 «AI: 런지 피드백 / 운동 세트»가 이번 학기 안에 나오는지. 아니라면 09-11 결정을 유지하고 이 문서는 보류합니다.
2. **3-A** «런지 횟수 측정»의 해석: A-1(AI가 세고 백엔드는 저장·집계)인지, A-3(좌우 구분)까지인지.
3. **3-B** 종목 식별: B-1(code 컬럼 + proto)로 갈지.
4. **3-D** 세트 경계: D-1(AI 인식)로 할지. 그렇다면 D-1-ⅰ 목표값의 출처(ⓐ 사용자 입력 / ⓑ 페르소나 공식 / ⓒ 둘 다)와 D-1-ⅱ 저장 형태(ⓒ 세트 표 + rep 범위 추천).
5. **3-F** 플랭크를 뺄지.
6. **전달 방법**: 3-E 안건과 ② proto 초안을 AI 담당자에게 어떻게 넘길지. → 답이 없어 초안을 [`../handoff/ai-lunge-and-sets-proto.md`](../handoff/ai-lunge-and-sets-proto.md)로 만들어 뒀습니다.

답이 오면 §4의 ①부터 주제별로 브랜치를 나눠 진행합니다(스쿼시 병합으로 main에는 커밋 하나씩).

## 7. 확정 내용 (2026-09-22 사용자 확인)

| 항목 | 채택 | 근거·조건 |
|---|---|---|
| §1 전제 | **AI 파트가 런지 피드백·세트를 이번 학기에 낸다** (사용자 확인) | 09-11에 뺐던 세트·런지를 다시 넣습니다. 유스케이스는 ①을 병합할 때 갱신합니다(09-23 카탈로그에 반영. 번호는 B-06 세트·B-05 런지) |
| 3-A | **A-1**: AI가 세고 백엔드는 저장·집계 | 사용자 답이 없어 추천대로 함. A-3(좌우 구분)은 AI 담당자가 판정을 준다고 할 때 다시 봄 |
| 3-B | **B-1**: `exercises.code` + proto `exercise_code` | — |
| 3-C | **C-1**: `GET /exercises` | 지원하지 않는 종목도 `analysisSupported=false`로 내려 줌 |
| 3-D | **D-1**: AI가 세트 경계 인식 | «코드 봐서 정하라»는 지시에 따라 아래 두 줄로 정함 |
| 3-D-ⅰ | **ⓒ**: `POST /exercises/sessions` body에 `targetRepsPerSet`(선택)·`targetSets`(선택, null이면 세트 수 제한 없음). `targetRepsPerSet`이 없으면 `RecommendationService.buildRecommendation` 값 | 공식이 이미 코드에 있어 다시 씀. 세트 수는 공식이 없어 사용자 입력만 받음. 함께 `Session.difficultyLevel`에 추천 level을 채움(그동안 채우지 않던 컬럼이고, `RecommendationService` 주석에 적힌 «직전 난이도» 빈 값 문제가 이것으로 풀림) |
| 3-D-ⅱ | **세트 표 + rep 범위, `pose_data`는 그대로**: `exercise_session_sets(session_id, set_no, reps, avg_sync_rate, started_sec, ended_sec)` (V26). **Spring이 채움.** 완료할 때 `pose_data`의 rep별 집계(`findRepSummaries`)를 `ceil(rep_number / T)`로 묶음(`SessionSetAssembler`). ~~`SessionCompleteRequest.sets`로 AI가 채움~~ → 2026-09-22 ③을 시작할 때 변경(사용자 확인) | 세트 경계는 «목표 도달» 하나뿐이라 저장된 값만으로 항상 같은 결과가 나옴. 싱크 통계(#75)가 AI 값 대신 `pose_data`를 쓰는 것과 같은 원칙임. proto에 `SetResult`가 필요 없어져 ③이 ②나 AI 구현을 기다리지 않아도 됨. `pose_data` 파티션은 `retention-buffer-months: 1`에 따라 지워지므로 세트 요약은 별도 표에 남김. 세트가 생기기 전 세션(`target_reps_per_set` NULL)은 지금처럼 1세트로 표시 |
| 3-F | **플랭크 제외**. 나중에 | — |

## 앱 화면의 세트 진행과 휴식 (2026-12-26)

서버는 세션을 시작할 때 세트당 목표 횟수를 정하고 리포트도 세트로 나눴지만, 앱은 운동 중에 총 횟수만 보여 줬습니다. 홈 추천 카드의 «세트 휴식»도 실제 운동에는 쓰이지 않았습니다. 이제 운동 화면이 세트로 진행됩니다. 백엔드와 AI 서버는 바꾸지 않았습니다.

- 시작하기 전에 세트 수를 고릅니다(자유·2·3·4·5). 고른 값은 `targetSets`로 보내고, «자유»면 보내지 않습니다.
- 운동 중에는 «2/3세트», «목표 12회»와 세트 안의 횟수를 보여 주고, 음성도 세트 안의 횟수를 말합니다.
- 세트를 채우면 «12회. 1세트 끝. 60초 쉬세요»라고 말하고 남은 시간을 보여 줍니다. 시간이 다 되면 다음 세트를 알립니다.
- 목표한 세트를 모두 채우면 끝났다고 알립니다. 운동을 자동으로 종료하지는 않습니다.

세트 번호는 `SessionSetAssembler`와 같은 `ceil(총 횟수 / 목표)`로 앱이 계산합니다(`frontend/utils/workoutSets.ts`). 그래서 운동 화면과 리포트의 세트가 같습니다. 세트 목표를 주지 않는 서버나 세트 도입 전 세션에서는 예전처럼 총 횟수만 나옵니다.

아래는 Claude가 고른 것이고 **사용자 확인 전**입니다.

| 항목 | 고른 것 | 이유 |
|---|---|---|
| 세트 수를 정하는 사람 | 사용자. 기본값은 «자유» | 세트 수에는 공식이 없다(§7 3-D-ⅰ) |
| 휴식 시간 | 추천 API의 `restTimeSec`. 못 받으면 60초 | 홈 카드와 같은 값을 쓴다. 60초는 공식 범위 30~90초의 가운데다 |
| 런지의 휴식 | 스쿼트와 같은 값 | 추천 API가 스쿼트만 계산한다 |
| 휴식 건너뛰기 | «바로 시작»으로 건너뛰고 «+30초»로 늘린다. 한 회를 더 하면 휴식이 저절로 끝난다 | 쉬는 동안에도 좌표를 보내므로 먼저 시작한 회차를 잃지 않는다 |
| 목표를 넘긴 회차 | 다음 세트의 회차로 센다 | 서버의 세트 계산이 그렇다 |

쉬는 동안에는 화면 밖으로 나가도 «전신이 안 보여요» 안내와 소리를 내지 않습니다. 앱을 껐다가 이어서 하면 남은 휴식은 되살리지 않고 다음 세트부터 보여 줍니다.

실제 휴대폰에서는 아직 확인하지 않았습니다. 쉬면서 몸을 푸는 동작이 한 회로 세지면 휴식이 끝나고 다음 세트에 들어가므로, 실기기에서 이 점을 먼저 봐야 합니다.

## 8. 변경 이력

- 2026-09-22: 문서를 만들었습니다. §2는 이 시점 `origin/main`(#784 포함)의 코드입니다.
- 2026-09-22: 사용자 확인을 받아 §7에 기록했습니다. §2-2에 «공식이 코드에 없다»고 잘못 적은 것을 고쳤습니다(`RecommendationService`에 있음).
- 2026-09-22: ① 백엔드 구현. `code`는 NULL을 허용합니다(사용자 확인. 관리자가 만든 종목에는 분석기가 없기 때문입니다). 관리자 생성·수정에서 받되 분석이 켜진 종목은 바꿀 수 없습니다(추천값이고 답을 받지 못했습니다).
- 2026-09-22: ② Spring 쪽 구현(사용자 지시 «AI 답 전에 Spring 먼저»). proto 필드는 7·8·9 / 8·9·10 / 4입니다. 저장된 값을 그대로 보내고 NULL은 빈 문자열이나 0으로 보냅니다. AI 담당자가 이름이나 번호를 바꾸자고 하면 AI가 읽기 전에 맞춥니다.
- 2026-09-22: ③ 시작. 세트 요약의 출처를 «AI `SetResult`»에서 «Spring이 `pose_data`로 집계»로 바꿨습니다(사용자 확인). ② proto에서 `SetResult`를 뺐고 `target_reps_per_set`·`target_sets`는 음성 안내에만 씁니다. 세트 설정 API는 따로 두지 않습니다. 목표는 세션 시작 body로 받고 도중에는 바꾸지 않습니다(바꾸면 `ceil(rep/T)` 계산이 맞지 않게 됩니다).
- 2026-12-26: 앱 운동 화면에 세트 진행과 휴식을 넣었습니다.
