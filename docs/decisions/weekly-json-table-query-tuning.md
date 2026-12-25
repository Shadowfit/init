# 주간 요약 B층 `JSON_TABLE` 쿼리: 튜닝할 것인가, 무엇으로 할 것인가

> **2026-12-26 기준 안내** (코드로 확인했고 새로 측정하지는 않았습니다. 본문은 2026-09-14~15에 쓴 기록입니다)
>
> - **채택한 쿼리가 그대로 쓰이고 있습니다**: 두 쿼리 모두 `s.member_id`와 `s.status = 'COMPLETED'`로 거릅니다(`WeeklySummaryQueryRepositoryImpl`). §1-1의 SQL은 고치기 전 모습입니다. 회차 곡선 쿼리에는 `jt.rep_number IS NOT NULL` 조건도 있습니다.
> - **MySQL 버전**: 본문은 8.0.46에서 쟀고 지금은 8.4.13을 씁니다. 8.4에서 이 쿼리를 다시 재지는 않았습니다.

작성: 2026-09-14
상태: **✅ ㄴ-3 채택 (2026-09-15 사용자 확인)** — 결정 1 «측정 먼저»(09-14) → 측정(§7) → 결정 2′ ㄴ-3 채택·코드 반영. ㄹ은 보류(3′), ㄷ·ㅁ 탈락(4′).
측정 장치: [`loadtest/measure_weekly_json_table.sh`](../../loadtest/measure_weekly_json_table.sh) · 결과 원본: [1차 `weekly-json-table-2026-09-14.txt`](../../loadtest/results/weekly-json-table-2026-09-14.txt)(현행+후보 ㄷ·ㄹ, ㄴ-3는 말미 ad-hoc) · [2차 `weekly-json-table-2026-09-15-n3.txt`](../../loadtest/results/weekly-json-table-2026-09-15-n3.txt)(ㄴ-3를 정식 쿼리로 8셀)
발단: "쿼리 튜닝 ①관측→②계획→③실측→④수정→⑤before/after 사이클을 끝까지 돌린 기록이 이 저장소에 없다" — 인덱스 구성 실측([`session-index-composition.md`](./session-index-composition.md))은 있지만 **쿼리를 고쳐 본 기록**은 없습니다. 첫 대상으로 인덱스만으로는 해결되지 않는 쿼리를 고릅니다.
대상 코드: [`WeeklySummaryQueryRepositoryImpl.java`](../../backend/src/main/java/com/shadowfit/repository/report/WeeklySummaryQueryRepositoryImpl.java) `repCurveBetween` · `worstRepDistributionBetween`
관련 문서: [`report-generation-llm.md`](./report-generation-llm.md) §13-2(쿼리 원안 — "**계획을 재보기 전에는 카드라고 부르지 않는다**") · [`db-portfolio-roadmap.md`](./db-portfolio-roadmap.md) §증거(EXPLAIN·p99 before/after) · [`admin-page-scope.md`](./admin-page-scope.md) §4-5(EXPLAIN `rows` 38배 부풀림 사례) · [`worst-section-rep-resolution.md`](./worst-section-rep-resolution.md)(precompute-on-write 결정)

---

## 0. 요약

주간 요약의 회차 곡선(Q2)·worst 회차 분포(Q3)는 `session_reports.detailed_analysis`(JSON)를 `JSON_TABLE`로 펼쳐 집계합니다. **인덱스를 추가해서 해결되는 쿼리가 아닙니다.** JSON 파싱과 집계가 비용이고, 옵티마이저가 `session_reports`와 `exercise_sessions` 중 어느 쪽을 먼저 읽느냐에 따라 읽는 행 수가 «회원의 주간 세션 수»와 «회원의 누적 리포트 수» 사이에서 달라집니다. 후보는 5개(그대로 두기 / 조인 순서·필터 컬럼 변경 / generated column / rep 단위 정규화 표 / 주간 사전집계)이고, **어느 것도 EXPLAIN 없이 고를 수 없습니다.** 이 문서는 후보와 측정 설계까지만 적습니다.

---

## 1. 대상 쿼리와 호출 경로

### 1-1. 쿼리 (코드 그대로)

```sql
-- Q2  회차 위치별 평균 싱크로율 곡선
SELECT jt.rep_number, AVG(jt.sync_rate), COUNT(*)
  FROM session_reports r
  JOIN exercise_sessions s ON s.id = r.session_id
 CROSS JOIN JSON_TABLE(r.detailed_analysis, '$.repTrend[*]'
        COLUMNS (rep_number INT PATH '$.repNumber',
                 sync_rate DOUBLE PATH '$.syncRate')) jt
 WHERE r.member_id = :memberId
   AND s.start_time >= :from AND s.start_time < :to
 GROUP BY jt.rep_number
 ORDER BY jt.rep_number
```

```sql
-- Q3  worst 회차 분포
SELECT jt.worst_rep, COUNT(*)
  FROM session_reports r
  JOIN exercise_sessions s ON s.id = r.session_id
 CROSS JOIN JSON_TABLE(r.detailed_analysis, '$'
        COLUMNS (worst_rep INT PATH '$.worstSection.repNumber')) jt
 WHERE r.member_id = :memberId
   AND s.start_time >= :from AND s.start_time < :to
   AND jt.worst_rep IS NOT NULL
 GROUP BY jt.worst_rep
 ORDER BY COUNT(*) DESC, jt.worst_rep ASC
```

### 1-2. 호출 경로

`GET /reports/weekly-summary` → `WeeklySummaryService.getWeeklySummary` → A층 `totalsBetween` ×2(이번 주·지난 주) → **A층이 비어 있지 않을 때만** Q2·Q3 각 1회. 즉 요청 1건당 Q2·Q3는 **최대 1회씩**, 범위는 **한 회원의 한 주(7일)**.

### 1-3. 스키마 사실

| 항목 | 값 | 출처 |
|---|---|---|
| `session_reports` 보조 인덱스 | `uk_report_session(session_id)` UNIQUE · FK 자동 인덱스 `(member_id)` | `V1__baseline.sql:259-265` |
| `session_reports`에 시각 컬럼 | `created_at`(DEFAULT CURRENT_TIMESTAMP) · `updated_at` — **인덱스 없음** | 같은 곳 |
| `exercise_sessions` 회원 인덱스 | `(member_id, status, start_time)` 통합 ㄴ안 + `(member_id, exercise_id, status, start_time)` | [`session-index-composition.md`](./session-index-composition.md) §8 |
| `detailed_analysis` 형태 | `{worstSection: {...}, repTrend: [{repNumber, syncRate, timeStamp}, ...]}` — repTrend 원소 수 = 세션의 측정된 rep 수 | `SessionDetailedAnalysis.java` · `RepSyncRateDto.java` |
| 리포트 생성 시점 | 세션 완료 트랜잭션(`SessionCompletionTx`)에서 1건, 세션당 1건(UNIQUE) | `V1__baseline.sql:261-265` |
| 이 쿼리의 실측 기록 | **없음.** AWS 라이드얼롱 R1은 리포트 0행 실험 환경이라 답을 얻지 못했다 | [`AWS-RIDE-ALONG.md`](../../loadtest/AWS-RIDE-ALONG.md) R1 |

### 1-4. 규모 가정: 이 문서의 전제

[[feedback_state_assumption_design_to_it]] 에 따라 가정을 분명히 적습니다.

- **DAU 1,000** (이 저장소 공통 가정). 활성 회원의 1년차 세션 팬아웃 **156~365** ([`session-index-composition.md`](./session-index-composition.md) §0). 리포트는 완료 세션당 1건이므로 회원당 리포트 수 ≤ 세션 팬아웃.
- **주간 세션 수 W**: 위 팬아웃을 52로 나누면 **3~7**. Q2·Q3가 꼭 읽어야 하는 행 수입니다.
- **세션당 rep 수 R**: 실사용 분포 **미측정**. `total_reps` 컬럼이 있으니 실사용 데이터가 생기면 `SELECT AVG(total_reps), MAX(total_reps)` 한 줄입니다. 측정 설계(§4)에서는 변수로 둡니다.

---

## 2. 왜 「인덱스 추가」로는 해결되지 않나: 접근 경로 분석 (⚠️ 전부 예상, EXPLAIN 미실행)

비용이 생길 수 있는 곳은 세 곳이고, 해결 방법이 서로 다릅니다.

### 2-1. (a) 조인 순서: 읽는 행이 W인가 팬아웃인가

WHERE의 등호 조건(`r.member_id = ?`)은 `session_reports` 쪽에, 범위 조건(`s.start_time`)은 `exercise_sessions` 쪽에 있습니다. 옵티마이저는 둘 중 하나를 먼저 읽을 표(드라이빙 표)로 고릅니다.

| 드라이빙 | 경로 | 읽는 리포트 행 | JSON 파싱 횟수 |
|---|---|---|---|
| **`r` 먼저** | FK 인덱스 `(member_id)` ref → 회원의 **전 기간** 리포트 → 각각 `s` PK eq_ref → `start_time` 필터 | **팬아웃 전체(1년차 156~365)** | 🔴 미정 — `JSON_TABLE`이 `s` 필터 **전**에 펼쳐지면 전 리포트를 파싱 |
| **`s` 먼저** | `(member_id, status, start_time)` range → 주간 세션 W 건 → 각각 `r` UNIQUE eq_ref | **W(3~7)** | W 회 |

두 경로의 차이가 **50배**(365/7)입니다. 어느 쪽을 고르는지는 통계(카디널리티)에 달려 있고, 이 측정 스크립트의 EXPLAIN `rows`는 38배 부풀려진 적이 있습니다([`admin-page-scope.md`](./admin-page-scope.md) §4-5). **그래서 EXPLAIN으로는 어느 표를 먼저 읽는지부터 확인합니다.**

`JSON_TABLE`의 조인 위치도 미검증입니다. MySQL은 `JSON_TABLE`을 lateral derived table처럼 다루는데, `s` 와의 조인 조건이 없으므로 옵티마이저가 `r → jt → s` 순으로 놓을 수 있습니다. 그러면 `start_time`으로 걸러질 행까지 파싱합니다. `EXPLAIN FORMAT=TREE`에서 `Materialize` / `Table scan on jt`의 위치로 확인합니다.

### 2-2. (b) JSON 파싱: 행당 비용이 R에 비례

`detailed_analysis`는 InnoDB JSON 바이너리 포맷으로 저장됩니다. `JSON_TABLE`은 행마다 문서 전체를 열어 경로를 따라갑니다. 비용은 **행 수 × 문서 크기**이고, 문서 크기는 R에 비례합니다(원소당 `repNumber`·`syncRate`·`timeStamp` ≈ 50~60B, 값 무관 — [`measure_json.sh`](../../loadtest/measure_json.sh)와 같은 논리로 합성 데이터의 값 균일성이 이 비용에는 영향이 없습니다).

Q3는 `$.worstSection.repNumber` **하나**만 뽑는데도 `JSON_TABLE`을 씁니다. `JSON_EXTRACT`(`->>`)와 비교하면 파싱은 같고 derived table 구성만 다릅니다. 차이가 있는지도 측정합니다.

인덱스는 여기서 **도움이 되지 않습니다.** JSON 컬럼은 보조 인덱스에 넣을 수 없고, multi-valued index(8.0.17+)는 `MEMBER OF`/`JSON_CONTAINS` 술어용이라 **집계에는 쓸 수 없습니다.**

### 2-3. (c) GROUP BY: temporary + filesort

`GROUP BY jt.rep_number`는 derived table 위의 그룹화라 인덱스 순서를 쓸 수 없습니다. 입력 행 수 = W × R (Q2) 또는 W (Q3). W×R이 수백이면 in-memory temporary로 끝나지만 `Created_tmp_tables`·`Sort_rows` 카운터로 **확인**합니다.

### 2-4. 종합

| 비용 | 해결 방법 | 인덱스로 되나 |
|---|---|:-:|
| (a) 조인 순서 | 쿼리 재작성 · 필터 컬럼 변경 · 힌트 | △ (필터 컬럼을 옮기면) |
| (b) JSON 파싱 | 스키마 변경(generated column · 정규화) 또는 사전집계 | ❌ |
| (c) GROUP BY | 입력 행 수를 줄이는 것 외엔 없음 | ❌ |

---

## 3. 후보안

### ㄱ. 그대로 두고 근거를 남긴다

측정해 보니 W=7·R=30에서 Q2가 수 ms이고 스케일 곡선(§4)의 기울기가 완만하면, **"튜닝하지 않는다"가 결론이고 그 근거를 남깁니다.**

- 읽기 비용: 현행. 쓰기 비용: 0. 스키마 변경: 없습니다.
- 단 (a)에서 `r` 드라이빙으로 판명되면 이 안은 **탈락** — 팬아웃에 비례하는 읽기를 «괜찮다»고 정리하면 [[feedback_tps_over_dau_justification]]에 어긋납니다(원인이 있는데 규모가 작다고 넘어가는 것).

### ㄴ. 조인 순서를 고정한다: 필터를 `s` 쪽에 두거나 `session_reports`에 시각 인덱스

두 가지 방법이 있습니다.

**ㄴ-1** `JOIN_ORDER` / `STRAIGHT_JOIN` 힌트로 `s` 드라이빙 강제. 스키마 무변경. 단 힌트는 옵티마이저 버전·통계 변화에 취약해 현업에서도 최후 수단이고, **옵티마이저가 왜 다르게 골랐는지 모르고 힌트를 쓰면 원인은 그대로 남습니다.**

**ㄴ-2** `session_reports(member_id, created_at)` 인덱스를 추가하고 WHERE를 `r.created_at` 범위로 바꿔 **`exercise_sessions` 조인을 제거**. 읽는 행이 항상 W입니다.
- 🔴 **의미가 바뀝니다.** `created_at`은 완료 시각, `start_time`은 시작 시각. 일요일 23:50에 시작해 월요일 00:05에 끝난 세션은 A층(`start_time` 기준)에서는 지난 주, B층에서는 이번 주가 됩니다. **A층과 B층의 주 경계가 어긋납니다.** 세션 길이 분포(수 분)를 생각하면 경계에 걸리는 세션은 드물지만 없지는 않으므로, 어긋남을 허용할지는 사용자가 결정합니다.
- 대안: `session_reports`에 `start_time`을 **복제 저장**(비정규화)하고 `(member_id, start_time)` 인덱스. 의미는 그대로이지만 리포트 생성 시 컬럼 하나 더 쓰고, 세션 `start_time`은 완료 후 불변이라 정합성 위험은 낮습니다.

### ㄷ. generated column: Q3만 해결

```sql
ALTER TABLE session_reports
  ADD COLUMN worst_rep INT GENERATED ALWAYS AS
    (detailed_analysis->>'$.worstSection.repNumber') STORED;
```

Q3가 `GROUP BY r.worst_rep`로 바뀌고 JSON 파싱이 사라집니다. `(member_id, worst_rep)` 인덱스까지 추가하면 커버링.
- **Q2에는 쓸 수 없습니다.** `repTrend`는 배열이라 스칼라 generated column으로 펼칠 수 없습니다. 더 무거운 쿼리는 Q2(W×R 행)라 **절반만 해결됩니다**.
- STORED는 리포트 행 크기 +4B, VIRTUAL은 읽을 때마다 파싱이라 여기선 STORED. STORED 추가는 테이블 재빌드입니다. 무중단 DDL([[user_career_target]]에서 부족한 항목)도 함께 잴 수 있습니다.
- 합성 데이터 한계: `worst_rep`의 **선택도**는 값 분포에 달려 있는데 측정 스크립트는 값이 균일합니다([[project_synthetic_data_distribution_limit]]). 인덱스 효과는 «미측정»으로 둬야 합니다. 파싱 제거 효과만 잴 수 있습니다.

### ㄹ. rep 단위 정규화 표: `session_rep_results(session_id, rep_number, sync_rate)`

세션 완료 트랜잭션에서 `detailed_analysis`를 쓸 때 rep 행 R개를 함께 INSERT. Q2는 일반 조인+집계가 되고 `(session_id, rep_number)` PK로 정렬까지 인덱스 순.
- 쓰기 증폭 **+R 행/세션**. DAU 1,000 × 일 1세션 × R=30이면 일 3만 행 — `pose_data`(프레임 단위, 세션당 수백~수천 행) 옆에서는 작습니다. 그래도 세션 완료 트랜잭션의 **커밋 지연 차이**는 재서 적어야 합니다.
- 🔴 **`pose_data`와 겹칩니다.** `pose_data`를 `GROUP BY rep_number` 하면 같은 값이 나옵니다(`PoseDataRepository.java:111`이 이미 그렇게 합니다). precompute-on-write를 택한 이유가 «조회 때 `pose_data`를 안 읽으려고»([`SessionDetailedAnalysis.java`](../../backend/src/main/java/com/shadowfit/dto/report/detailreport/SessionDetailedAnalysis.java) javadoc)였는데, ㄹ은 그 precompute를 JSON이 아니라 표로 하자는 것. 그러면 **JSON의 `repTrend`는 중복**이 됩니다. JSON을 남길지(세션 상세 응답이 전체를 쓰므로 남길 이유는 있다) 결정해야 합니다.
- 이 안을 채택하면 «JSON 컬럼을 언제 정규화하나»를 실측으로 확인한 기록이 됩니다. 대신 스키마 변경이 가장 큽니다.

### ㅁ. 주간 사전집계 표: `weekly_rep_curves(member_id, week_start, rep_number, sum_sync, cnt)`

세션 완료 아웃박스 이벤트(`SESSION_COMPLETED`, 이미 있음)를 구독해 증분 갱신(`sum += syncRate, cnt += 1`). 읽기는 PK 조회 R 행.
- 🔴 [`WeeklySummaryService`](../../backend/src/main/java/com/shadowfit/service/report/WeeklySummaryService.java) javadoc이 **「저장하지 않습니다. 비싸지도 비결정적이지도 않다」를** 결정으로 적어 뒀습니다. ㅁ은 그 결정을 바꾸는 것이라 **측정으로 «비싸다»가 나왔을 때**만 고를 수 있습니다.
- 주 경계·시간대·재계산(리포트 정정 시) 문제가 따라옵니다. 읽기는 가장 빠르지만 운영은 가장 복잡합니다.

### 3-1. 비교표

| | ㄱ 그대로 | ㄴ-2 시각 인덱스 | ㄷ generated | ㄹ 정규화 표 | ㅁ 사전집계 |
|---|:-:|:-:|:-:|:-:|:-:|
| (a) 조인 순서 해결 | ❌ | ✅ | ❌ | ✅ | ✅ |
| (b) JSON 파싱 제거 | ❌ | ❌ | Q3만 | ✅ | ✅ |
| (c) GROUP BY 입력 감소 | ❌ | ❌ | ❌ | ❌(인덱스 순 정렬은 됨) | ✅ |
| 쓰기 비용 | 0 | +컬럼 1 | +4B/행 | +R 행/세션 | +R 행/세션 + 아웃박스 소비 |
| 스키마 변경 | 없음 | 인덱스(+컬럼) | 컬럼+인덱스 | 표 추가 | 표 추가 |
| 의미 보존 | ✅ | `created_at`이면 ❌ / 복제면 ✅ | ✅ | ✅ | 재계산 경로 필요 |
| 기존 결정과 충돌 | — | — | — | precompute 형식 | «저장 안 함» 결정 |
| 합성 데이터로 잴 수 있나 | ✅ | ✅ | 파싱 제거만 | ✅ | ✅ |
| 포트폴리오에 쓸 내용 | «관측 후 안 고쳤다» | «필터 위치가 조인 순서를 정한다» | 절반 | «JSON을 언제 정규화하나» | 과한 설계 위험 |

**추천(결정 아님)**: **측정을 먼저** 하고, (a)가 `r` 드라이빙이면 ㄴ-2(복제 컬럼), (b)가 지배적이면 ㄹ, 둘 다 미미하면 ㄱ. ㄷ은 단독으로는 절반만 해결돼 ㄴ의 보조로만, ㅁ은 측정으로 «비싸다»가 나오기 전엔 후보에서 뺍니다.

---

## 4. 측정 설계: 무엇을 어떤 순서로 재나

### 4-1. ① 관측: 이 쿼리가 문제인지부터

현업 순서는 slow log / `performance_schema.events_statements_summary_by_digest`로 **총 소요 = 평균 × 호출 수** 순위를 매기는 것입니다. 이 저장소는 실사용 트래픽이 없어 **이 단계는 건너뜁니다.** 대신 `db-portfolio-roadmap.md`의 합성볼륨 전제로 «규모 가정(§1-4)에서 얼마나 되는가»를 대신 봅니다. AWS 라이드얼롱 R2(`R2_top_digest.txt`)가 digest 순위를 뽑는 장치이니, 앱 트래픽이 도는 실험 환경이 생기면 그때 ①을 합니다.

### 4-2. 데이터: 변수 3개, 나머지 고정

| 변수 | 값 | 이유 |
|---|---|---|
| 팬아웃 F(회원당 리포트) | {7, 50, 365} | (a)의 두 경로 차이가 F/W 배. 7이면 두 경로가 같아 차이가 안 보이고 365가 1년차 상한 |
| 세션당 rep R | {10, 30, 100} | (b)의 선형 계수. 실사용 분포 미측정이라 크기를 크게 바꿔 본다 |
| 주간 세션 W | {3, 7} | §1-4 가정 범위. 주 안의 행 수 |

총 행수는 F에 따라 회원 수를 줄여 고정합니다([`session-index-composition.md`](./session-index-composition.md) §2와 같은 방법 — 표 크기의 영향을 뺍니다). `detailed_analysis`는 R 원소짜리 템플릿을 복제 — 값 균일이 (b) 비용에 무관한 이유는 §2-2.

### 4-3. 지표: 예상과 실제를 분리

| 층 | 지표 | 답하는 질문 |
|---|---|---|
| 계획 | `EXPLAIN FORMAT=TREE` · `FORMAT=JSON`의 조인 순서·`Materialize` 위치 | (a) 어느 표를 먼저 읽나, `JSON_TABLE`이 필터 전인가 후인가 |
| 사실 | `EXPLAIN ANALYZE`의 actual rows / actual time per node | 예상과 실제의 차이(38배였던 적이 있음) |
| 사실 | `Handler_read_key/next/rnd_next` 델타 · `Created_tmp_tables` · `Sort_rows` | (a)·(c)를 카운터로 |
| 시간 | 쿼리 실행시간, F·R·W 격자 각 셀 **N회**(버리는 회차 1 + 라틴 방격 순서) | 기울기 — 어느 변수에 비례하나 |

절대 시간에는 [[project_nonrepro_axis_b_closed]] 규칙대로 calib cpu를 병기합니다. 이 서버의 절대값은 믿을 수 없어 **셀 간 차이와 기울기**만 봅니다([[project_loadtest_env_constraint]]).

### 4-4. 판정: 임계값 없이

「몇 ms 넘으면 튜닝」 같은 기준은 없습니다([[feedback_no_arbitrary_threshold_values]]). 판정은 다음 **사실 질문**의 답으로 합니다.

1. (a) `r`과 `s` 중 무엇을 먼저 읽는가. `r`이면 F에 따라 시간이 늘어날 것이고, 그것이 결함입니다(주간 조회가 누적에 비례).
2. (b) R에 따른 기울기 — Q2 시간이 R에 비례하면 파싱이 주된 비용. W×R이 같은 셀끼리 비교해 «행 수»와 «문서 크기»를 분리.
3. 후보 적용 후 같은 격자에서 **before/after 델타**. 어느 후보가 어느 기울기를 없애는지.

### 4-5. 후보 적용 순서

ㄱ(현행 측정) → ㄴ-1(힌트로 `s` 드라이빙 강제 — 스키마 무변경이라 (a)를 없앴을 때의 **최대 효과**를 빨리 본다) → ㄷ(Q3 파싱 제거 델타) → ㄹ(Q2 파싱 제거 델타 + 세션 완료 커밋 지연 델타). ㅁ은 ㄹ 결과를 본 뒤.

측정 스크립트는 [`loadtest/measure_weekly_json_table.sh`](../../loadtest/measure_weekly_json_table.sh) — `measure_index_overlap.sh`의 구조(스크래치 DB·자기검증·EXPLAIN ANALYZE 최소값·Handler 델타)을 재사용합니다. 측정 방법에서 정한 것:

| 항목 | 값 | 이유 |
|---|---|---|
| 격자 | 축 A = F×W(R=30 고정) 6셀 + 축 B = R(F=50·W=7 고정) 3셀, 겹침 제외 8셀 | 3변수 풀격자 18셀은 JSON 표 용량(R=100이면 셀당 ~550MB)이 감당 안 됨. (a)·(b)는 축이 달라 따로 잴 수 있음 |
| 셀당 행수 | 10만(env `ROWS`) | 쿼리가 읽는 행은 F 또는 W뿐이라 총 행수는 인덱스 깊이·버퍼풀 점유만 바꾼다 |
| 주간 배치 | 대상 주(2025-10-01~08)에 W 건 등분, 나머지 F−W 건은 그 주 **이전** 52주에 해시로 분산 | W를 F와 독립으로 통제하려면 «주 안»과 «주 밖»을 명시적으로 나눠야 한다 |
| 인덱스 | `exercise_sessions` 4종 그대로, `session_reports` PK+uk+(member_id) | 현행을 재는 것이므로 |
| 반복 | 버리는 회차 1 + 7회, 최소값으로 판정, 셀마다 쿼리 순서 1칸씩 회전(라틴 방격) | [[feedback_measure_design_needs_repeats]] |
| 후보 측정 | 축 B 3셀에서만 ㄷ(STORED generated + 인덱스, ALTER 시간 기록)·ㄹ(정규화 표, 적재 시간·크기 기록) before/after. ㄴ-1은 STRAIGHT_JOIN 변형으로 전 셀 | ㄹ은 행수 = ROWS×R이라 전 셀에 만들면 용량 초과 |

---

## 5. 사용자가 결정할 것

| # | 질문 | 추천 | 비고 |
|---|---|---|---|
| 1 | 측정을 먼저 하나, 후보를 먼저 고르나 | **측정 먼저** | §13-2 원문 「EXPLAIN 선행」과 일치. ㄱ이 결론일 수 있다 |
| 2 | ㄴ을 갈 때 `created_at`(의미 어긋남 허용) vs `start_time` 복제 | 복제 | A층·B층 주 경계가 다르면 리포트 안에서 값이 어긋남 |
| 3 | ㄹ을 갈 때 JSON `repTrend`를 남기나 지우나 | 남긴다(세션 상세 응답이 전체를 씀) | 지우면 세션 상세 읽기 경로도 바뀐다 — 범위 확장 |
| 4 | 이걸 포트폴리오 카드로 올리나 | 측정 결과 본 뒤 | §13-2: 「계획을 재보기 전에는 카드라고 부르지 않는다」 |

결정 1은 확정됐습니다(2026-09-14). 앱 코드는 결정 2~4 전까지 바꾸지 않습니다.

---

## 6. 사실 / 미검증 목록

**사실**
- Q2·Q3는 `GET /reports/weekly-summary` 요청당 최대 1회씩, A층이 비어 있으면 호출 안 됨 (`WeeklySummaryService.java`)
- `session_reports`에 `(member_id)` FK 인덱스와 `session_id` UNIQUE만 있습니다. `created_at` 인덱스 없음 (`V1__baseline.sql`)
- `detailed_analysis`의 `repTrend` 원소 수 = 측정된 rep 수, 원소당 3필드 (`RepSyncRateDto.java`)
- 이 쿼리에 대한 EXPLAIN·시간 실측 기록 없습니다 (AWS R1은 0행 실험 환경)
- `WeeklySummaryService`가 「저장하지 않는다」를 명시적 결정으로 적어 둡니다

**미검증**
- 옵티마이저의 드라이빙 표 선택 (§2-1)
- `JSON_TABLE`이 `s` 필터 전에 펼쳐지는지 (§2-1)
- Q3의 `JSON_TABLE` vs `->>` 비용 차이 (§2-2)
- 세션당 rep 수 R의 실사용 분포 (§1-4)
- 주 경계에 걸치는 세션의 실제 빈도 (ㄴ-2)
- ㄹ의 세션 완료 커밋 지연 델타 (§3 ㄹ)

---

## 7. 측정 결과 (2026-09-14 ~ 15, 로컬 측정 스크립트)

### 7-0. 요약

**비용은 (b) JSON 파싱이 아니라 (a) 조인 순서였습니다.** 옵티마이저는 8셀 전부 `session_reports`를 먼저 읽어 회원의 **전 기간** 리포트 F 행을 가져왔고(주간 조회가 누적 이력에 비례), Q3처럼 스칼라 하나만 뽑는 쿼리도 Q2와 같은 비용이 들었습니다(파싱이 아니라 행을 가져오는 데 비용이 든다는 뜻). `s.status = 'COMPLETED'` 조건 하나를 더하면(ㄴ-3, 스키마·힌트 없음) 옵티마이저가 스스로 `(member_id, status, start_time)`을 **범위 전체**에 써서 W 행만 읽고, 읽는 양이 F와 무관해집니다. F=365에서 시간이 **12분의 1**,  Handler 945→221. 파싱(b)은 R=100에서만 보이고, GROUP BY(c)는 무시할 수준.

### 7-1. 환경과 결과를 볼 때 주의할 점

- MySQL 8.0.46(docker `shadowfit-mysql`), 버퍼풀 2GB. i3-6100 2코어 서버에 backend·ai·nginx·dockin·postgres 컨테이너가 **같이 떠 있는 채로** 쟀습니다. 중앙값이 최소값의 2~4배인 셀이 있습니다(F=365/W=3 Q3 cur: min 2.9 / med 13.3). **최소값으로만 판정**하고 비율만 봅니다. calib cpu는 이 라운드에서 재지 않았으므로 [[project_nonrepro_axis_b_closed]] 규칙상 **절대 ms는 인용 불가**.
- 셀당 10만 행, 회원 수 = 10만/F. 시딩 자기검증 8셀 전부 통과(F·W·R·JSON 크기 721/1902/6033B). 「주간전체행」(전 회원의 그 주 세션) = 819~99,995.
- 스모크(5천 행)에서 F=365 셀이 s를 먼저 읽은 것은 **회원이 13명뿐이었기 때문**입니다(주간전체행 39~91 < F). 본 측정(회원 273명, 주간전체행 819~1,911)에서는 r을 먼저 읽었습니다. 옵티마이저 선택은 F뿐 아니라 «전 회원 주간 행수»에도 달려 있고, 실서비스(DAU×W ≫ F)에서는 r을 먼저 읽습니다.

### 7-2. (a) 조인 순서: 축 A (R=30)

Q2 현행 vs `STRAIGHT_JOIN`으로 s를 먼저 읽게 한 것(ㄴ-1). min(ms) / Handler_read 합.

| F | W | Q2 cur (r 먼저) | Q2 s-first (ㄴ-1) | Handler 차 | = F−W |
|--:|--:|--:|--:|--:|--:|
| 7 | 3 | 0.334 / 229 | 0.267 / 225 | 4 | 4 ✅ |
| 7 | 7 | 0.397 / 473 | 0.487 / 473 | 0 | 0 ✅ |
| 50 | 3 | 0.704 / 315 | 0.187 / 268 | 47 | 47 ✅ |
| 50 | 7 | 1.09 / 559 | 0.462 / 516 | 43 | 43 ✅ |
| 365 | 3 | **3.06** / 945 | 0.482 / 583 | 362 | 362 ✅ |
| 365 | 7 | **2.53** / 1189 | 0.802 / 831 | 358 | 358 ✅ |

- 8셀 전부 EXPLAIN 첫 표가 `r(member_id)`, TREE는 `Index lookup on r using member_id → PK lookup on s → Filter(start_time)`. **Handler 차이가 정확히 F−W** — r을 먼저 읽으면 F 행을 가져온 뒤 F번 s를 찾고, 그중 F−W를 버립니다.
- F에 따른 기울기(W=3): r 먼저 ≈ **7.6µs/행**(1.9KB JSON 행 페치 + PK 조회), s 먼저 ≈ 0.6µs/행(커버링 인덱스 엔트리). **둘 다 F에 비례**합니다. ㄴ-1도 W만 읽는 것이 아니라 F 엔트리를 모두 읽고 있었습니다. 이유는 §7-5 ㄴ-3.
- `JSON_TABLE`은 8셀 모두 `s.start_time` 필터 **바깥** 루프에 `Materialize table function`으로 붙었습니다 → 파싱 횟수는 W. §2-1에서 걱정한 «필터 전 파싱»은 **일어나지 않았습니다**.

### 7-3. (b) JSON 파싱: 축 B (F=50, W=7)

| R | JSON(B) | Q2 cur min(ms) [3/5] · [4/5] | Q2 s-first | Handler(cur) |
|--:|--:|--|--:|--:|
| 10 | 721 | 0.574 · 0.643 | 0.276 | 259 |
| 30 | 1902 | 1.09 · 0.583 | 0.462 | 559 |
| 100 | 6033 | 1.77 · 1.13 | 1.16 | 1609 |

- 같은 셀을 두 구간에서 잰 값이 0.58~1.09로 다릅니다. 함께 떠 있던 컨테이너의 영향입니다. 두 값의 최소로 보면 R=10→30은 차이가 없고 R=30→100에서 +0.5ms입니다. **R=100은 돼야 파싱이 보입니다.** 이 크기에서 원소당 ≈ 0.9µs.
- Handler는 R에 비례(W×R의 약 2배 — 물질화 표 스캔 + 임시 표). GROUP BY는 Sort_rows = R, tmp 2 — 전 셀에서 같고 시간에는 영향이 보이지 않습니다. **(c)는 비용이 아닙니다.**

### 7-4. Q3: `JSON_TABLE` vs `->>`

| 셀 | Q3 JSON_TABLE | Q3 `->>` |
|---|--:|--:|
| F=7/W=3 | 0.228 | 0.123 |
| F=50/W=7 | 0.586 | 0.984 |
| F=365/W=3 | 2.90 | 3.21 |
| F=50/W=7/R=100 | 0.701 | 0.749 |

방향이 셀마다 다릅니다. **차이 없습니다**(tmp 2→1만 일관). 그리고 **Q3가 F=365에서 2.9ms로 Q2(3.06)와 같습니다.** Q3는 스칼라 하나만 뽑는데도 Q2만큼 듭니다 → 비용은 파싱이 아니라 F 행을 가져오는 데 있습니다. (a)를 따로 확인한 근거입니다.

### 7-5. 후보안 before/after

**ㄷ generated column** (F=50/W=7, `worst_rep` STORED + `(member_id, worst_rep)`)

| R | Q3 before | Q3 after | Handler | tmp | ALTER 시간 (표 크기) |
|--:|--:|--:|--|--|--|
| 10 | 0.448 | 0.412 | 127→101 | 2→0 | 43.8s (103MB) |
| 30 | 0.485 | 0.477 | 130→101 | 2→0 | 118s (271MB) |
| 100 | 0.491 | 0.452 | 130→101 | 2→0 | 353s (793MB) |

- 시간 차이 ≤8% — 오차 범위 안. 파싱은 없앴지만 여전히 `r(idx_member_worst)`로 **F 엔트리를 읽고 F 번 s를 조회**합니다. (a)가 남아 있어 (b)를 없애도 효과가 보이지 않습니다. **탈락.**
- 함께 알게 된 것: STORED 컬럼 추가 = 전체 재빌드, **≈0.44 s/MB**로 표 크기에 비례. 무중단 DDL 관련 첫 실측 수치(절대값은 이 서버의 것). VIRTUAL로 하면 INPLACE가 되는지는 미측정.

**ㄹ rep 단위 정규화 표** (F=50/W=7, `(session_id, rep_number)` PK)

| R | Q2 before | Q2 after | 델타 | Handler | 정규화 표 / JSON 표 크기 | 백필 적재 |
|--:|--:|--:|--:|--|--|--|
| 10 | 0.643 | 0.258 | −60% | 259→209 | 34.6 / 103MB | 1M 행 58s |
| 30 | 0.583 | 0.222 | −62% | 559→509 | 104 / 271MB | 3M 행 134s |
| 100 | 1.13 | 0.626 | −45% | 1609→1559 | 345 / 794MB | 10M 행 424s |

- 효과는 있지만 **Handler는 정확히 F(=50)만큼만 줄었습니다.** 없어진 것은 r의 F 행을 가져오는 일이고, after는 `s(idx_session_member_status_start)` 프리픽스로 F 엔트리를 읽은 뒤 PK로 W×R 행을 읽습니다. 즉 ㄹ의 이득 대부분도 **(a)가 사라져서** 생긴 것입니다. R=100에서만 (b)의 효과(파싱 vs 정규 행 읽기)이 더해집니다.
- 정규화 표가 JSON의 **1/3 크기** — JSON은 원소마다 키 이름과 `timeStamp` 문자열을 반복 저장합니다.

**ㄴ-3 조건 추가** (힌트·스키마 변경 없음) — `WHERE s.member_id = ? AND s.status = 'COMPLETED' AND s.start_time …`

1차 말미에 3셀 ad-hoc으로 본 뒤, 스크립트 정식 쿼리 목록에 넣고 **새 스크래치 DB에서 8셀 재실행**(2차, 2026-09-15). min(ms) / Handler.

| 셀 | Q2 cur | **Q2 +status** | 배 | Q3 cur | **Q3 +status** | 배 |
|---|--:|--:|--:|--:|--:|--:|
| F=7/W=3 | 0.193 / 229 | 0.149 / **221** | 1.3 | 0.116 / 28 | 0.083 / **20** | 1.4 |
| F=7/W=7 | 0.258 / 473 | 0.423 / **473** | 0.6 | 0.133 / 43 | 0.130 / **43** | 1.0 |
| F=50/W=3 | 0.406 / 315 | 0.177 / **221** | 2.3 | 0.399 / 114 | 0.088 / **20** | 4.5 |
| F=50/W=7 | 0.501 / 559 | 0.270 / **473** | 1.9 | 0.391 / 130 | 0.134 / **44** | 2.9 |
| F=365/W=3 | 1.55 / 945 | 0.137 / **221** | **11.3** | 1.39 / 744 | 0.082 / **20** | **17** |
| F=365/W=7 | 2.11 / 1189 | 0.249 / **473** | **8.5** | 1.39 / 760 | 0.135 / **44** | **10** |
| F=50/W=7/R=10 | 0.514 / 259 | 0.156 / **173** | 3.3 | 0.293 / 127 | 0.114 / **41** | 2.6 |
| F=50/W=7/R=100 | 1.03 / 1609 | 0.557 / **1523** | 1.8 | 0.494 / 130 | 0.143 / **44** | 3.5 |

- **Handler가 F와 무관해졌습니다.** W=3이면 221/20, W=7이면 473/44로 F=7·50·365에서 **같은 값**. TREE(F=365/W=3): `Covering index range scan on s using idx_session_member_status_start over (member_id = 1 AND status = 'COMPLETED' AND start_time 범위) rows=3` → `uk_report_session` 단건 조회 W 번 → 물질화.
- Q2 +status는 R 축에서 s-first와 같습니다(R=100에서 0.557 vs 0.586) — (a)를 없애고 남은 것이 (b)이고, R=100에서만 보입니다(§7-3).
- F=7/W=7 셀은 옵티마이저가 `idx_session_member_exercise_status_start` 프리픽스를 골랐습니다(두 인덱스의 예상 행 수가 7로 같아 임의 선택). F=W라 읽는 양은 같고 결과에 영향은 없지만, **통계에 따라 선택이 달라질 수 있습니다**.
- 이유: 현행 인덱스 `(member_id, status, start_time)`은 [`session-index-composition.md`](./session-index-composition.md) ㄴ안으로 `(member_id, start_time)`을 **합친** 것입니다. status 등호 조건이 없으면 `start_time` 범위를 쓰지 못하고 member_id 프리픽스만 써서 F 엔트리를 모두 읽습니다. ㄴ-1이 F에 비례한 이유입니다. status를 넣으면 세 컬럼을 모두 써서 W 엔트리만 읽습니다.
- 결과는 그대로: 리포트는 완료 세션에만 생기므로(`SessionCompletionTx`) `status='COMPLETED'`는 결과를 바꾸지 않는 **중복 조건**입니다. 코드 주석에 "세션 상태를 따로 거르지 않는다"고 적어 뺐던 이 조건이 있어야 인덱스를 제대로 쓸 수 있었습니다. A층 `totalsBetween`도 같은 조건을 쓰므로 두 층이 보는 행도 같아집니다. `WeeklySummaryBLayerRaceTest.미완료_세션은_리포트가_있어도_제외`가 이를 값으로 확인합니다.
- 1차와 2차의 절대값이 2배쯤 다릅니다(F=365/W=3 Q2 cur 3.06 → 1.55) — 1차 때는 Gradle·다른 컨테이너가 함께 떠 있었습니다. 그래서 **같은 실행 안의 비율만 봅니다**.

### 7-6. §4-4 세 질문의 답

| # | 질문 | 답 |
|---|---|---|
| 1 | r과 s 중 무엇을 먼저 읽나 | **r**, 8셀 전부. F에 따라 늘어난다(7.6µs/행). 주간 조회가 누적 이력에 비례 — §3 ㄱ «그대로 두기»는 **탈락** |
| 2 | R에 따른 기울기 | R=100에서만 +0.5ms. R=10~30 구간은 오차 범위 안. 실사용 R 분포 미측정이라 (b)가 실제로 문제인지는 아직 모름 |
| 3 | 후보별 델타 | ㄷ ≈0(탈락) · ㄹ −45~62%(대부분 (a)의 효과) · **ㄴ-3 8.5~11×(F=365), Handler F 무관** |

### 7-7. 판정과 결정 (2026-09-15 사용자 확인)

| # | 질문 | 추천 | 근거 |
|---|---|---|---|
| 2′ | ㄴ-3(`s.status='COMPLETED'` + `s.member_id`)를 채택하나 | **✅ 채택** | 코드 두 줄, 스키마·힌트 없음, 의미 보존, F 무관. ㄴ-2(created_at·복제 컬럼)는 필요 없어짐 |
| 3′ | ㄹ 정규화 표는 | **보류**(확정) — 실사용 R 분포를 본 뒤 | ㄹ의 이득 대부분이 (a)의 효과라 ㄴ-3 뒤에는 R=100 정도에서만 남는다. `total_reps` 실측을 먼저 해야 한다 |
| 4′ | ㄷ·ㅁ은 | **탈락**(확정) | ㄷ은 (a)가 남아 효과 없음, ㅁ은 «비싸다»는 결과가 나오지 않았다 |
| 5′ | 포트폴리오 카드로 올리나 | 미결 — 사용자 판단 | «JSON_TABLE이 느린 줄 알았는데 조인 순서였고, 중복 조건 하나로 인덱스를 제대로 쓰게 됐다» — EXPLAIN 선행 조건(§13-2) 충족 |

반영: `WeeklySummaryQueryRepositoryImpl.repCurveBetween` · `worstRepDistributionBetween`의 WHERE를 `s.member_id = :memberId AND s.status = 'COMPLETED' AND s.start_time …`로 바꿨습니다(javadoc에 이유 명기). `WeeklySummaryBLayerRaceTest`에 미완료 세션 제외 케이스 추가, race(실 MySQL)·H2 테스트 전부 통과. 실행 계획의 근거는 테스트가 아니라 이 스크립트입니다.

### 7-8. 이 라운드로 알 수 없는 것

- calib cpu 미측정 → 절대 ms 인용 불가. 인용하려면 §8 규칙대로 calib 병기해 재측정(AWS 실험 환경).
- 실사용 R 분포(`SELECT AVG(total_reps), MAX(total_reps)`) — 결정 3′보다 먼저 필요.
- VIRTUAL generated column + 보조 인덱스가 INPLACE로 되는지(무중단 DDL) — ㄷ 탈락으로 이 쿼리엔 불필요하지만 DDL은 따로 확인할 일로 남음.
- ① 관측(digest 순위) — 실트래픽 실험 환경 필요, 변함없습니다.
