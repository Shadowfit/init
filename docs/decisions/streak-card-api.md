# 운동 스트릭 카드 API: 메인 화면의 «내 연속 출석»을 한 번에 조회

상태: **✅ 확정 (2026-09-18 사용자 확인)** — §2 b·§3 전 필드·§4 A·§5 `/attendance/mine` 권고안을 그대로 채택했고 같은 날 §6대로 구현했습니다. §8 EXPLAIN 측정도 마쳤습니다(2,000행 계정 총 1.2~2.3ms, 커버링 인덱스·디스크 임시 테이블 0)
작성: 2026-09-18
배경: 2학기 구현 목록(캡스톤 발표 자료 2p «메인 화면 — 운동 스트릭 기능»)에서 아직 ✔ 표시가 없던 항목입니다. 확인해 보니 «연속일수»는 이미 세 API에서 주고 있어(§1), 부족한 것은 숫자가 아니라 **카드 하나에 필요한 항목 묶음**(오늘 여부·이번 주 7칸·최장 기록)입니다. 범위는 «스트릭 카드»로 확정(2026-09-18 사용자 선택 — 마일스톤/배지·프리즈는 제외).
관련 문서: [`./social-cheer-and-group-feed.md`](./social-cheer-and-group-feed.md) §3-B(출석 정의·streak 창), [`./friend-status-streak-fanout-experiment-design.md`](./friend-status-streak-fanout-experiment-design.md)(다중 회원 streak), [`./recommendation-algorithm.md`](./recommendation-algorithm.md) §10(인덱스 역방향 걷기 실측), [`../07-api-design.md`](../07-api-design.md), [`../tasks/35-frontend-api-handoff.md`](../tasks/35-frontend-api-handoff.md)

> ✅ 표시는 사용자가 확인한 뒤에 적었습니다. 나머지는 분석과 권고입니다.

---

## 1. 현황: 연속일수를 주는 API는 셋

| API | 필드 | 정의 | 계산하는 곳 |
|---|---|---|---|
| `GET /reports/calendar` (메인 달력) | `consecutiveDays` | 기간 제한 없음, COMPLETED, 오늘 또는 어제부터 거꾸로 셈 | `AttendanceService.currentStreak` |
| `GET /friends` · `GET /groups/{id}/members/status` | `streak` + `attendedToday` | 위와 같음 | `AttendanceService.currentStreak(s)` |
| `GET /patterns/consistency` | `currentStreakDays` | **최근 4주 안에서의 연속** (08-30 확인, 다른 정의) | `PatternAnalysisService.calculateStreak` |

출석 정의는 §3-B(2026-09-11)로 한 곳에 정해져 있습니다. «그날 `status = COMPLETED` 세션 1건 이상, 날짜 귀속은 `start_time`의 서버 LocalDate(Asia/Seoul)». 이 문서는 그 정의를 **바꾸지 않습니다**. 스트릭 카드는 같은 계산에 항목을 더하는 일입니다.

카드에 필요한 항목 중 지금 어느 API도 주지 않는 것은 셋입니다.
1. **최장 연속 기록**(길이 + 언제) — 계산 로직 자체가 없습니다
2. **이번 주 7칸**(월~일 각 날의 출석 여부) — `/reports/calendar`가 그 달 전체를 주긴 하지만, 주가 월을 걸치면(예: 9/29~10/5) 두 번 불러야 하고 응답에 싱크로율·월 통계까지 함께 옵니다
3. **내 `attendedToday`** — 친구 현황에는 있는데 «나»에게는 없습니다(프론트가 달력 `records`에서 오늘 날짜를 찾아 알 수는 있지만, API가 약속한 값은 아닙니다)

---

## 2. 왜 `/reports/calendar`에 필드를 더하지 않는가

| 후보 | 장점 | 단점 |
|---|---|---|
| a. `/reports/calendar` 응답에 `longestStreak`·`thisWeek` 추가 | 새 엔드포인트 없음, 프론트 호출 1회 유지 | 달력 응답이 «그 달 통계 + 스트릭 카드» 두 가지를 함께 담게 됨. `year/month` 파라미터가 있는 API가 파라미터와 무관한 값(최장 기록·이번 주)을 돌려주게 됨. 달력을 안 보는 화면(예: 홈 상단 카드만)도 그 달 세션을 다 읽어야 함 |
| **b. 별도 `GET` 하나** (권고) | 카드 하나에 API 하나. 파라미터 없음(오늘 기준). 캐시와 비용이 달력과 따로 | 메인 화면 호출이 1회 늘어남(달력 + 카드) |
| c. 친구 현황 DTO(`MemberAttendanceStatusDto`)에 나를 포함 | 계약 재사용 | 최장 기록·7칸을 남에게 보일지는 §3-G에서 정하지 않았고, 따로 결정할 일임. 내 것과 남의 것을 한 DTO에 섞으면 그 결정을 미리 하는 셈 |

**추천: b.** `consecutiveDays`는 `/reports/calendar`에 그대로 둡니다(프론트 호환). 두 값은 같은 코드로 계산하므로 서로 다를 수 없습니다.

---

## 3. 응답 형식

```
GET /attendance/mine            (이름은 §5)
Authorization: Bearer <JWT>
```

```json
{
  "today": "2026-09-18",
  "attendedToday": false,
  "currentStreak": 5,
  "currentStreakStart": "2026-09-13",
  "longestStreak": 12,
  "longestStreakStart": "2026-07-01",
  "longestStreakEnd": "2026-07-12",
  "thisWeek": [
    { "date": "2026-09-14", "attended": true },
    { "date": "2026-09-15", "attended": true },
    { "date": "2026-09-16", "attended": true },
    { "date": "2026-09-17", "attended": true },
    { "date": "2026-09-18", "attended": false },
    { "date": "2026-09-19", "attended": false },
    { "date": "2026-09-20", "attended": false }
  ]
}
```

| 필드 | 규칙 | 근거 |
|---|---|---|
| `today` | 서버 LocalDate(Asia/Seoul) | 프론트 기기 시계와 서버 날짜가 어긋날 때 «오늘»이 어느 날인지 응답으로 알 수 있음. 자정 무렵에 프론트가 추측하지 않아도 됨 |
| `attendedToday` | 오늘 COMPLETED 1건 이상 | 친구 현황과 같은 필드명·정의 |
| `currentStreak` | 오늘 또는 어제까지 이어진 연속 일수. 없으면 0 | `AttendanceService.currentStreak` 그대로(어제까지 이어졌으면 인정, 08-30 확인) |
| `currentStreakStart` | streak 첫날. 0이면 null | «7/1부터 N일째» 문구용. 계산하면서 이미 알게 되는 날이라 추가 비용 0 |
| `longestStreak` | 전 기간 최장 연속 일수. 세션 없으면 0 | §4 |
| `longestStreakStart/End` | 그 구간. 동률이면 **가장 최근** 구간. 0이면 null | «갱신 중» 판정을 프론트가 `currentStreak == longestStreak && longestStreakEnd >= today-1`로 할 수 있음 |
| `thisWeek` | 월요일 시작 7개, 오늘 이후 날은 `attended:false` | 월~일은 발표 자료 기준. 미래 날을 빼고 주면 칸 수가 요일마다 달라져 프론트가 채워야 하므로 항상 7개 |

**문구는 프론트가 만듭니다.** `MemberAttendanceStatusDto`와 같은 방식입니다. «오늘 운동하면 6일째», «최고 기록 갱신 중», «어제까지 5일, 오늘 하면 이어짐» 모두 위 필드로 만들 수 있습니다. 서버는 문구를 보내지 않습니다.

**넣지 않는 것**: 마일스톤(7·30·100일) 도달 여부. 프론트가 `longestStreak`·`currentStreak`으로 알 수 있고 서버에 저장하지 않습니다. 이력(«언제 30일 달성»)은 이번 범위 밖입니다.

---

## 4. 최장 기록을 어떻게 계산할 것인가

현재 streak은 «이어진 일수»만큼만 읽으면 되지만(§3-B 하위 C), 최장 기록은 **회원의 전체 이력을 봐야** 합니다. 어디서 계산할지가 선택지입니다.

### 가정
DAU 1,000, 회원당 하루 최대 몇 세션, 기록 나이 최대 2년(2학기 + 시연 기간을 넉넉히). 회원당 COMPLETED 행은 하루 1세션 기준 ≈ 730, 하루 3세션이면 ≈ 2,200. 읽는 인덱스는 `idx_session_member_status_start(member_id, status, start_time)` — `member_id`·`status` 등치 뒤 `start_time` 구간이라 **커버링 인덱스 전용 스캔**이고 테이블 본문은 읽지 않습니다. 부하 테스트용 `member_id=1`(1,680세션)이 이 가정의 상한에 가까워 측정에 쓸 수 있습니다.

| 후보 | 방법 | 읽기 | 전송 | 테스트 | 비고 |
|---|---|---|---|---|---|
| **A. DISTINCT 날짜를 받아 자바에서 gaps 순회** (권고) | `SELECT DISTINCT CAST(start_time AS date) … WHERE member_id=? AND status='COMPLETED'` (기존 `findDistinctActiveDates`에서 기간 조건만 뺀 것) → 정렬된 날짜를 한 번 훑으며 연속 구간 최대값 | 인덱스 행 전부(≤ 2,200) | 날짜 수(≤ 730) | H2로 됨 | 코드 10줄. `findDistinctActiveDates`와 같은 방식 |
| B. MySQL 윈도우 함수(gaps-and-islands)로 한 번에 | `d − ROW_NUMBER() OVER (ORDER BY d)`로 구간 키를 만들고 `GROUP BY` → `ORDER BY len DESC, end DESC LIMIT 1` | A와 같음 | 1행 | **H2 안 됨**(`DATE_SUB` + 윈도우) → `race` 프로파일만. `findCompletedStartTimesBeforeBatch`와 같음 | 전송량은 줄지만 DISTINCT + 윈도우 + GROUP BY로 임시 테이블을 두 번 만듦. 730행 전송과 임시 테이블 중 어느 쪽이 나은지는 **미측정** |
| C. `users.longest_streak` 저장 컬럼, 세션 완료 시 갱신 | `applyComplete`에서 현재 streak를 계산해 최댓값 갱신 | 조회 0 | 1행 | 쉬움 | **삭제하면 값이 어긋남** — `DELETE /sessions/{id}`가 최장 구간 안의 날을 지우면 저장값이 틀리고, 고치려면 삭제 시 전체 재계산(=A가 어차피 필요함). `daily_logs`를 출석 근거로 쓰지 않은 이유(#718)와 같음. 기존 회원 backfill 마이그레이션도 필요 |
| D. C + 삭제 시 재계산 | C에 `deleteSession` 훅 추가 | — | — | — | A를 포함하는 C. 읽기 비용을 아끼려고 쓰기 경로 둘에 작업을 더하는데, A의 읽기 비용은 «회원당 인덱스 ≤ 2,200행 1회»라 아낄 것이 있는지부터 재야 함 |

**추천: A.** 이유는 셋입니다. (1) 출석은 `exercise_sessions` 원본으로만 판단한다는 §3-B 결정과 맞습니다. 계산한 값을 따로 저장하지 않습니다. (2) 비용 상한이 가정 안에서 커버링 인덱스 스캔 ≤ 2,200행이고, 같은 인덱스와 같은 회원(1,680세션)을 `recommendation-algorithm.md` §10에서 이미 쟀습니다. 다만 그때는 LIMIT 3이었고 전체 스캔은 **미측정**이라, 구현할 때 `EXPLAIN ANALYZE`를 한 번 합니다. (3) B는 포트폴리오에 쓰기에는 좋지만 H2 테스트를 할 수 없고, 더 나은지도 재지 않아 «측정 없이 더 복잡한 쪽»을 고르는 것이 됩니다. A로 만들고, B는 «전송량 vs 임시 테이블»을 비교하는 후속 실험 후보로 남깁니다.

**A를 C로 바꿔야 하는 조건**: 회원당 이력이 가정을 넘어 스캔이 ms 단위를 벗어나거나, 메인 화면 호출 빈도 × 회원 수가 이 쿼리를 DB 상위 쿼리로 올릴 때입니다. 지금은 둘 다 아닙니다(§4의 가정).

### 현재 streak 시작일
`StreakWalk`가 날짜를 거슬러 가다 멈춘 곳의 `expected + 1`이 시작일입니다. 계산하면서 이미 알게 되는 값이라 `currentStreak`와 함께 돌려주면 됩니다. 지금은 `int`만 반환하므로 반환형을 `(length, start)` 레코드로 바꿉니다. 호출부 3곳(달력·친구·모임)은 `length`만 쓰면 되므로 시그니처만 바뀝니다.

### 이번 주 7칸
`findDistinctActiveDates(memberId, [COMPLETED], 월요일 00:00, 일요일 23:59:59)` 1회. `attendedToday`는 이 결과에서 오늘을 찾으면 되므로 **별도 `exists` 쿼리가 필요 없습니다**(친구 현황은 회원이 여럿이라 따로 조회합니다).

### 쿼리 수
요청 1회당 3개 — 현재 streak(페이지 1~n, 대부분 1), 이번 주(1), 최장(1). 모두 같은 인덱스를 씁니다.

---

## 5. 엔드포인트 이름

| 후보 | 근거 |
|---|---|
| **`GET /attendance/mine`** (권고) | 도메인 이름이 «출석»(`AttendanceService`, §3-B, `/groups/{id}/attendance`)이고, «내 것»은 `/groups/mine`·`/invitations/mine` 관례 |
| `GET /streaks/mine` | 화면 이름과 같아 프론트가 찾기 쉬움. 대신 `thisWeek`·`attendedToday`는 streak가 아니라 출석이라 이름이 응답보다 좁음 |
| `GET /me/attendance` | 이 저장소는 `/me` 프리픽스를 쓰지 않음(`/member/…`는 인증 계열) |

컨트롤러는 새로 `AttendanceController`(권고) — `ExerciseRecordController`(`/reports`)에 넣으면 리포트 계열과 섞입니다.

---

## 6. 바꿀 곳 (A 기준)

| 파일 | 변경 |
|---|---|
| `AttendanceService` | `currentStreak` 반환형 → `StreakResult(length, start)`; `longestStreak(memberId)` 추가; `attendedDaysBetween(memberId, from, to)`는 기존 `findDistinctActiveDates` 래핑 |
| `SessionRepository` | `findDistinctCompletedDates(memberId)` — 기간 조건 없는 쿼리 1개 |
| `AttendanceController` (신규) | `GET /attendance/mine` |
| `dto/attendance/MyAttendanceResponseDto` (신규) | §3 |
| 호출부 3곳 | `currentStreak(...)` → `.length()` |
| 테스트 | 서비스 단위(H2): 세션 없음 / 오늘만 / 어제까지 / 이틀 비어 끊김 / 동률 구간은 최근 것 / 같은 날 세션 2건 / 주 경계가 월을 걸침 / 미래 start_time 무시. 통합 1개: 인증·응답 형태 |
| 문서 | `07-api-design.md` 소셜 절 옆에 항목, `35-frontend-api-handoff.md`에 줄 추가, `README.md`(decisions) 인덱스 |

마이그레이션과 인덱스 추가는 없습니다. 기존 `idx_session_member_status_start`로 3개 쿼리를 모두 처리합니다.

---

## 7. 결정 항목

- [x] **§2** ✅ **b. 별도 엔드포인트** (2026-09-18) — `/reports/calendar`의 `consecutiveDays`는 그대로
- [x] **§3** ✅ **전 필드 채택** (2026-09-18) — `today`·`currentStreakStart`·`longestStreakStart/End` 포함, `thisWeek` 월~일 7개 고정
- [x] **§4** ✅ **A. DISTINCT 날짜를 자바에서 순회** (2026-09-18) — 저장 컬럼(C·D)은 만들지 않음, 윈도우 함수(B)는 후속 실험 후보로만
- [x] **§5** ✅ **`GET /attendance/mine`**, 컨트롤러 `AttendanceController` (2026-09-18)
- [x] §4 최장 기록 쿼리 `EXPLAIN ANALYZE` — ✅ §8 (2026-09-18, 로컬 MySQL 8.0.46, 계정 4종 × 10회)

---

## 8. 실측: 최장 기록 쿼리는 커버링 인덱스 스캔 + 메모리 임시 테이블, 2,000행 계정에서 1~2ms (2026-09-18)

§4에서 «전체 스캔은 미측정»으로 남긴 것을 쟀습니다. 로컬 `shadowfit-mysql`(MySQL 8.0.46, i3-6100, 다른 프로그램과 함께 실행 — 절대값이 아니라 **실행 계획과 기울기**만 봅니다)의 계정으로, Hibernate가 만드는 SQL을 그대로 `EXPLAIN ANALYZE`했습니다. 계정 크기마다 10회 반복했습니다.

**쿼리** (`findDistinctDatesByStatus`가 생성하는 SQL):
```sql
select distinct cast(s1_0.start_time as date) from exercise_sessions s1_0
where s1_0.member_id=? and s1_0.status='COMPLETED' order by cast(s1_0.start_time as date)
```

**계획** (member 577, COMPLETED 2,000행 / 203일):
```
-> Sort: cast(start_time as date)                          (actual 3.4..3.41  rows=203)
   -> Table scan on <temporary>                            (actual 3.21..3.24 rows=203)
      -> Temporary table with deduplication                (actual 3.21       rows=203)
         -> Covering index lookup on s1_0 using idx_session_member_status_start
            (member_id=577, status='COMPLETED')            (actual 0.31..2.17 rows=2000)
Handler_read_key=1  Handler_read_next=2000  Handler_write=2203  Created_tmp_tables=2  Created_tmp_disk_tables=0  Sort_rows=203
```
- 읽기는 **커버링 인덱스 한 구간**(`Handler_read_key` 1 + `read_next` 2,000) — 테이블 본문 접근 0. §4의 가정과 같습니다.
- `DISTINCT CAST(...)`는 표현식이라 **메모리 임시 테이블**(`Handler_write` 2,203 = 2,000 + 203)을 만들고 그 203행을 정렬합니다. 디스크 임시 테이블은 0입니다.

**계정 크기별** (10회, 총 시간 = Sort 노드 actual 끝):

| 계정 | COMPLETED 행 | 출석일 | 총 median | min~max | 인덱스 스캔 median |
|---|---:|---:|---:|---|---:|
| 577 | 2,000 | 203 | **1.21 ms** | 0.99~2.13 | 0.60 |
| 121 | 2,000 | 181 | **2.25 ms** | 1.99~3.33 | 1.30 |
| 532 | 1,000 | 103 | 1.20 ms | 0.55~1.58 | 0.65 |
| 520 | 100 | 13 | 0.09 ms | 0.07~0.16 | 0.05 |

- 행 수에 **비례**합니다. 대략 행당 0.5~1 µs입니다. 같은 2,000행인데 121이 577의 두 배인 것은 121의 `start_time`이 무작위(측정용 데이터)라 리프 페이지가 더 흩어진 탓으로 보이지만 **확인하지 않았습니다**.
- §4 가정 상한(≤ 2,200행)에서 **한 자릿수 ms**입니다. 요청당 다른 두 쿼리(현재 streak 페이지 ≈ 0.4 ms(§10 재인용 — 단 이 재인용은 첫 페이지가 §10 모양이 아니었던 #761을 놓쳤습니다. 2026-09-23 첫 페이지를 §10 모양으로 고침)·이번 주 range scan 0.07 ms — 같은 측정에서 확인)보다 이 쿼리가 오래 걸리지만, 슬로우 로그에 남을 정도는 아닙니다.
- **A → C(저장 컬럼) 전환 조건에는 아직 해당하지 않습니다.** 이 쿼리가 DB 상위 쿼리로 올라오려면 «회원당 수만 행» 또는 «메인 화면 호출이 초당 수백» 이어야 하는데 둘 다 가정을 벗어납니다. 후보 B(윈도우 함수)는 전송량(203행 → 1행)만 줄고 스캔·임시 테이블은 같아서 이 크기에서는 비교할 차이가 없습니다. 실험 후보에서 뺍니다.

**재는 법** (다음에 비슷한 쿼리를 잴 때): `docker exec shadowfit-mysql mysql -uroot -p… <db>`로 들어가 ① Hibernate SQL을 파라미터만 리터럴로 바꿔 `EXPLAIN ANALYZE …\G` ② `FLUSH STATUS` 뒤 실제 실행 → `SHOW SESSION STATUS WHERE Variable_name IN ('Handler_read_key','Handler_read_next','Handler_write','Created_tmp_tables','Created_tmp_disk_tables','Sort_rows')`로 «몇 행을 어떻게 읽었나»를 계획이 아니라 카운터로 확인 ③ 계정 크기 3~4종 × 10회 반복해 median과 기울기를 봅니다. 이 PC에서는 한 번 잰 값이 2~6×까지 달라집니다(예: 577의 1회차 인덱스 스캔 11.4 ms).

## 이력

- 2026-09-18: 작성. 범위 «스트릭 카드»(현재·오늘·7칸·최장)로 좁힘(사용자 선택). 마일스톤·프리즈 제외.
- 2026-09-19: 머지 후 다시 보다가 결함을 찾음 — 최장 기록 쿼리에 상한이 없어 미래 start_time이 들어갔습니다(현재 streak은 제외). `findDistinctDatesBefore(today+1)`로 경계를 맞춤(#780).
- 2026-09-18: §8 EXPLAIN 실측 — 커버링 인덱스 + 메모리 임시 테이블, 2,000행 계정 1.2~2.3 ms, 행수 선형. B는 실험 후보에서 뺌.
- 2026-09-18: §2·§3·§4·§5 권고안 그대로 확정(사용자 확인), 같은 날 구현. `AttendanceService.currentStreak`은 시그니처를 그대로 두고 `currentStreakRun`(구간)을 따로 만들어 호출부 3곳은 바꾸지 않음. 새 쿼리는 `findDistinctDatesByStatus` 하나, 이번 주는 기존 `findDistinctActiveDates` 재사용이라 `attendedToday`의 별도 exists 쿼리 없음(요청당 3쿼리). 테스트 12개(단위 5 + 통합 7 — 처음엔 14개로 잘못 셌습니다). EXPLAIN은 같은 날 §8에서 마침.
