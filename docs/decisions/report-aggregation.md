# 리포트 집계 로직 결정: BE-02 worst 구간·syncRateDetails·comparisonWithPrevious

마지막 업데이트: 2026-05-25
대상 코드: `backend/src/main/java/com/shadowfit/service/report/ReportService.java`의 `buildReportResponse` 3 메서드
관련 문서: [`../tasks/22-backend-tasks-detail.md`](../tasks/22-backend-tasks-detail.md) BE-02, [`../tasks/21-task-assignment.md`](../tasks/21-task-assignment.md)

---

## 0. 작업 배경

BE-02를 시작할 때의 코드 상태입니다(22 문서에서 잘못 적은 내용도 함께 표시했습니다).

| 자산 | 상태 |
|------|------|
| `WorstSectionDto`, `ExerciseSyncRateDto`, `ComparisonWithPreviousDto` | 📁 존재 |
| `ReportService.buildReportResponse` | ⚠️ 3 메서드 모두 stub (worst 하드코딩, details/comparison JSON 파싱을 시도하지만 값을 채우는 코드는 없음) |
| `Session` 모델 — `avgSyncRate/maxSyncRate/minSyncRate/caloriesBurned/startTime/endTime` | 📁 이미 보유 |
| `PoseDataRepository.findBySessionIdOrderByTimestampSecAsc` | 📁 **이미 존재** (22 문서의 "추가 필요"는 틀림) |
| `ExerciseSyncRateDto` = `{exerciseId, name, setInfo, syncRate}` | 📁 **운동별 종합** (22 문서의 "시계열"은 틀림) |

→ 22 문서의 틀린 두 곳은 BE-02를 끝낸 뒤 고칩니다.

---

## 결정 1. worst 구간 알고리즘 → **연속 3개 평균 최저 구간** (옵션 B)

| 옵션 | 의미 | 장점 | 단점 |
|------|------|------|------|
| A. 최소 syncRate 한 점 | `min(PoseData.syncRate)` | 단순함. Session.minSyncRate가 이미 있어 코드가 필요 없음 | 프레임 하나의 노이즈에 약함. 한 번 튄 값이 worst로 잡힘 |
| **B. 연속 N개 평균 최저** ⭐ | sliding window | 노이즈가 줄고 "구간"으로 볼 수 있음 | N을 정해야 하고 아주 짧은 세션은 계산할 수 없음 |
| C. 시간 윈도우 (1~2초 단위) | 시간 단위로 평균 | 시간으로 이해하기 쉬움 | 프레임 rate가 바뀌면 윈도우당 N도 바뀜 |
| D. AI feedback_message 키워드 빈도 | "knee" 등 키워드 많은 곳 | 의미가 분명함 | 키워드를 정리해야 하고 운동마다 다름 |

**채택 이유**: A는 노이즈 하나가 worst로 잡힐 수 있습니다. C는 AI가 일정한 간격으로 보낸다고 가정해야 합니다. D는 키워드를 정리해야 하고 운동마다 키워드가 다릅니다.

**알고 받아들인 단점**:
- 윈도우의 시작과 끝에 있는 PoseData 일부는 worst 후보에서 빠집니다
- `poseData.size < N`인 짧은 세션은 worst를 null로 돌려줍니다(의도한 동작입니다. PoseData가 3개보다 적으면 통계로서 의미가 없습니다)

---

## 결정 2. `WORST_WINDOW_SIZE = 3` (옵션 N=3)

| 옵션 | 의미 | 트레이드오프 |
|------|------|------------|
| N=1 | 결정 1 A와 동일 | 노이즈 |
| **N=3** ⭐ | 한 번 튄 값의 영향이 1/3로 줄어듦 | rep 일부 (약 60%) 정도 |
| N=5 | 더 부드러움 | rep 하나 전체가 될 수 있어 어디가 문제인지 알기 어려움 |
| N=10 | 매우 부드러움 | 구간이 너무 길어 사용자에게 의미가 없음 |

**채택 이유**: 지금 AI는 rep이 끝날 때 push하며(`pose.py:116`) rep당 PoseData는 약 5건입니다. N=3이면 rep의 약 60%를 봅니다. 구간으로서 의미가 있고 사용자에게 어디인지 알려 주기도 쉽습니다.

**다시 정할 때**:
- AI가 push하는 빈도나 방식이 바뀔 때(코드 상수 1줄 변경)
- 운동 종목이 늘 때(런지·플랭크를 넣으면 운동마다 N이 달라야 할 수 있음)

---

## 결정 3. reason 메시지 = `"싱크로율 X% · {dominant feedback}"` (옵션 c)

| 옵션 | 예시 | 장단 |
|------|------|------|
| a. 싱크로율만 | `"싱크로율 65%"` | 정보량 부족 |
| b. 싱크로율 + 카테고리 | `"싱크로율 65% · 하체"` | 카테고리를 따로 연결해야 함 |
| **c. 싱크로율 + dominant feedback_message** ⭐ | `"싱크로율 65% · 무릎 정렬 부족"` | AI가 보내는 메시지를 그대로 써서 추가 작업이 없음 |
| d. LLM 한 줄 요약 | `"하강 시 무릎이 안쪽으로 모이는 패턴"` | 호출 비용이 들고 지금은 과한 설계 |

**채택 이유**: AI가 이미 rep마다 `PoseData.feedbackMessage`를 보내므로 추가 작업 없이 쓸 수 있습니다. dominant는 그 worst 구간에서 가장 자주 나온 메시지입니다.

**알고 받아들인 단점**:
- 메시지가 고르게 나오면 하나를 고르는 의미가 약합니다
- feedback_message가 모두 비면 `"싱크로율 X%"`만 보여 줍니다(fallback)
- AI가 비슷한 메시지를 반복해서 보내야 의미가 있습니다. 지금 `squat_analyzer`는 그렇게 동작합니다

**이후 변경**: BE-03(LLM 리포트)을 넣을 때 reason을 LLM 한 줄 요약으로 바꿀지 검토합니다.

---

## 결정 4. timeStamp = **구간 중앙 PoseData의 timestampSec**, `"MM:SS"` 형식

| 옵션 | 비고 |
|------|------|
| a. 구간 시작 | 사용자에게 "여기서부터 안 좋음" |
| **b. 구간 중앙** ⭐ | "이 시점 평균이 낮음" 가장 이해하기 쉬움 |
| c. 구간 끝 | "여기까지 안 좋음" |
| d. 최저 syncRate 단일 점 | 결정 1의 B와 맞지 않음 |

**MM:SS 형식을 고른 이유**: 한 세션이 평균 5분 이내라 HH는 필요 없습니다. 60초를 넘으면 `"01:23"`처럼 표시합니다.

**알고 받아들인 단점**: 1시간이 넘는 세션에는 HH:MM:SS가 필요하지만, 그런 세션은 worst 구간의 의미가 약합니다(지금 그런 운동은 없습니다).

---

## 결정 5. syncRateDetails = **단일 원소 리스트** (Session의 운동 1개)

| 옵션 | 비고 |
|------|------|
| **a. 운동별 종합 1원소** ⭐ | DTO 형태 그대로 ([[project_squat_first]] 단일 운동 정책) |
| b. 시계열 `[{t, sync}, ...]` | DTO 형태와 다름 (22 문서의 오류) |
| c. 빈 리스트 (LLM이 채울 자리) | 사용자 화면이 항상 비어 있음 |

**채택 이유**: `ExerciseSyncRateDto` = `{exerciseId, name, setInfo, syncRate}`는 운동별 종합 형식입니다. 한 세션에 한 운동만 하므로 항상 1원소입니다.

**setInfo = `"1세트 x {totalReps}회"` 고정**:
- BE-09(세트 도입)까지는 세트가 없어 1세트로 고정합니다
- BE-09에서 `Session.setCount`를 추가하면 그 값으로 바꿉니다(1줄 변경)

**다시 정할 때**:
- 한 세션에 여러 운동을 넣으면 → N원소로 늘립니다
- BE-09 세트 도입 → setInfo를 실제 값으로 만듭니다

---

## 결정 6. comparisonWithPrevious = **int 단순 차이** (옵션 a)

| 옵션 | 의미 | 트레이드오프 |
|------|------|------------|
| **a. 단순 차이** ⭐ | `current - last` | int로 바꿀 때 ±1 반올림. 단순하고 분명함 |
| b. 백분율 변화율 | `(current - last) / last × 100` | last=0인 경우를 따로 처리해야 함 |
| c. trending (N세션 평균 대비) | 평균 대비 변화 | 3+ 세션 데이터 필요. 처음 쓰는 사용자는 볼 수 없음 |
| d. weekly·monthly 비교 | 기간 비교 | BE-07 (패턴 분석) 이후에 의미가 있음 |

**채택 이유**: DTO가 int 3개라 차이라는 뜻이 분명합니다. 백분율은 0으로 나누는 경우가 생기고, trending은 데이터가 쌓여야 합니다.

**"직전 동일 운동"은 `exerciseId`가 같은 세션입니다.** 이미 `ReportService.java:49-53`에서 `findFirstByMemberIdAndExerciseIdAndStatus`로 찾습니다. 이번에는 찾은 lastSession을 dto로 바꾸기만 합니다.

**알고 받아들인 단점**:
- 절대값의 차이라 운동량이 적은 사용자는 변화가 작아 보입니다
- BigDecimal → int 반올림으로 ±1 차이가 납니다

**이후 변경**:
- 사용자가 요청하면 백분율 필드를 추가합니다
- BE-07을 넣은 뒤 trending으로 바꿉니다

---

## 일부러 하지 않은 것

| 안 한 것 | 이유 |
|---------|------|
| `report.getDetailedAnalysis()` JSON 파싱 | 그 JSON을 채우는 코드가 지금 없음. BE-03 LLM을 넣을 때 다시 검토 |
| `report.getComparisonWithPrevious()` JSON 파싱 | 위와 같음. lastSession으로 충분 |
| `ObjectMapper` 의존성 | 위 둘을 하지 않아 쓰지 않음. 빈 주입·import도 제거 |
| 캐싱 (Redis) | 측정하기 전에는 넣지 않음. 응답시간이 병목인지 확인한 뒤 결정 |
| worst 구간 여러 개 (top-3) | UI에서 1개만 보여 줌. 필요하면 `List<WorstSectionDto>`로 늘림 |
| `selectWorstSection`의 syncRate null 케이스에 평균값 대체 | 없는 값을 만들지 않으려고 null이 있는 윈도우는 worst 후보에서 뺌 |

---

## 측정·검증 (BE-02 완료 후)

| 항목 | 측정 방법 |
|------|---------|
| worst 구간 정확도 | 실제 사용자 영상 5건 샘플링 → 사람이 본 가장 안 좋은 구간과 알고리즘이 고른 구간 비교 |
| 단위 테스트 | 합성 PoseData로 worst 위치 확인, `< 3` 케이스, syncRate null 케이스, feedback null 케이스 |
| 응답시간 | `GET /reports/sessions/{id}` p99 — 한 세션 PoseData 100~500건 가정 |
| comparison 일관성 | 직전 세션과 차이가 통계적으로 합리적인지 (avgSyncRate ±20% 안) |

---

## 다시 검토할 때

| 바뀌는 것 | 다시 볼 결정 |
|------|---------------|
| BE-03 (LLM 리포트) 도입 | 결정 3 (reason 메시지), 결정 5 (syncRateDetails 보강) |
| BE-09 (세트 도입) | 결정 5 (setInfo를 실제 값으로) |
| 런지·플랭크 분석기 도입 | 결정 2 (WORST_WINDOW_SIZE 운동별 다름), 결정 5 ("한 세션 다중 운동") |
| BE-07 (패턴 분석) 도입 | 결정 6 (trending으로 변경) |
| 응답시간 p99 > 200ms | 캐싱 도입 검토 |
| 사용자 피드백 "worst 구간 잘못 잡힘" | 결정 1·2 알고리즘 재검토 |

---

## 결정 로그

- **2026-05-25**: 위 6개 결정을 모두 채택. 22 문서에서 틀린 2건(`findBySessionIdOrderByTimestampSecAsc`는 이미 있음, `syncRateDetails`는 시계열이 아니라 운동별 종합)을 발견. BE-02를 끝낸 뒤 22 문서를 고칠 예정.

---

## 관련 문서
- [`../tasks/22-backend-tasks-detail.md`](../tasks/22-backend-tasks-detail.md) BE-02: 작업 설명(이 문서에서 보충하고 고침)
- [`./ai-backend-coupling.md`](./ai-backend-coupling.md): 결합 방식을 정한 과정(같은 형식의 참고 문서)
