# AI가 작성한 코드 검토 기록

작성: 2026-08-01 · 갱신: 2026-08-01 (#79 등록, #78 원인 보강)
상태: **진행 중 (2026-08-01 이후 멈춤)**. 2026-07-31에 머지한 것 중 Spring 재부착·ai-server·#72·#73은 끝냈고, 테스트 3종은 자세히 보지 못했습니다.

> ## 🔄 2026-08-08: 일주일 동안 진행하지 못했고 검토할 코드는 늘었습니다
>
> §1 표의 두 줄이 **아직 ⬜**입니다: *"테스트 3종 내용 상세(552줄) — 이름만 훑음"*, *"ai-server `test_session_reattach.py`(144줄)"*.
>
> 🔴 **일주일 동안 검토할 범위도 늘었습니다.** 2026-08-01~08에 머지하거나 작업한 것 중 AI(Claude)가 작성한 코드는 다음과 같습니다.
>
> | 영역 | 검토 |
> |---|---|
> | 모니터링 (`monitoring/`, 대시보드 JSON, `SessionMetricsExportNamesTest`) | ⬜ |
> | Flyway 마이그레이션 (#115) | ⬜ |
> | CD 앞부분 워크플로 (#4) | ⬜ |
> | 관리자 API 3종 + 인덱스 통합 (#110) | ⬜ |
> | 대표 프레임 ㄹ안 + `is_correct` 삭제 (`d4cfca7`) | ⬜ |
> | 부하 테스트 환경 생성기·측정 스크립트 | ⬜ |
>
> ⚠️ **검토하면 실제로 문제가 나옵니다.** 같은 주에 대시보드 지표 3종이 20배 틀리게 계산되던 것(#127)과, «포트 경계로 보호한다»고 했지만 실제로는 막지 않던 것(#128)을 **리뷰에서** 찾았습니다.
>
> 📌 상위 계획([`26-vacation-semester2-portfolio-plan.md`](./26-vacation-semester2-portfolio-plan.md) §6)에는 AI가 쓴 코드를 이해하지 못하면 면접 질문에 답할 수 없으므로 8월에 전체 검토 시간을 확보한다고 적혀 있습니다. 지금이 그 상황이고, **방학은 3주 남았습니다.**
목적: [`26-vacation-semester2-portfolio-plan.md`](./26-vacation-semester2-portfolio-plan.md) §3 **8월 항목 ③ "AI가 쓴 코드 전체 검토"** 진행 기록
관련 문서: [`28-remaining-work-plan.md`](./28-remaining-work-plan.md) §6 · [`../decisions/session-resume-and-ai-state.md`](../decisions/session-resume-and-ai-state.md)

---

## 0. 지금 검토하는 이유

[`26-vacation-semester2-portfolio-plan.md`](./26-vacation-semester2-portfolio-plan.md) §6에 적은 위험 때문입니다.

> AI가 쓴 코드를 이해하지 못함 → 면접 질문에 답할 수 없음 → ③에 전체 검토 시간 확보 (8월)

2026-07-31 하루에 PR 5개를 머지했고, 그중 #74 하나가 **Spring과 AI 서버의 파일 21개**를 바꿨습니다. 검토할 코드가 하루 만에 크게 늘었습니다. 8월은 구현보다 ③(면접 준비)에 시간을 쓰기로 한 달이기도 합니다.

**검토 방법**: PR 리뷰처럼 실제 diff를 읽고 결정마다 *"왜 이렇게 했나"* 에 답할 수 있는지 확인합니다. 답하지 못하거나 **주석이 사실과 다른 부분**을 찾습니다. 결함이 나오면 이슈로 등록합니다([[feedback_troubleshooting_to_issues]]).

---

## 1. 진행 상황

| 대상 | 상태 |
|---|---|
| #74 Spring 재부착 (서비스·컨트롤러·DTO·ErrorCode·마이그레이션) | ✅ |
| #74 ai-server (`exercise_servicer`·`session_state`·`pose.py`·`squat_analyzer`) | ✅ |
| #72 지원하지 않는 종목 차단 | ✅ |
| #73 진행 중 세션 조회 | ✅ |
| 테스트 3종 자세히 읽기 (552줄) | ⬜ 이름만 확인 |
| ai-server 테스트 (`test_session_reattach.py` 144줄) | ⬜ |

---

## 2. 찾은 결함

| # | 내용 | 상태 |
|:--:|---|---|
| [#75](https://github.com/Shadowfit/init/issues/75) | 싱크로율 통계에 후반 구간만 반영 / max·min을 저장하지 않음 / **rep이 있는데 0.0 저장** | **수정 완료** (`ca17ec0`) |
| [#76](https://github.com/Shadowfit/init/issues/76) | 재부착할 때 트랜잭션 안에서 gRPC 응답을 기다려 커넥션 풀이 고갈될 수 있음 | **수정 완료** (`8bc417f`) |
| [#77](https://github.com/Shadowfit/init/issues/77) | 재부착 검증과 gRPC 호출 사이에 잠금 없음 (TOCTOU) | 열림. **실제 결과를 먼저 확인해야 함** |
| [#78](https://github.com/Shadowfit/init/issues/78) | worst 구간은 프레임마다 점수가 다르다고 가정하지만 `sync_rate`는 rep마다 하나의 값 | 열림. 2026-08-01 댓글에 **원인 보강** (§2-3) |
| [#79](https://github.com/Shadowfit/init/issues/79) | 다운샘플에서 "worst 프레임 대표추출"이 동작하지 않고 항상 첫 프레임만 남음 | **수정 완료** (`2abf49b`, 푸시 전). §2-4 |
| [#179](https://github.com/Shadowfit/init/issues/179) | `ExerciseAnalysisService.applyCompleteFromApp`을 **운영 코드에서 호출하지 않음** (테스트에서만 호출) | **해결 (2026-08-16)**. 삭제함. §2-5 |
| [#80](https://github.com/Shadowfit/init/issues/80) | worst `reason`이 싱크로율을 다시 말할 뿐임 / `pickDominantFeedback`이 쓰이지 않음 / `is_correct`를 읽는 곳 없음 | 열림. 처리 방향은 [`../decisions/worst-section-rep-resolution.md`](../decisions/worst-section-rep-resolution.md) §8-3에서 확정 |
| — | `Exercise` 캐시 TTL은 1시간인데 "플래그만 TRUE로 바꾸면 열린다"는 주석이 있음 | 등록하지 않음 (영향 낮음) |

**#75·#78·#79·#80의 원인은 같습니다.** `sync_rate`는 rep마다 한 번 채점하고 프레임마다 같은 값을 저장합니다(§5). 이 사실을 **네 곳**에서 서로 다르게 오해했습니다. 집계는 프레임 수만큼 가중했고(#75), worst 구간은 프레임마다 값이 있다고 봤고(#78), 다운샘플은 프레임마다 값이 다르다고 봤고(#79), reason은 가장 많이 나온 값에 의미가 있다고 봤습니다(#80). **한꺼번에 찾지 못하고 하나씩 발견했습니다.** 세 개를 찾을 때까지 네 번째를 알아채지 못했습니다.

### 2-1. #75가 중요했던 이유: 고친 버그가 다른 경로로 다시 생겼습니다

커밋 `0914082`에서 평균 싱크로율을 구할 때 null 세션을 0점으로 세던 문제를 고치면서 `filter(Objects::nonNull)`을 넣었습니다. 하지만 이 코드는 **null만** 막습니다.

재부착한 뒤 rep을 하나도 하지 않고 끝내면 AI 서버가 `avg=0.0`을 보내고 Spring은 **실제 측정값으로 저장**합니다. → `nonNull`을 통과 → 월 평균이 내려갑니다. **같은 문제가 필터로 막을 수 없는 경로에서 다시 생기고 있었습니다.**

방어 코드를 넣었다고 모든 경로를 막은 것은 아니라는 점을 배웠습니다. 면접 답변으로도 쓸 수 있습니다.

### 2-2. #78은 사용자의 질문에서 찾았습니다

검토하던 중 사용자가 **"rep 안의 각 회차마다 sync_rate가 달라야 하는 거 아니냐"** 고 물었고, 이 질문으로 `WorstSectionCalculator`의 문제를 찾았습니다. 이 코드는 3프레임씩 묶어 worst 구간을 찾습니다. 그런데 `sync_rate`는 rep 안에서 모두 같으므로 **묶어서 줄이려던 노이즈가 처음부터 없습니다.** 다운샘플 후 행이 3개보다 적게 남은 rep은 자기 값만으로 3프레임을 채우지 못해 **실제로 가장 나쁜 rep인데도 worst로 뽑히지 않습니다.**

`session-resume-and-ai-state.md` §3-3에는 고정된 프레임 수로 묶는 것이 의도한 설계라고 적혀 있습니다. 의도는 맞지만 실제 데이터에는 맞지 않습니다.

### 2-3. 같은 질문으로 더 찾은 것: #79와 #78의 원인

사용자가 **"rep 구분 안 했지 않았니"** 라고 다시 물어, 같은 원인에서 생긴 문제를 두 곳 더 확인했습니다.

**#78의 원인**: 처음 이슈에는 *"경계를 걸친 윈도우가 뽑히면 실재하지 않는 점수가 나간다"* 고 증상만 적었습니다. 실제로는 **조회하는 코드에서 rep을 알 방법이 없었습니다.** `PoseFrameProjection`(`PoseFrameProjection.java:4`)에 `(timestampSec, syncRate, feedbackMessage)` 3개만 있고 `rep_number`가 없습니다. 컬럼은 #74에서 추가했지만(`2026-07-31-add-pose-data-rep-number.sql`), 먼저 만든 이 프로젝션은 고치지 않았습니다. → **세 가지 방법 중 무엇을 골라도 프로젝션과 쿼리를 먼저 고쳐야 합니다.** 생성자 프로젝션이라 읽기(`ReportService`)와 쓰기(`SessionService.precomputeReport`)에서 호출하는 코드도 함께 바꿔야 합니다.

**#79의 원인, 참이 되지 않는 비교**: `downsampleByWorstSync`(`PoseDataService.java:104-117`)는 5프레임마다 `sync_rate`가 가장 낮은 것을 고르려고 했습니다. 하지만 배치 1개가 rep 1개이고 값이 모두 같아 **비교식(`<`)이 참이 되지 않습니다.** 실제로는 5프레임마다 첫 프레임만 남깁니다. `sync_rate`는 모두 같아 집계에는 영향이 없지만, **`joint_coordinates`는 프레임마다 다르므로 어떤 좌표가 남는지는 달라집니다.**

**잘못된 전제 하나가 여러 곳에 문제를 만들 수 있습니다.** #75를 고칠 때 `sync_rate`가 rep마다 같은 값이라는 것을 이미 알았지만 **이 값을 쓰는 다른 코드는 확인하지 않았습니다.** 결함을 고칠 때 «같은 오해를 한 곳이 또 있는지» 확인하는 과정이 필요했습니다.

### 2-4. ★ 테스트 때문에 쓰이지 않는 코드가 정상처럼 보였습니다 (#79 수정 중 발견)

#79를 고치려고 `PoseDataServiceTest`를 열어 보니, 다운샘플에서 "최저 프레임을 고른다"는 것을 **확인하는 테스트가 두 개 있었습니다.**

```java
// 예전 픽스처 — 한 배치 안에서 sync_rate 가 제각각이다
frame(0.0, 90.0), frame(0.1, 80.0), frame(0.2, 10.0), frame(0.3, 70.0), frame(0.4, 60.0),
frame(0.5, 50.0), frame(0.6, 20.0)
→ assert: 10.0 과 20.0 이 남는다  ✅ 통과
```

**이 입력은 실제 데이터에 없습니다.** 한 배치가 한 rep이고 rep 안의 `sync_rate`는 같으므로 실제로는 `frame(_, 65.0) × 7` 같은 데이터만 옵니다. 테스트는 통과했지만 **운영에서는 가장 낮은 값을 고르는 코드가 한 번도 제대로 동작하지 않았습니다.**

> **테스트가 통과해도 운영에서 그 코드가 동작한다는 뜻은 아닙니다.** 테스트 데이터가 실제 데이터의 조건을 따르지 않으면 "이런 입력을 주면 이렇게 동작한다"는 것만 확인할 뿐입니다. 그런 입력이 실제로 오지 않으면 의미가 없습니다.

§4(주석이 사실과 다름)와 **비슷한 문제**입니다. 주석이 틀리면 코드를 잘못 이해하고, 테스트 데이터가 비현실적이면 문제가 없다고 잘못 판단합니다.

고치면서 `realisticBatch(repNumber, frameCount, syncRate)` 헬퍼를 만들어 **한 배치 안의 `sync_rate`·`repNumber`가 항상 같게** 했습니다. 기존의 비현실적인 테스트 데이터는 값이 아니라 **위치**로 프레임을 고른다는 것을 보여 주는 용도로 한 개만 남겼습니다.

### 2-5. `applyCompleteFromApp`: 호출하는 코드가 없습니다

[`28-remaining-work-plan.md`](./28-remaining-work-plan.md)와 §7에는 *"앱 보고 경로에도 rep 단위 집계를 적용할지 미결"* 이라고 적었는데, 확인해 보니 **이 경로를 쓰는 곳이 없었습니다.**

```
grep "\.completeSession(" backend/src/main
→ ExerciseGrpcService.java:97  sessionService.completeSession(request)   ← SessionService(AI gRPC 콜백)
```

`ExerciseAnalysisService.completeSession(Long, SessionUpdateRequestDto)`와 `applyCompleteFromApp`은 **컨트롤러에서도 호출하지 않습니다.** 테스트에서만 호출합니다(`ExerciseAnalysisServiceTest`·`SessionMetricsRecordingTest`).

"적용할지"가 아니라 "이 코드를 남겨 둘지"를 먼저 물어야 했습니다.

✅ **해결 (2026-08-16).** [#179](https://github.com/Shadowfit/init/issues/179)로 등록하고 **삭제하기로** 했습니다. 프런트가 호출하는 종료 API는 `PATCH /sessions/{id}/end` 하나뿐입니다(`exercisesService.endSession`). 앱이 결과를 직접 보고하는 방식은 분기 2.A.ET에서 **ET-H를 고르면서(2026-05-26) 이미 폐기**했습니다. 이 코드를 살리면 기존 결정과 어긋납니다. 함께 지운 테스트 7개 중 낙관락 재시도와 재시도 횟수 초과 테스트는 지금 쓰는 gRPC 경로(`ai-callback`)에도 같은 것이 있어 빠지는 검증은 없습니다.

---

## 3. 확인했고 문제가 없던 것

**틀렸다면 영향이 컸을 코드가 맞게 돼 있는 것**도 기록합니다.

| 확인한 것 | 결과 |
|---|---|
| **재부착을 반복하면 rep 번호가 되돌아가나?** | ✅ `state.rep_count += 1`(`squat_analyzer.py:294`)을 `rep_number=state.rep_count`(`:331`)보다 **먼저** 실행합니다. 8에서 재부착하면 다음 rep은 9로 저장되고 `MAX(rep_number)`는 줄지 않습니다 |
| 스케줄러 N+1 | ✅ `findByStatus`에 `JOIN FETCH s.exercise`가 있음(`SessionRepository.java:53`) |
| `analysis_supported` 마이그레이션 파일이 빠졌나? | ✅ 있음 (`mysql/migrations/2026-07-31-add-exercises-analysis-supported.sql`) |
| `create_if_absent`가 확인과 생성을 한 Lock 안에서 하는가 | ✅ 주석대로 정확함 |
| 테스트가 충분한가 | ✅ 다른 사람의 세션과 없는 세션에 **모두 404를 반환**하는 것까지 회귀 테스트로 확인 |

---

## 4. 주석이 사실과 달랐던 것 ★ 면접 대비

**이 문서에서 가장 중요한 부분입니다.** 코드는 맞지만 *설명이 틀린* 곳은 그대로 외우면 면접에서 잘못 답하게 됩니다.

| 위치 | 적혀 있던 내용 | 실제 | 정확한 답 |
|---|---|---|---|
| `SessionRepository.java:68` | "`@Query + JOIN FETCH`로도 되지만 그러면 **LIMIT을 SQL에 못 실어** 전 행을 가져와야 한다" | **to-one 조인에는 해당하지 않습니다.** Hibernate가 `maxResults`를 메모리에서 처리하는 것은 **컬렉션 fetch join일 때뿐**입니다(`HHH000104`). 바로 다음 문장과도 모순됩니다 | "JPQL에 `LIMIT` 문법이 없어 `@Query`를 쓰면 `Pageable`을 넣어야 합니다. 파생 쿼리(`findFirst`) + `@EntityGraph`는 바로 쓸 수 있습니다. **불가능해서가 아니라 더 간단해서** 골랐습니다" |
| `SessionService.java:78` | "`@RequiredArgsConstructor`라 생성자 파라미터로는 **못 넣어** 필드 주입을 쓴다" | 생성자를 직접 쓰거나 `@ConfigurationProperties`를 쓰면 됩니다 | "**Lombok이** `@Value`가 붙은 파라미터를 만들지 못해서 필드 주입을 썼습니다" |
| `WorstSectionCalculator.java:20-22` | "단일 프레임은 **노이즈 영향이 커서** 구간으로 본다" | `sync_rate`는 rep 안에서 모두 같아 노이즈가 없습니다 | → [#78](https://github.com/Shadowfit/init/issues/78) |
| `PoseDataService.java:99-103` | "**평균이 아니라 극값을 남기는 이유**는 리포트가 '가장 안 좋았던 순간'을 필요로 하기 때문" | 비교식이 참이 되지 않아 극값을 고르는 코드가 **동작하지 않습니다.** `pose-ingest-downsampling.md` §4의 "평균 vs 대표추출" 비교도 같은 전제라 맞지 않습니다. 실제로는 두 방법에 차이가 없습니다 | → [#79](https://github.com/Shadowfit/init/issues/79). 다만 **R≈5라는 비율은 유효**합니다("몇 개를 남기나"를 실험한 것이고 #79는 "그중 어느 것"의 문제) |
| `#72` 커밋 메시지 | "분석기가 붙으면 **플래그만 TRUE로 바꾸면 열린다**" | `Exercise` 캐시가 `expireAfterWrite=1h`(`application.yml:53`)입니다. SQL로 직접 `UPDATE`하면 `@CacheEvict`가 실행되지 않아 **최대 1시간 늦거나 재시작이 필요**합니다 | "플래그를 바꾸고 캐시를 비우거나 TTL(1시간)을 기다려야 합니다" |

### 4-1. 이유를 잘 설명할 수 있는 것

| 결정 | 답변에 쓸 내용 |
|---|---|
| `findFirst`(LIMIT 1) | "회원당 활성 세션 1개"는 **DB 제약이 아니라 애플리케이션에서 지키는 규칙**입니다(유니크 제약은 `member_id` FK의 `ON DELETE CASCADE` 때문에 MySQL이 허용하지 않아 폐기, `SessionService.java:91-94`). 규칙이 깨졌을 때 한 건만 받는 메서드를 쓰면 `NonUniqueResultException`이 나서 **막힌 세션을 푸는 API가 오류로 실패합니다** |
| proto3 기본값 활용 | 이전 버전 AI 서버가 `rep_number`를 보내지 않아도 0이 들어오고 컬럼 DEFAULT와 같아 **어느 쪽을 먼저 배포해도 됩니다**(`PoseDataService.java:75-77`) |
| 타임아웃 계산을 엔티티에 둠 | 스케줄러와 재부착 판정이 **같은 계산식**을 쓰게 했습니다(`Session.timeoutThreshold`) |
| `COALESCE(MAX(rep_number), 0)` | 프레임이 0건인 세션에서도 호출하는 쪽이 null을 확인하지 않아도 되고, `rep_number`의 "알 수 없음"도 0이라 의미가 같습니다 |
| DTW를 rep 단위로 계산하는 이유 | 사람마다 운동 속도가 달라 프레임 번호끼리 1:1로 비교할 수 없습니다. DTW는 **시간축을 늘이거나 줄여** 맞추므로 시퀀스 한 쌍을 받아 숫자 하나를 돌려줍니다. 그래서 점수도 rep마다 하나입니다 |

---

## 5. 헷갈렸던 도메인 개념

| 개념 | 현재 |
|---|---|
| 세트 | **스키마에 없습니다.** `SetSummaryFormatter`가 1로 고정해 `"1세트 x N회"`로 표시합니다. BE-09에서 `Session.setCount`로 바꿀 예정입니다 |
| 회차(rep) | `exercise_sessions.total_reps`. **회차마다 sync_rate가 다릅니다**(rep마다 DTW를 다시 계산) |
| `pose_data.sync_rate` | rep마다 하나인 값을 **프레임 행마다 똑같이** 저장합니다. `(session_id, rep_number)`에 따라 정해집니다. #75에서 `GROUP BY rep_number`로 묶은 이유이고 #78의 원인입니다 |

⚠️ **세트를 추가할 때(BE-09) 확인할 것**: `rep_number`는 지금 **세션 전체에서 이어지는 번호**이고, 재부착할 때 `MAX(rep_number)` 다음부터 세는 것도 이 전제를 따릅니다. 세트마다 1부터 다시 세면 `MAX`를 쓸 수 없습니다.

---

## 6. 코드 변경 (작성 당시 푸시 전)

> **2026-08-01 갱신: 아래 브랜치 중 두 개를 푸시했습니다.** `fix/session-stats-and-tx-boundary` → [PR #81](https://github.com/Shadowfit/init/pull/81), 이 PR 위에 `feat/worst-rep-resolution` → [PR #82](https://github.com/Shadowfit/init/pull/82)(#78 ㄱ안 + 회차별 추이, 테스트 236개). 문서 브랜치도 푸시했습니다.

| 브랜치 | 커밋 | 내용 |
|---|---|---|
| `fix/session-stats-and-tx-boundary` | `8bc417f` | #76: DB 작업을 `loadReattachRequest`로 분리해 gRPC를 트랜잭션 밖에서 호출. 애노테이션 위치를 확인하는 회귀 테스트 추가 |
| | `ca17ec0` | #75: `pose_data`를 rep 단위로 집계, max/min 저장, 측정값이 없으면 null, 이전 버전 AI 대응, 숨어 있던 NPE 3개 수정 |
| `feat/worst-rep-resolution` ([PR #82](https://github.com/Shadowfit/init/pull/82)) | `a86621f` | #78 ㄱ안: worst를 rep 단위로 계산. 프로젝션에 `repNumber` 추가·`feedbackMessage` 제거, `WORST_WINDOW_SIZE`·`pickDominantFeedback` 삭제 |
| | `6d5d419` | 회차별 추이(`repTrend`) + `WorstSectionDto.repNumber` + 프론트 타입 |
| **`feat/rep-cleanup`** ⚠️ **푸시 전·PR 없음** | `2abf49b` | #79의 동작하지 않는 극값 선택 제거 + `pose-ingest-downsampling.md` §4 정정 + 비현실적인 테스트 데이터 교체(§2-4) + `WorstSectionCalculator` → `SessionAnalysisCalculator` |
| `docs/plan-sync-and-integration-candidates` ([PR #83](https://github.com/Shadowfit/init/pull/83)) | `adee12b` 외 | 계획 갱신 + 결정 문서 2건 작성 + 이 문서 |

**테스트 수**: 223 (#81) → 236 (#82) → **237** (`feat/rep-cleanup`).

### 6-1. 브랜치 순서 (2026-08-01 기준)

```
main
 ├─ PR #83  docs/plan-sync-and-integration-candidates   문서만 (독립 머지 가능)
 └─ PR #81  fix/session-stats-and-tx-boundary           #75 · #76
     └─ PR #82  feat/worst-rep-resolution                #78 · 회차별 추이
         └─ (로컬) feat/rep-cleanup                      #79 · 클래스명   ← 미푸시
```

#81 → #82 → (`feat/rep-cleanup`) 순서로 머지해야 합니다. #83은 언제든 머지할 수 있습니다.

---

## 7. 다음에 할 일

- [x] ~~브랜치 2개 **푸시 + PR**~~ → 완료. [PR #81](https://github.com/Shadowfit/init/pull/81) · [PR #82](https://github.com/Shadowfit/init/pull/82)(base는 #81) + 문서 브랜치 푸시
- [ ] 테스트 3종 자세히 검토 (552줄) + ai-server 테스트
- [ ] [#77](https://github.com/Shadowfit/init/issues/77): 고치기 전에 **실제로 어떤 일이 생기는지** 먼저 확인
- [ ] [#78](https://github.com/Shadowfit/init/issues/78): 세 가지 해결 방법 중 결정. **비교 문서 완료** → [`../decisions/worst-section-rep-resolution.md`](../decisions/worst-section-rep-resolution.md)(ㄱ안 추천, ㄴ안은 추천하지 않음, ㄷ안은 별도 작업). 조사하면서 `dtaidistance`에 워핑 경로 API(`dtw.warping_path`)가 있지만 지금은 `dtw.distance()`로 **거리만 받고 경로는 쓰지 않는 것**을 확인했습니다. ㄷ안(프레임별 점수)은 새 알고리즘을 만들지 않고 **이미 계산할 수 있는 값을 쓰는 방법**일 수 있습니다. ⚠️ 코드만 읽고 판단했고 실행해 보지 않았습니다
- [x] ~~[#79](https://github.com/Shadowfit/init/issues/79)~~ → **수정 완료**(`2abf49b`, 푸시 전). 동작하지 않는 비교를 지우고 일정한 간격으로 고른다는 내용으로 코드·주석·문서(§4)를 맞췄습니다. **실제 동작은 바뀌지 않습니다.** 🔶 남은 것: "가장 나빴던 순간의 좌표"를 남기려면 무릎각처럼 프레임마다 다른 값을 기준으로 골라야 합니다. 종목마다 기준을 정해야 해서 아직 하지 않았습니다
- [ ] **`feat/rep-cleanup` 푸시 + PR**: 로컬에만 있음(§6-1)
- [x] ~~`applyCompleteFromApp` — 부르는 코드가 없는데 어떻게 할지~~ → **✅ 삭제** ([#179](https://github.com/Shadowfit/init/issues/179), 2026-08-16). §2-5
- [ ] `is_correct`: 읽는 곳이 없고 기준값이 AI persona 기준과 다릅니다. ⚠️ `pose_data`는 월별 `PARTITION BY RANGE`라 컬럼을 DROP하면 테이블 전체를 다시 만듭니다. **지금은 0행이라 비용이 가장 적습니다**
- [ ] §4의 틀린 주석 5건 고치기
- [ ] **같은 오해를 한 곳이 더 없는지** 확인. `sync_rate`를 읽는 코드를 모두 확인한 적이 없습니다(§2-3에서 배운 점)

---

## 8. 이 검토의 한계

- **모든 코드를 검토하지 않았습니다.** 2026-07-31에 머지한 것(#72·#73·#74)만 봤고, 이전 코드(아웃박스·파티셔닝·관측성 등)는 보지 않았습니다.
- #77·#78·#79는 **코드를 따라가며 판단했고 재현하지 않았습니다.** 각 이슈에도 확인하지 않았다고 적었습니다. #79의 "배치 1개 = rep 1개"는 `ai-server/app/api/endpoints/pose.py`만 확인한 결과입니다.
- §3 "문제가 없던 것"은 **직접 확인한 항목만** 적은 것입니다. 확인하지 않은 부분도 있습니다.
- **§2-4 때문에 §3의 판단도 그만큼 믿기 어렵습니다.** 테스트가 충분하다고 적었지만, 바로 그 테스트가 동작하지 않는 코드를 통과시켰습니다. **테스트 데이터가 실제 데이터의 조건을 따르는지는 확인하지 않았습니다.**
- 고친 것(#75·#76·#79)도 **실제 데이터로 재현하거나 확인하지 않았습니다.** `pose_data`가 0행이라 모두 테스트 데이터로 확인했습니다.
