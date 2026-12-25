# 리포트 조회 경로 점검: 병목과 빠진 부분, 해결 순서

상태: **projection(2026-07-15)·복합 인덱스(2026-07-11)·precompute와 보존 정책(2026-07-24) 적용 완료.** 캐싱(⑨)과 히스토리 페이징(⑬)은 일부러 미뤘습니다(§0-C)
작성: 2026-06-14
대상: 백엔드(Spring) 포트폴리오. 리포트 조회(`GET /reports/sessions/{id}`) 코드를 읽고 실제 병목이 무엇인지, 인덱스로 풀리는 것과 풀리지 않는 것, 일반 CRUD 프로젝트와의 차이, 어디까지 확인했는지를 정리했습니다.
관련 문서: [`../portfolio/db-deep-dive.md`](../portfolio/db-deep-dive.md) §B, [`../portfolio/realmysql-experiments.md`](../portfolio/realmysql-experiments.md) §②b, [`./load-test-strategy.md`](./load-test-strategy.md) §4.6, [`./report-aggregation.md`](./report-aggregation.md), [`../portfolio/portfolio-narrative.md`](../portfolio/portfolio-narrative.md)

> ✅=코드나 측정으로 확인, 🔶=있지만 아직 문제가 되지 않았거나 구현하지 않음, ⬜=계획. **결정 표시는 사용자 확인 후에만 합니다.**
>
> **2026-12-26 코드 기준 안내:** §1~§6은 고치기 전 상태를 바탕으로 쓴 분석입니다. 지금 worst 구간 계산은 `SessionAnalysisCalculator`에 있고, 세션이 완료될 때 `SessionCompletionTx`가 같은 트랜잭션에서 한 번 계산해 저장합니다. `PoseFrameProjection`에는 §7의 4컬럼 뒤로 `id`·`leadLeg`·`torsoTiltDeg`·`staggerRatio` 등이 더 들어갔습니다. 조회 주소도 지금은 `GET /reports/session/{sessionId}`입니다. 줄 번호는 작성 당시 기준입니다.

**다루는 범위(2026-07-15)**: `docs/tasks/20-feature-roadmap.md` §1-3 "운동 리포트"는 9개 항목(메인 캘린더, 주간 요약, 실시간 피드백, 이전 기록 비교, **worst 구간 선정**, AI 리포트 자동생성, 개인화 루틴 추천, 목표 달성현황 등)을 묶은 기획서의 분류입니다. 이 문서에서 DB 관점(인덱스·projection·precompute)으로 다루는 것은 그중 **"worst 구간 선정" 하나뿐**입니다. 나머지 8개는 할 일이 다릅니다(프론트 연동만 남은 것 / AI 서비스를 새로 만들어야 하는 것 / 스키마가 없는 것 등).

---

## 0. 요약

리포트는 **읽기가 대부분(GET)이라** 쓰기 최적화(락·트랜잭션)보다 **쿼리·payload·캐싱**이 중요합니다. 작성 당시 코드에서 문제 4개(쓰지 않는 컬럼까지 읽음·매번 재계산·REPORT_NOT_FOUND·인덱스 부족)와, 규모가 작아 아직 드러나지 않은 문제 2개(버퍼풀 오염·프레임 수 제한 없음)를 찾았습니다. **인덱스는 "찾기"만 빠르게 하고**, 리포트의 실제 병목(큰 컬럼·재계산·버퍼풀 오염)은 projection과 precompute로 풀어야 합니다.

---

## 0-A. 리포트 조회 DB 설계 체크리스트 (8단계, 2026-07-15)

세션 리포트 조회 하나를 DB 관점에서 설계하고 점검할 때 이 순서로 봅니다. 뒤 단계는 앞 단계의 답이 있어야 판단할 수 있습니다(예: ⑤동시성은 ④규모를 모르면 판단할 수 없음). 앞쪽은 코드만 읽으면 답이 나오고, 뒤쪽은 가정과 장단점 판단이 필요합니다.

| # | 단계 | 이 프로젝트 결론 | 상태 |
|---|---|---|---|
| ① | 저장 구조 파악 | `exercise_sessions`→`pose_data`(행이 큼, 추가만 함)→`reports`(집계) | ✅ |
| ② | 저장한 컬럼과 조회하는 컬럼 비교 (over-fetch) | 8개 저장 컬럼 중 조회는 3개(timestamp_sec·sync_rate·feedback_message)만 사용 → projection 적용 | ✅ 적용 완료(§7) |
| ③ | 접근 패턴별 인덱스 (등호 먼저·범위/정렬 나중) | `(session_id, timestamp_sec)`, `(member_id, start_time)`, `(member_id, exercise_id, status, start_time)` | ✅ 측정 완료(§4) |
| ④ | 규모 계산 (가정으로 미래 데이터양 예측) | DAU 1,000 가정 → 월 ~1억 행 | ✅ 가정 명시 |
| ⑤ | 동시성 (④의 트래픽 규모로 충돌 빈도 판단) | 세션 status 낙관락(적용), DailyLog 원자 upsert(적용) | ✅ 코드 적용 완료 |
| ⑥ | precompute 여부 (읽을 때 하던 계산을 쓸 때로 옮김) | 세부 설계 4가지(§9) | ✅ 완료(2026-07-24) |
| ⑦ | 보존 정책 (원본을 언제까지 둘지) | 6가지 항목(§9-B) | ✅ 완료(2026-07-24) |
| ⑧ | N+1 체크 | `SessionRepository.findSessionWithExerciseById`가 `JOIN FETCH s.exercise` 사용. 이미 막혀 있음 | ✅ 확인 완료 |

**다루지 않는 것(지금 규모에서 이득이 작음)**: read replica 분리. 캐싱은 §0-B ⑨를 보세요. "이득이 작다"와 별개로 무효화 설계가 없는 상태라 완전히 제외할 항목은 아닙니다(외부 리뷰로 정정, 2026-07-15).

---

## 0-B. 리포트 조회: 성능 이외의 체크리스트 (⑨~⑭, 2026-07-15, 외부 리뷰 반영)

§0-A의 8단계는 쿼리 성능과 정합성에 대한 것입니다. 리포트 조회에는 캐시 무효화·시간 경계·빈 데이터 처리·권한·페이징·트랜잭션 경계도 있다는 외부 리뷰를 받고 코드와 비교해 정리했습니다.

| # | 항목 | 확인 내용 | 상태 |
|---|---|---|---|
| ⑨ | 캐싱 & 무효화 | `exercises`·`feedbackTemplates`·`exerciseReferences`엔 `@Cacheable` 있으나 리포트/주간요약엔 캐시 자체가 없음 | ❌ **없음.** 캐싱도, 무효화 설계도 없음 |
| ⑩ | 시간 경계 / 집계 기준 | `docker-compose.yml`에 `TZ: Asia/Seoul`(백엔드·DB 둘 다) → `LocalDate.now()`가 KST 기준 정확. 주 시작요일도 `DayOfWeek.MONDAY` 명시 | ✅ 처리됨 |
| ⑪ | 결측 데이터 / 빈 리포트 | `getWeeklyActivity`: 그 주 세션 0건이어도 NPE 없이 0값 응답(`totalMinutes=0` 등 방어적 처리) | ✅ 처리됨 |
| ⑫ | 권한 경계 (IDOR) | ~~조회 후 검증(fetch-then-check) 패턴~~ → **✅ 해결(2026-07-15)**: `SessionRepository.findSessionWithExerciseByIdAndMemberId`로 소유권을 WHERE절에 넣음. 없는 세션이든 남의 세션이든 똑같이 `SESSION_NOT_FOUND`를 돌려줘 존재 여부를 알리지 않음 | ✅ 해결 |
| ⑬ | 페이징 전략 | 리포트 히스토리 목록 엔드포인트 자체가 없음(단일 세션 조회만 존재) — **일부러 미룸**(§0-C) | ⬜ 미착수, 시작 조건을 적어 둠 |
| ⑭ | 읽기 트랜잭션 & OSIV | ~~기본값(켜짐) 그대로~~ → **✅ 해결(2026-07-15)**: `application.yml`·테스트 yml 둘 다 `open-in-view: false` 명시. 전체 테스트 통과(숨은 lazy 접근 없음 확인, 단 테스트 파일 4~5개뿐이라 전체 엔드포인트 커버는 아님) | ✅ 해결 |

**우선순위 판단(외부 리뷰, 2026-07-15)**: ⑫·⑭는 비용이 적고 구조가 안전해지므로 그날 처리했습니다. ⑨·⑬은 지금 하면 너무 이른 최적화·설계라 일부러 미뤘고, 시작 조건은 §0-C에 있습니다.

---

## 0-C. 일부러 미루는 것: ⑨ 캐싱, ⑬ 페이징 (2026-07-15)

**⑨ 캐싱: 지금은 하지 않습니다.** DAU 1,000을 가정하면 ③(인덱스)·⑧(N+1 차단)만으로도 리포트 쿼리가 충분히 빠릅니다. 캐시를 넣으면 "무효화"(세션을 저장할 때 어느 캐시를 지울지)에서 새로운 버그가 생길 수 있어, 측정에서 느린 쿼리가 나오기 전에는 손해가 더 큽니다(premature optimization).
- **대신 할 것**: 슬로우 쿼리 로그와 측정만 켜 둡니다. "언제 캐싱이 필요한지"를 데이터로 판단하기 위해서입니다.
- **시작 조건**: 슬로우 쿼리 로그에 리포트나 주간요약 쿼리가 실제로 나타날 때.

**⑬ 페이징: 히스토리 엔드포인트가 없어 지금은 할 일이 없습니다.** 기능을 만들 때 함께 설계합니다.
- **미리 정해 두는 것**: offset이 아니라 **cursor(created_at + id) 페이징으로 시작**합니다. 시계열 데이터라 나중에 offset에서 cursor로 바꾸는 비용이 처음부터 cursor로 만드는 것보다 큽니다.
- **시작 조건**: 리포트 히스토리 목록 기능(`20-feature-roadmap.md`)을 시작할 때.

둘 다 "하지 않았다"가 아니라 "일부러 미뤘고, 이 조건이 되면 시작한다"로 기록합니다.

---

## 1. 조회 경로 (작성 당시 코드 기준)

`ReportService.getSessionReport`([`ReportService.java:33`](../../backend/src/main/java/com/shadowfit/service/report/ReportService.java))가 보내는 쿼리 4개입니다.

```
GET /reports/sessions/{id}
 1. findSessionWithExerciseById         ← JOIN FETCH s.exercise (SessionRepository.java:16)
 2. reportRepository.findBySessionId     ← Report 1행, 없으면 REPORT_NOT_FOUND (ReportService.java:41)
 3. findFirstByMemberIdAndExerciseIdAndStatusOrderByStartTimeDesc  ← 이전 세션(비교용)
 4. findFramesBySessionId ← pose_data 4컬럼 projection (2026-07-15 적용 당시 3컬럼, §7)
```

이후 `buildReportResponse` → `selectWorstSection`([`:74`](../../backend/src/main/java/com/shadowfit/service/report/ReportService.java))에서 연속 3프레임(`WORST_WINDOW_SIZE=3`)씩 옮겨 가며 syncRate가 가장 낮은 구간을 **자바 메모리에서 O(N)으로 다시 계산**합니다.

**데이터**: pose_data 1행 = 분석 프레임 1개입니다. `joint_coordinates`(@Lob TEXT, [`PoseData.java:26`](../../backend/src/main/java/com/shadowfit/model/exercise/PoseData.java))는 프레임마다 랜드마크 33개의 JSON으로 약 2.3KB입니다. 세션당 약 750행이면 약 1.7MB입니다.

---

## 2. 찾은 문제 (코드 기준)

| # | 문제 | 상태 | 코드 근거 |
|---|------|------|-----------|
| ① ([조건](../portfolio/realmysql-experiments.md#projection-98-7)) | ~~**큰 컬럼까지 읽음(over-fetch)**: 엔티티 전체를 읽는데 worst 계산은 당시 `syncRate`·`timestampSec`·`feedbackMessage` 3개만 씀. `joint_coordinates`는 **한 번도 쓰지 않음**~~ | **✅ 해결(2026-07-15)** | `findFramesBySessionId`(적용 당시 3컬럼 → **현재 4컬럼**, §7)로 교체. 측정(§②b): payload −98.7%, warm 쿼리 **8x**(로컬 412만 행) → **29~41x**(AWS 1억 행, 2026-07-15 재검증) |
| ② | **읽을 때마다 재계산**: precompute 없이 GET마다 worst 구간을 다시 계산 | **✅ 해결(2026-07-24, §9)** | `selectWorstSection`을 매번 호출 |
| ③ | **REPORT_NOT_FOUND**: `completeAnalysis`가 `session`만 UPDATE하고 `reports`에는 쓰지 않음 → 실제 세션은 Report 행이 없음 → 404 | **✅ 해결(2026-07-24, §9)** | `applyCompleteFromApp`([`ExerciseAnalysisService.java:217`](../../backend/src/main/java/com/shadowfit/service/exercise/ExerciseAnalysisService.java)) session만 UPDATE / `reports`는 `data.sql:168` (Flyway 도입 #118 때 삭제 — 지금은 [`V2__seed_master_data.sql`](../../backend/src/main/resources/db/migration/V2__seed_master_data.sql)) 시드뿐 |
| ④ | ~~**exercise_sessions 인덱스 부족**: `(member_id, start_time)` 등 복합 인덱스 없음(FK 단일뿐) → 캘린더·이전세션 쿼리 filesort~~ | **✅ 해결(2026-07-11)** | `idx_session_member_starttime` 추가(`schema.sql:71` (Flyway 도입 #118 때 삭제 — 지금은 [`V1__baseline.sql`](../../backend/src/main/resources/db/migration/V1__baseline.sql))), 측정: 월간 조회 1675행 Filter → 143행 Index range scan(cost 91.4→64.6), 연간 조회는 Covering index scan으로 전환. 커밋 `dbb0fec`<br>🔀 **2026-08-07**: 이 인덱스는 `idx_session_member_status_start (member_id, status, start_time)`로 통합돼 이름이 없어짐([#110](https://github.com/Shadowfit/init/issues/110), [`session-index-composition.md`](./session-index-composition.md)). 문제는 그대로 해결된 상태. 다만 `status`를 건너뛰어야 해 읽는 행이 14 → 20으로 늘어남(절대 0.03ms) |
| ④-1 | ~~**"직전 동일 운동" 조회에는 ④의 인덱스가 맞지 않음**: `findFirstByMemberIdAndExerciseIdAndStatusOrderByStartTimeDesc`(이전 기록 비교용)는 `member_id, exercise_id, status`로 필터하는데 `idx_session_member_starttime(member_id, start_time)`엔 `exercise_id`·`status`가 없어 member_id로 찾은 뒤 filter~~ | **✅ 해결(2026-07-15)** | 측정: 기존 인덱스만 있을 때 `rows=1675, filtered=5.19%, Using where`. `idx_session_member_exercise_status_start(member_id, exercise_id, status, start_time)` 추가 후 `filtered=100%`, filter 단계 제거(`schema.sql` `exercise_sessions`) |
| ⑤ | **버퍼풀 오염**: 조회가 오래된 큰 원본을 읽어 자주 쓰는 데이터가 밀려남 | 🔶 일어날 수 있지만 규모가 작아 아직 없음 | DAU가 작아 리포트 조회가 드묾 |
| ⑥ | **프레임 수 제한 없음**: R(프레임/세션)에 상한이 없음(fps를 강제하지 않음) → 아주 긴 세션이 수십~수백 MB를 읽고 O(N) 루프를 돌아 OOM 위험 | 🔶 가능하지만 아직 없음 | 정상 750행, [`load-test-strategy.md`](./load-test-strategy.md) §4.5 "R 위로 열림" |

---

## 3. 인덱스로 풀리는 것과 풀리지 않는 것 (핵심)

읽기를 단계로 나누면 인덱스는 **①찾기만** 맡습니다.

| 시계열 읽기의 단계 | 인덱스로 풀리나 |
|---|---|
| ① 어느 행/범위 찾고 정렬 | ✅ **풀림** (리포트 한 건은 이미 최적. 캘린더도 복합 인덱스 추가로 해결=문제④, 2026-07-11) |
| ② 찾은 큰 행의 JSON 읽기 | ❌ projection |
| ③ worst 구간 재계산 | ❌ precompute |
| ④ 오래된 원본의 버퍼풀 오염 | ❌ 분리 |

- 리포트 한 건은 `idx_session_timestamp(session_id, timestamp_sec)`(`schema.sql:86` (Flyway 도입 #118 때 삭제 — 지금은 [`V1__baseline.sql`](../../backend/src/main/resources/db/migration/V1__baseline.sql)))로 **①이 이미 최적**입니다(세션 안으로 한정, filesort 0, [`db-deep-dive.md`](../portfolio/db-deep-dive.md) §4.3). → 남는 병목 ②③⑤는 모두 **인덱스로 풀리지 않습니다**.
- **여러 세션을 보는 조회(캘린더·이전세션)는 ①의 인덱스가 부족했지만 해결했습니다**(문제④, `idx_session_member_starttime` 추가). 회원별로 계속 쌓이는 데이터라 인덱스가 없으면 갈수록 느려지는 구조였습니다(pose_data와 반대).

**쓰기(적재)에서는 반대입니다.** 적재할 때 인덱스는 *비용*입니다(쓰기 증폭·페이지 분할). 시딩할 때 인덱스를 빼고 나중에 한꺼번에 만든 이유이기도 합니다([`realmysql-experiments.md`](../portfolio/realmysql-experiments.md) §3). → 인덱스가 돕는 것은 "읽기의 찾기" 하나뿐입니다.

---

## 4. 일반 CRUD와 시계열 읽기의 차이

| | 일반 (게시판·쇼핑몰·CRUD) | 이 프로젝트 (시계열 적재 + 계산한 리포트) |
|---|---|---|
| 자주 읽는 것 | 목록·검색(여러 행) | 리포트 한 건(세션에 딸린 프레임들) |
| 행 특성 | 작고 균일 | **행마다 큰 JSON(2.3KB, 행 안 저장)** |
| 주 문제 | N+1, 인덱스 부재→풀스캔, 깊은 offset | **쓰지 않는 큰 컬럼 읽기·재계산·버퍼풀 오염·OLTP에 원본 저장** |
| 인덱스 추가 효과 | 큼 | 이미 최적이라 작음 |
| projection 효과 | 작음(행 작음) | **큼(−98.7%).** 단 precompute·폴백 경로 한정(§7 아래 📌) ([조건](../portfolio/realmysql-experiments.md#projection-98-7)) |
| 해결 성격 | 정해진 방법이 있음 | **판단이 필요**(비정규화·분리) |

→ 같은 "읽기"라도 **병목이 어느 단계에 있느냐**가 달라 인덱스의 중요도가 다릅니다. 비슷한 프로젝트도 *제대로 측정하면* 같은 문제를 찾겠지만 대부분 측정하지 않아 모릅니다. → **차이는 "문제가 있다는 것"이 아니라 "측정해서 찾았다는 것"입니다**([`db-deep-dive.md`](../portfolio/db-deep-dive.md) §0.3).

---

## 5. 어디까지 확인했나 (과장하지 않기)

| 구분 | 항목 | 의미 |
|---|---|---|
| **있음 + 측정함** | ① over-fetch (projection −98.7% 측정, [조건](../portfolio/realmysql-experiments.md#projection-98-7)) | 코드에 있고 합성 볼륨으로 측정. 단 **그 쿼리를 쓰는 곳은 precompute·폴백뿐** |
| ✅ **해결됨(2026-07-24)** | ② 재계산, ③ REPORT_NOT_FOUND | 코드/스키마에서 확인한 문제. precompute로 해결(§9) |
| ✅ **해결됨(2026-07-11)** | ④ 인덱스 부족 | `idx_session_member_starttime` 추가, 측정 확인 — 커밋 `dbb0fec` |
| 🟡 **아직 드러나지 않음 (규모가 작음)** | ⑤ 버퍼풀 오염, ⑥ 무제한 프레임 | 일어날 수 있지만 DAU가 작아 아직 없음 |

**정리하면** "운영 중에 난 장애"가 아니라 "**코드를 읽고 측정해서 찾고 판단한 것**"입니다. 실제 사용자가 적어 지금 불편한 것은 아니지만 코드에는 있던 문제입니다. 면접에서는 **"있고 측정한 것"과 "일어날 수 있지만 아직 없는 것"을 나눠** 말해야 과장도 아니고 약해 보이지도 않습니다.

---

## 6. 어떤 방법이 무엇을 푸나

| 문제 | projection | precompute | 복합 인덱스 | 다운샘플 |
|---|---|---|---|---|
| ① 쓰지 않는 큰 컬럼 읽기 | ✅ | ✅ | | |
| ② 재계산 | | ✅ | | |
| ③ REPORT_NOT_FOUND | | ✅ | | |
| ④ 인덱스 부족(캘린더) | | | ✅ **완료(2026-07-11)** | |
| ⑤ 버퍼풀 오염 | 🔶 일부 | ✅ | | |
| ⑥ 프레임 수 제한 없음 | ❌ | ✅ | | ✅ |

→ **precompute 하나로 6개 중 여러 개가 함께 풀립니다**(세션이 끝날 때 worst 구간과 요약을 `reports`에 한 번 저장 → 조회할 때 원본을 0개 읽음). projection은 그 전까지 부담을 줄이는 방법(행 크기만)이고, 복합 인덱스는 별개 문제(세션 히스토리, 완료)이며, 다운샘플은 프레임 수 자체를 줄입니다([`pose-ingest-downsampling.md`](./pose-ingest-downsampling.md)).

**추천했던 순서(이후 모두 완료)**: ① projection(가벼움, 쿼리/DTO만) → ② precompute(`completeAnalysis`에서 Report 생성 + worst 저장, ③·⑥도 해결) → ~~③ 복합 인덱스(캘린더)~~ **완료** → ④ raw TTL.

**함께 찾은 버그(2026-07-11)**: 복합 인덱스를 재다가 `calculateConsecutiveDays`(연속일수 계산)가 실제 세션 데이터가 있으면 항상 500(`java.sql.Date` → `LocalDate` 컨버터 없음, `ConverterNotFoundException`)을 내는 것을 찾아 고쳤습니다. 그전에는 테스트 결과가 늘 빈 배열이라 드러나지 않았습니다. `GET /reports/calendar`는 실제 사용자 데이터가 있으면 사실상 늘 실패했을 것입니다. 인덱스와는 관계없는 버그이고 커밋은 `eed807e`입니다.

---

## 7. projection 구현 (**적용 완료 2026-07-15**)

파일 3개를 바꿨습니다(`PoseFrameProjection.java` 신규, `PoseDataRepository.java`, `ReportService.java`). 기존 `findBySessionIdOrderByTimestampSecAsc`는 지웠습니다(테스트는 `findAll`/`count`만 써서 영향이 없고 전체 테스트 통과를 확인했습니다).

**① 새 DTO**: `dto/report/PoseFrameProjection.java` **(적용 시점 원문, 3컬럼)**
```java
package com.shadowfit.dto.report;

// worst 구간 계산에 필요한 3컬럼만. joint_coordinates(2.3KB) 제외 → JSON 을 꺼내 보내지 않는다(#822: off-page 회피가 아니다).
public record PoseFrameProjection(Double timestampSec, Double syncRate, String feedbackMessage) {}
```

**② Repository**: 명시적 JPQL로 컬럼 고정 **(적용 시점 원문)**
```java
@Query("SELECT new com.shadowfit.dto.report.PoseFrameProjection(" +
       "p.timestampSec, p.syncRate, p.feedbackMessage) " +
       "FROM PoseData p WHERE p.session.id = :sessionId ORDER BY p.timestampSec ASC")
List<PoseFrameProjection> findFramesBySessionId(@Param("sessionId") Long sessionId);
```
생성된 SQL: `SELECT timestamp_sec, sync_rate, feedback_message FROM pose_data WHERE session_id=? ORDER BY timestamp_sec` (joint_coordinates 없음). `p.session.id`는 FK 컬럼을 바로 씁니다(session을 조인하지 않음).

> 🔴 **위 두 블록은 2026-07-15에 적용한 원문이고 현재 코드가 아닙니다.** §②(b)의 −98.7%·8x를 잰 것이 이 3컬럼이라 근거로 남겨 둡니다. 그 뒤 **컬럼이 두 번 바뀌었습니다.** `repNumber`를 넣었고([#78](https://github.com/Shadowfit/init/issues/78): `sync_rate`가 rep 안에서 같은 값이라 rep을 모르면 계산이 rep 경계를 넘는 것을 막을 수 없음), `feedbackMessage`를 뺐고([#80](https://github.com/Shadowfit/init/issues/80): 값이 문자열 3개뿐이고 모두 `sync_rate`를 임계값과 비교한 결과라 같은 말의 반복), `smoothedKneeAngle`을 넣었습니다(§4-ㄹ: rep **안의** 프레임을 고르려면 프레임마다 실제로 다른 값이 필요). 정렬도 rep 우선으로 바뀌었습니다.

**2026-08-20 형태 (4컬럼)**: [`PoseFrameProjection.java`](../../backend/src/main/java/com/shadowfit/dto/report/PoseFrameProjection.java) · [`PoseDataRepository.java:29-33`](../../backend/src/main/java/com/shadowfit/repository/exercise/PoseDataRepository.java)
```java
public record PoseFrameProjection(
        Double timestampSec, Double syncRate, Integer repNumber, Double smoothedKneeAngle) {}

@Query("SELECT new com.shadowfit.dto.report.PoseFrameProjection(" +
       "p.timestampSec, p.syncRate, p.repNumber, p.smoothedKneeAngle) " +
       "FROM PoseData p WHERE p.session.id = :sessionId " +
       "ORDER BY p.repNumber ASC, p.timestampSec ASC")
List<PoseFrameProjection> findFramesBySessionId(@Param("sessionId") Long sessionId);
```
**`joint_coordinates`를 싣지 않는 방침은 그대로입니다.** 늘어난 두 컬럼은 숫자 하나씩이라 JSON을 꺼내 보내는 비용이 다시 생기지 않습니다. −98.7%의 **이유**(JSON을 보내지 않음)는 그대로이고, 달라질 수 있는 것은 **소수점 정도**입니다(미측정, [`projection-end-to-end-remeasure.md`](./projection-end-to-end-remeasure.md) Q5).

**③ ReportService**: `selectWorstSection`/`buildWorstReason`/`pickDominantFeedback`의 인자를 `List<PoseFrameProjection>`로, 접근자를 `getSyncRate()→syncRate()` 등으로 바꿨습니다. 호출하는 곳(`:51`)은 `findFramesBySessionId`로 바꿨습니다.

> 🔴 **③도 적용 당시의 설명입니다.** `pickDominantFeedback`은 [#80](https://github.com/Shadowfit/init/issues/80)으로 없어졌고, worst 구간 계산은 `ReportService`에서 [`SessionAnalysisCalculator`](../../backend/src/main/java/com/shadowfit/service/report/SessionAnalysisCalculator.java)로 옮겼습니다(당시 `ReportService` 106행과 `SessionService` 327행이 프로젝션을 읽어 넘겼습니다).

> 기존 `findBySessionIdOrderByTimestampSecAsc`는 바꾼 뒤 쓰는 곳이 없어 지웠습니다(테스트는 `findAll`/`count`만 씀).

**측정**([`realmysql-experiments.md`](../portfolio/realmysql-experiments.md) §②b. 2026-06-02, warm, 750행/세션, **로컬 412만 행, 3컬럼 때의 프로젝션**): payload 1,716.8KB→22.4KB(−98.7%), warm 쿼리 12.1ms→1.5ms(8x). 바이트는 −98.7%인데 시간은 −87%인 이유는 750행을 찾는 고정 비용은 남고 JSON을 꺼내 보내는 비용만 없어지기 때문입니다(바이트와 시간은 비례하지 않음). ⚠️ 정정(#822): 처음에는 이것을 «off-page JSON I/O»로 적었지만 이 크기는 off-page가 아니라 행 안에 저장됩니다([측정](../../loadtest/results/json-offpage-check-2026-10-02/)).

**AWS 1억 행 재검증(2026-07-15)**: payload 1,740.1KB→22.6KB(−98.7%, 같음), warm 쿼리 **40.6ms→1.4ms(29~41x)**. 412만 행 때의 8x보다 배수가 커졌습니다. 테이블이 25배(~230GB)로 커져 버퍼풀(2GB)에 들어가는 비율이 줄었지만, 배수가 왜 커졌는지는 **밝히지 못했습니다**. 처음에는 «off-page 랜덤 I/O가 캐시에 덜 걸린 탓»으로 적었지만 JSON이 행 안에 있으면 projection도 같은 페이지를 읽습니다(#822). 결론(−98.7%·배수 증가)은 잰 값 그대로입니다. ⚠️ 이 쿼리는 세션당 한 번 도는 precompute에서 쓰므로 **사용자가 느끼는 지연이 아니라 그 작업이 쓰는 자원을 줄인 것**으로 봐야 합니다.

> 📌 **조건 (2026-08-17)**: 🔴 **보통의 리포트 조회는 이 쿼리를 부르지 않습니다.** `ReportService.resolveDetailedAnalysis`가 저장된 `detailed_analysis`를 파싱하고 끝내므로, projection을 쓰는 곳은 **precompute**와 **폴백**(그 컬럼이 비었거나 구버전일 때) 둘뿐입니다. → 보통의 응답 시간에 주는 효과는 **0**입니다. 단 이것은 **코드를 읽은 것이고 아직 재지 않았습니다**([`./projection-end-to-end-remeasure.md`](./projection-end-to-end-remeasure.md) Q1이 «0임을 재는 것»을 첫 목표로 정했습니다). 또 위 수치는 **3컬럼 때** 값이고 4컬럼으로는 다시 재지 않았습니다. 조건 전체는 [`realmysql-experiments.md §②b` 조건표](../portfolio/realmysql-experiments.md#projection-98-7)에 있습니다.

**⚠️ 나중에 더할 수 있는 컬럼 (BE-09 세트 도입, 작성 당시 보류)**: `pose_data`에 `set_index` 컬럼이 생기면([`22-backend-tasks-detail.md#BE-09`](../tasks/22-backend-tasks-detail.md)) `PoseFrameProjection`에도 `setIndex`를 넣어야 합니다. worst 구간을 세션 전체가 아니라 세트 단위로 계산하게 될 수 있기 때문입니다. BE-09는 스쿼트 외 운동을 더할 때까지 보류라 미리 넣지 않았습니다(YAGNI). **(2026-08-20 주: 이 DTO는 그 사이 이미 두 번 바뀌었습니다. #78·#80·§4-ㄹ. 4컬럼이고, `setIndex`는 다섯 번째가 됩니다.)**

---

## 8. 결정 목록 (모두 완료)

- [x] projection 적용 (§7): **적용 완료 2026-07-15**
- [x] precompute 시작: **완료(2026-07-24)**. `SessionService.applyComplete`가 세션을 완료할 때 `WorstSectionCalculator`로 계산해 `reports.detailed_analysis`에 저장했습니다(③·⑥ 함께 해결). 세부 결정 4가지는 §9에 있습니다
- [x] exercise_sessions 복합 인덱스 추가: **완료(2026-07-11)**, `mysql/schema.sql:83` `idx_session_member_starttime(member_id, start_time)` (§2 ④ 참고). 체크박스를 고치지 않은 것을 2026-07-15에 찾았습니다. 🔀 2026-08-07 `idx_session_member_status_start`로 통합(#110)
- [x] 작업 순서: projection(2026-07-15)을 먼저, **precompute**(2026-07-24)를 다음에 해서 둘 다 완료했습니다
- [x] pose_data 파티션 스키마 반영: **완료(2026-07-20, PR #43)**. FK 제거 대체(B5) 포함. [`pose-data-partition-fk-tradeoff.md`](./pose-data-partition-fk-tradeoff.md)
- [x] raw TTL(보존 정책) **자동화**(DROP PARTITION 스케줄러): **완료(2026-07-24)**. `PoseDataPartitionScheduler`를 새로 만들었습니다. 설계는 §9-B

---

## 9. precompute 설계: 정해야 했던 4가지 (2026-07-15 정리, 2026-07-24 구현)

"세션을 완료할 때 한 번 계산해 `reports`에 저장하고 조회할 때는 읽기만 한다"는 방향은 §6·§8에서 정했습니다. 아래 4개는 **그 방향 안에서 정해야 했던 세부 설계**입니다.

### 9-1. 계산 로직 위치: 순환 의존 피하기 — ✅ 결정(2026-07-24)

`selectWorstSection`/`buildWorstReason`/`pickDominantFeedback`(당시 `ReportService`, 읽기 전용)을 쓰는 쪽(`SessionService.applyComplete`)에서도 불러야 했습니다. `SessionService`가 `ReportService`를 바로 의존하면 나중에 `ReportService`가 `SessionService`를 참조할 때 순환 의존이 됩니다.
- **결정: 후보 A 채택.** 계산 로직을 별도 컴포넌트 `WorstSectionCalculator`로 빼고 `ReportService`(읽기)·`SessionService`(쓰기, precompute)가 함께 씁니다. `SessionService.applyComplete`가 이미 `DailyLogService`를 같은 방식(완료할 때 다른 서비스 호출)으로 쓰고 있어(당시 `SessionService` 133행) 일관되고, `ReportService`가 "읽기 전용"이라는 관례도 지킵니다. (고르지 않은 후보 B: `SessionService`가 `ReportService`를 바로 의존. 클래스는 하나 덜 늘지만 읽기 전용 관례가 깨지고 순환 의존 위험이 있음.)

### 9-2. 트랜잭션 경계: 세션 완료와 리포트 생성을 함께 처리 — ✅ 구현됨

세션은 `COMPLETED`인데 `reports` 행이 없는 상태(③번 문제)가 다시 생기면 안 됩니다.
- **선택**: `applyComplete`와 리포트 생성을 **같은 트랜잭션**에서 합니다. 하나라도 실패하면 세션 완료가 롤백됩니다. 지금 코드도 이렇습니다(`SessionCompletionTx`).

### 9-3. 계산이 실패할 때 — ✅ 후보 A로 구현됨

`findFramesBySessionId` 조회나 worst 구간 계산이 실패하면 어떻게 할지입니다.
- **후보 A(구현)**: 세션 완료를 실패시킵니다(9-2와 이어짐). 낙관적 락 재시도와 AI 콜백 재전송으로 다시 시도합니다. pose_data가 0건인 것은 실패로 보지 않고 빈 결과로 저장합니다
- **후보 B**: 세션은 완료시키고 리포트는 null/기본값으로 저장한 뒤 별도 배치로 채웁니다(③번 문제가 다른 형태로 다시 생길 위험)

### 9-4. precompute 이전에 완료된 세션의 백필

precompute를 넣기 전에 이미 `COMPLETED`된 세션은 `reports` 행이 없거나 비어 있을 수 있습니다.
- **후보**: 한 번만 도는 마이그레이션 스크립트로 과거 세션의 `reports`를 만듭니다. 다만 당시 실사용자가 없는 캡스톤이라 대상이 거의 없을 가능성이 컸습니다(과한 설계 주의).

---

## 9-B. 원본 보존 정책(raw TTL) 설계: 6가지 항목 — ✅ 모두 완료(2026-07-24)

> **2026-07-24 갱신**: precompute(§9)를 먼저 구현하면서 ②(지워도 되는 근거)가 생겼고, 이어서 TTL 자동화(⑤⑥)와 나머지 안전장치(보존 기간·보관·안전 여유·검증)까지 모두 정하고 구현했습니다. `PoseDataPartitionScheduler`(신규, `com.shadowfit.service.exercise`)에 있습니다.

`pose_data` TTL(§6 ④)은 개념과 측정([`realmysql-experiments.md` §②d · 조건](../portfolio/realmysql-experiments.md#drop-partition-625x), DROP PARTITION 625배), 스키마 반영(PR #43), 자동화까지 모두 끝났습니다. ①~④는 **정책 설계**, ⑤~⑥은 **운영**입니다.

| # | 항목 | 내용 | 이 프로젝트 상태 |
|---|---|---|---|
| ① | 버퍼 vs 영속 구분 | `pose_data`(raw, 단기) vs `reports`(집계, 영속) | ✅ 판단 완료(`db-deep-dive.md` §2-0) |
| ② | 삭제 근거 | 원본은 요약이 `reports`에 이미 저장됐을 때만 지울 수 있음 | ✅ precompute 완료(2026-07-24, §9)로 지울 수 있게 됨 |
| ③ | 삭제 방법 | DROP PARTITION vs DELETE 중 DROP 채택(625배[행당 570배], 디스크 즉시 회수 · [조건](../portfolio/realmysql-experiments.md#drop-partition-625x)) | ✅ 측정 완료 |
| ④ | 파티션 단위 | 월별. 일별은 관리할 것이 많고 연별은 만료 단위가 너무 큼 | ✅ 월별 14파티션 + `pfuture`, 실스키마 반영(`mysql/schema.sql`, PR #43) |
| ⑤ | 실행 방법 | 스케줄러가 주기적으로 DROP/ADD PARTITION 실행 | ✅ `PoseDataPartitionScheduler` 신설, 매일 새벽 4시(`@Scheduled(cron=...)`), `SessionTimeoutScheduler`와 같은 방식 |
| ⑥ | 파티션 유지보수 | 미래 파티션(`pfuture`)이 계속 커지지 않도록, 다다음 달 파티션을 미리 만들어야 함 | ✅ 이번 달 기준 +2개월(`lookahead-months`)까지 항상 실명 파티션 유지, 부족하면 `REORGANIZE PARTITION pfuture INTO (...)`로 확장 |

**정한 안전장치 (2026-07-24 확정)**:
- **보존 기간**: 이번 달(쓰는 중)과 지난 1개월(`retention-buffer-months: 1`)만 남기고 그 이전 파티션은 지웁니다. precompute가 있어 원본을 오래 둘 이유가 없고, 개인정보보호법 제21조 "지체없이 파기"의 취지에도 짧게 두는 것이 맞다고 봤습니다.
- **따로 보관할지**: **하지 않고 완전히 폐기합니다.** S3로 옮기는 것은 저장 위치만 바꾸는 것이지 파기가 아니고, 핵심 요약은 이미 `reports`에 남아 있어 원본을 따로 둘 이유가 약합니다. 새 인프라(S3 버킷·수명주기)를 만드는 것도 `db-portfolio-roadmap.md §9` "의식적으로 안 할 것"과 맞지 않습니다.
- **잘못 지우지 않기 위한 검증**: 정보스키마(`information_schema.partitions`)에서 조회한 파티션 이름이 `pYYYY_MM` 형식과 정확히 맞을 때만 삭제 후보로 봅니다(맞지 않으면 건드리지 않고 경고만). `pfuture`는 쿼리할 때부터 뺍니다. 지우기 직전에 예상 행수를 로그로 남깁니다(실행을 막지는 않음. 사람 확인 없이 도는 자동 작업임).
- **실행 주기**: 매일 1회(새벽 4시). 월 단위 정리라 `SessionTimeoutScheduler`(1분 주기)만큼 자주 돌 필요가 없고, 매번 실제 파티션 목록을 다시 조회하므로 언제 실행돼도 안전합니다.

**결론**: 보존 정책 6가지와 안전장치를 모두 정하고 구현했습니다. [`27-implementation-gaps.md`](../tasks/27-implementation-gaps.md)에도 완료로 반영했습니다.

---

## 10. 관련 문서
- [`../portfolio/db-deep-dive.md`](../portfolio/db-deep-dive.md) §B(읽기 최적화)·§2-0(raw→buffer/serving 분리)
- [`../portfolio/realmysql-experiments.md`](../portfolio/realmysql-experiments.md) §②b(projection 측정)
- [`./load-test-strategy.md`](./load-test-strategy.md) §4.6(유효한 최적화 사례)
- [`./report-aggregation.md`](./report-aggregation.md) — 리포트 집계 로직 설계
- [`./pose-ingest-downsampling.md`](./pose-ingest-downsampling.md) — 적재 다운샘플(⑥ 완화)
- 코드: `ReportService.java`(읽기 경로), `PoseDataRepository.java`, `ExerciseAnalysisService.java:217`(완료 콜백), `SessionRepository.java`(세션 쿼리), `mysql/schema.sql:55,86`(인덱스)
