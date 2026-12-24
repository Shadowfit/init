# 해상도별 다단계 롤업 설계 (continuous aggregate 직접 구현)

상태: **설계만 함. 만들지와 세부 내용은 사용자가 확인한 뒤 정합니다**
작성: 2026-06-14
대상: 백엔드(Spring) 포트폴리오. pose_data 시계열을 **여러 단위(grain)로 롤업**하는 계층을 설계했습니다. 시계열에서 흔히 쓰는 다운샘플과 continuous aggregate를 MySQL로 직접 구현합니다. 데이터 확장 방법 4가지 중 1순위인 **C(해상도 티어)를** 구체화한 문서입니다.
관련 문서: [`./report-read-path.md`](./report-read-path.md) §6(precompute), [`./portfolio-benchmark.md`](./portfolio-benchmark.md) §2.2(시계열 정정), [`../portfolio/portfolio-narrative.md`](../portfolio/portfolio-narrative.md) §2, [`./pose-ingest-downsampling.md`](./pose-ingest-downsampling.md), [`../portfolio/db-deep-dive.md`](../portfolio/db-deep-dive.md)

> ✅=있음, ★=새로 추가할 것, 🔶=설계됨, ⬜=계획. **무엇을 만들지는 사용자가 확인한 뒤에만 표시합니다.**

---

## 0. 한 줄 요약

pose_data(프레임/세션 ~750행)를 **프레임 → 렙 → 세션 → 일 → 주/월** 5단계로 롤업합니다. **렙·세션은 세션이 끝날 때 바로 계산하고(on-write), 일·주/월은 스케줄 배치로** 계산합니다. 롤업 테이블만 만드는 것은 흔하므로 **raw와 값이 달라지는 문제·백필·멱등**까지 다뤄야 차별점이 됩니다. 더 자세히 나누는 방법은 **(가) 더 짧은 시간 단위**와 **(나) 시간 외 차원(관절·피드백·운동별) 큐브** 두 가지입니다. 다만 지금 규모에서는 나눌수록 **얻는 것이 줄어듭니다.** 단계 수를 늘리는 것이 아니라 롤업 방식을 보여 주는 것이 목적입니다.

---

## 1. 목표 계층 (grain · 행 수 · 소스 · 계산 시점)

| 티어 | grain | 세션당 행수 | 소스 | 계산 시점 | 상태 |
|---|---|---|---|---|---|
| **pose_data** | 프레임 | ~750 | (적재) | 실시간 적재 | ✅ 있음 |
| **session_reps** | 렙 | ~10~30 | pose_data 롤업 | 세션 종료 on-write | ★ 없음 |
| **reports** | 세션 | 1 | reps/frames 롤업 | 세션 종료(precompute) | 🔶 행 미생성(③) |
| **daily_logs** | 일 | 1/일 | sessions 롤업 | 스케줄 배치 | ✅ 테이블만 있음(집계 컬럼은 비어 있음) |
| **reports** `WEEKLY/MONTHLY` | 주/월 | 1/주·월 | daily 롤업 | 스케줄 배치 | ⬜ enum만 준비 |

**렙·세션은 on-write, 일·주/월은 배치**로 계산합니다. 이 설계에서 가장 중요한 구분입니다.

---

## 2. 새로 추가할 `session_reps` (렙 티어)

지금은 프레임(750)과 세션(1) 사이의 단계가 없습니다. 렙 단위를 넣으면 첫 번째 다운샘플 단계가 생기고, **사용자에게 보여 줄 단위**(렙별 피드백)와도 맞습니다.

**테이블(안)**:
```sql
CREATE TABLE session_reps (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT NOT NULL,
  rep_number INT NOT NULL,            -- 1,2,3...
  start_sec DECIMAL(10,3), end_sec DECIMAL(10,3),
  tempo_sec DECIMAL(6,3),             -- end-start (템포)
  min_sync_rate DECIMAL(5,2),         -- 렙 내 최저 (worst 지점)
  avg_sync_rate DECIMAL(5,2),
  is_correct BOOLEAN,
  dominant_feedback VARCHAR(500),
  FOREIGN KEY (session_id) REFERENCES exercise_sessions(id) ON DELETE CASCADE,
  INDEX idx_session_rep (session_id, rep_number)
);
```

**계산 방법**: pose_data 프레임을 **렙 경계로 묶어** 렙마다 min/avg/tempo를 집계합니다. 렙 개수는 `exercise_sessions.total_reps`에 이미 있습니다. 경계를 정하는 방법은 두 가지입니다(§6에서 결정).
- **(a) AI가 렙 마커 제공**: 정확하지만 ai-server 계약을 바꿔야 합니다(메모리: Python은 최소한만, 확인 후 변경)
- **(b) Spring에서 sync_rate/depth 패턴으로 렙 경계 검출**: ai-server는 바꾸지 않지만 검출 로직을 만들어야 합니다

---

## 3. 계산 시점 (설계에서 가장 중요한 부분)

| 묶음 | 시점 | 이유 | 기술 |
|---|---|---|---|
| rep + session | 세션 종료 **on-write** | 세션당 1회. raw가 메모리에 있을 때 한 번에 계산 | precompute([`./report-read-path.md`](./report-read-path.md) §6) 확장. `completeAnalysis`에서 reps+report 동시 생성 |
| daily + weekly/monthly | **스케줄 배치** | 여러 세션을 합쳐 자정/주말에 집계 | **Spring Batch**(또는 `@Scheduled`) |

→ continuous aggregate를 직접 구현하는 셈입니다. **Spring Batch는 채용 공고에 자주 나오는 키워드**([`./portfolio-benchmark.md`](./portfolio-benchmark.md))라 서류에서도 도움이 됩니다.

---

## 4. 어려운 부분 (포트폴리오에서 차별점이 되는 곳)

테이블을 추가하는 데 그치지 않고 **롤업에서 실제로 생기는 문제**까지 다뤄야 합니다(포트폴리오 비교 결과, 대부분 동작 원리까지만 다룹니다).

| 문제 | 설계 포인트 |
|---|---|
| **raw와 값이 달라짐** | 다시 집계하는 조건과 검증(체크섬/카운트 비교) |
| **백필(backfill)** | 집계 로직 바뀌면 과거 daily/weekly 다시 계산. Spring Batch 재실행 |
| **멱등성** | 배치 재실행 시 중복으로 집계하지 않게 UPSERT/덮어쓰기 키(`uk_member_date` 활용) |
| **늦은 데이터** | 세션이 자정 넘겨 끝나면 어느 날짜로 집계할지. `occurred_at`/`end_time` 기준으로 규칙을 정함 |

→ 롤업 테이블을 만든 사례는 흔하지만 **백필·멱등·raw와의 차이까지 다룬 사례는 드뭅니다.**

---

## 5. 더 자세히 나누는 두 방법 (지금 규모에서는 얻는 것이 적음)

5단계보다 더 나누는 방법은 두 가지입니다. **지금 규모(DAU 1,000 가정, 세션당 750)에서는 롤업 방식을 보여 주는 것이 목적이고 단계 수는 중요하지 않습니다.** 계속 나누면 과한 설계가 됩니다.

### (가) 더 짧거나 긴 *시간* 단위

| 추가 단위 | 의미 | 장점 / 주의할 점 |
|---|---|---|
| **phase (렙보다 작음)**: 하강/바텀/상승 | 스쿼트 1렙을 국면으로 나눔 | 🟢 폼 분석은 국면별로 하므로 잘 맞음. 렙 안의 변화를 볼 수 있음. 프레임에서 국면을 다시 검출해야 함 |
| **set (렙보다 큼)**: 세트 묶음 | 여러 렙 = 1세트 | 🔶 운동에는 자연스럽지만 지금 세션 모델에 세트가 없어 스키마를 추가해야 함 |
| **lifetime (주/월보다 큼)**: 분기·전체·PR | 회원의 전체 누적·개인기록(PR) | 🔶 오랜 기간의 데이터(확장 D)가 필요하고 합성 데이터로는 한계가 있음 |

> 프레임보다 *더 작게*는 나눌 수 없습니다. 프레임이 저장하는 최소 단위입니다. 더 작게 하려면 fps를 올려야 하는데, 데이터 양이 늘 뿐 롤업 구조와는 관계가 없습니다.

### (나) *시간 외* 차원으로 롤업 (큐브)

시간뿐 아니라 **다른 기준으로도 집계**하면 OLAP 큐브가 됩니다.

| 차원 | 롤업 예 | 가치 |
|---|---|---|
| **관절별(per-joint)** | 33 관절 중 어느 관절이 자주 틀리나(시간×관절) | 🟢 fat JSON(joint_coordinates)을 *처음으로 실제 사용*. over-fetch 측정과 이어짐 |
| **피드백별(per-feedback)** | feedback_type별 빈도·추세(session_feedback_logs 활용) | 🟢 이미 있는 이벤트 로그를 씀 |
| **운동별(per-exercise)** | 운동 종류별 평균 sync(스쿼트 우선이라 지금은 단일) | ⬜ 여러 운동을 지원한 뒤(메모리: 스쿼트 우선) |

→ 포트폴리오에서는 (나)가 (가)보다 **더 새롭습니다.** 시간 다운샘플은 흔하지만 **여러 차원의 롤업(특히 fat 컬럼을 실제로 쓰는 관절별 롤업)은** 드물고, 이 프로젝트의 데이터에서만 할 수 있습니다.

### 주의

- 단계나 차원을 **늘린 만큼 가치가 커지지는 않습니다.** 5단계를 9단계로 늘려도 가치가 9/5배가 되지 않습니다. **방식(다운샘플·큐브)을 보여 주면 충분합니다.**
- 더 한다면 **관절별 차원(나) > phase 단위(가) > set/lifetime** 순서입니다(set/lifetime은 스키마나 데이터가 더 필요합니다).

---

## 6. 미결정 (사용자 확인 필요)

- [ ] **렙 경계**: (a) AI 마커 vs (b) Spring 검출. ai-server 계약을 바꿀지(메모리 규칙)
- [ ] **저장**: 새 `session_reps` + `daily_logs`의 빈 집계 컬럼 채우기 vs 다른 구조
- [ ] **일/주월 계산**: Spring Batch vs `@Scheduled` 단순 작업
- [ ] **시작 범위**: 렙 티어만(on-write) 먼저 vs 일·주월 배치까지
- [ ] **더 자세히 나눌지**: 관절별 큐브(나) / phase 단위(가) 중 어디까지 할 만한가

---

## 7. 포트폴리오에서의 가치

> pose_data → 렙 → 세션 → 일 → 주/월 **5단계 롤업**을 on-write와 배치로 나눠 **continuous aggregate를 직접 구현**하고 **백필·멱등·raw와의 차이**까지 다룹니다. 시계열 기본기와 Spring Batch 키워드에 더해, 드물게 다루는 운영 문제까지 보여 줄 수 있습니다. 더 한다면 **관절별 다차원 큐브**(fat 컬럼을 실제로 사용)가 가장 새롭습니다. 단계 수를 늘리는 것이 목적은 아닙니다.

---

## 8. 관련 문서
- [`./report-read-path.md`](./report-read-path.md): 읽기 경로(§6 precompute = session 티어 계산)
- [`./portfolio-benchmark.md`](./portfolio-benchmark.md): 채울 키워드(Spring Batch)·시계열 규모의 한계 정정
- [`./pose-ingest-downsampling.md`](./pose-ingest-downsampling.md): 적재할 때의 다운샘플(프레임 수를 줄임)
- [`../portfolio/portfolio-narrative.md`](../portfolio/portfolio-narrative.md) §2: DB를 깊게 다룬 부분
- 코드: `ExerciseAnalysisService.java`(completeAnalysis에서 on-write 계산), `PoseDataRepository.java`, `mysql/schema.sql`(daily_logs·reports)
