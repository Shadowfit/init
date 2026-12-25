# 동적 쿼리 도구(QueryDSL / Criteria API)를 도입할 것인가

작성일: 2026-07-31 / 결정: 2026-07-31 / 구현: 2026-08-07
상태: **✅ QueryDSL 채택 확정(2026-07-31), 구현 완료(2026-08-07, [PR #107](https://github.com/Shadowfit/init/pull/107)).** 결과는 §0-1에 있습니다
배경: "우리 프로젝트에 QueryDSL이나 Criteria API를 쓰나 / 앞으로 쓸 건가 / 남은 요구사항에 적용해야 하나"라는 사용자 질문(2026-07-31)입니다. 코드를 확인해 보니 **동적 쿼리 도구가 아예 없었고** 도입할지를 문서로 논의한 적도 없어 여기서 정리했습니다.
관련 문서: [`../tasks/27-implementation-gaps.md`](../tasks/27-implementation-gaps.md)(남은 항목), [`./report-read-path.md`](./report-read-path.md) §0-B ⑬(페이징 전략 미착수), [`./recommendation-algorithm.md`](./recommendation-algorithm.md)(BE-08 범위 A/B 분리), [`../tasks/25-portfolio-strategy.md`](../tasks/25-portfolio-strategy.md), [`./portfolio-benchmark.md`](./portfolio-benchmark.md)

> ✅ 확정 · 🔶 미결정 · ⬜ 계획 · ❌ 쓰지 않음을 권함. ✅는 사용자 확인 후에만 적습니다.
> **읽을 때:** §2~§9는 도입하기 전(2026-07-31)에 쓴 분석입니다. 지금은 회원·세션·운동 목록과 주간 요약(`*QueryRepositoryImpl` 4개)에 QueryDSL을 쓰고, Spring Boot는 4.2.1입니다.

---

## 0. 요약

동적 쿼리 도구는 **"요청마다 WHERE 절이 늘었다 줄었다" 할 때만** 쓸모가 있습니다. 남은 요구사항 8개를 코드 기준으로 보면 이 조건에 맞는 것은 **`관리자 대시보드` 하나뿐**입니다(2026-07-31). 그래서 실제로 정할 것은 기술이 아니라 **"관리자 페이지를 만들 것인가"입니다**. Criteria API를 직접 쓰는 것은 어느 경우에도 권하지 않습니다.

---

## 0-1. ✅ 구현 완료 (2026-08-07): 채택 근거가 더 분명해졌습니다

[PR #107](https://github.com/Shadowfit/init/pull/107)로 설정·구현·측정을 마쳤습니다.

| 항목 | 결과물 |
|---|---|
| 설정 | `querydsl-jpa` + APT, `JPAQueryFactory` 빈, Docker 빌드 검증 |
| A 회원 목록 | `MemberQueryRepositoryImpl` : 필터 5 · 정렬 3 · offset 페이징 |
| B 세션 목록 | `SessionQueryRepositoryImpl` : 조인 3단 · 필터 4 · 정렬 3 |
| D 대시보드 | QueryDSL이 **아님.** 조건이 고정된 집계라 JPQL (§4-1의 기준대로) |

### 🔴 근거가 "동적 WHERE"에서 "동적 조인"으로 바뀌었습니다

이 문서 §1-1에는 *"필터가 1~2개로 확정되면 결정 재검토"* 를 조건으로 달아 뒀습니다. **사실 WHERE 조건의 개수는 약한 근거입니다.** 조건이 5개여도 JPQL 문자열을 조립하거나 `@Query`를 두세 벌 쓰면 됩니다.

구현하면서 더 분명한 사례가 나왔습니다. `SessionQueryRepositoryImpl#countOf`는 검색어가 있느냐에 따라 **`FROM` 절 구성 자체**를 바꿉니다(총건수에는 거르는 데 쓰는 조인만 필요하기 때문입니다).

| 방식 | 런타임에 조인을 붙였다 뺐다 |
|---|---|
| 파생 쿼리 | ❌ 불가능. 메서드 이름으로 조인을 정할 수 없음 |
| `@Query` JPQL | 🔶 `FROM`이 문자열에 고정돼 있어 **쿼리를 두 벌** 써야 함 |
| **QueryDSL** | ✅ `JPAQuery` 객체에 `if`로 `.join()` 하나 더하면 끝 |

**두 벌로 쓰면 총건수와 목록의 조건이 어긋날 수 있습니다.** "전체 N건"과 실제 페이지가 맞지 않는 흔한 버그입니다. QueryDSL로 쓰면 `whereOf()` 하나를 양쪽에서 함께 쓰므로 어긋날 수 없습니다.

⚠️ **주의할 점이 있습니다.** 조인과 WHERE 조건의 짝은 **사람이 맞춰야 합니다.** 검색어가 없을 때 `keywordContains`가 `null`을 돌려주는 것과 `member` 조인을 붙이지 않는 것이 짝입니다. `member`를 보는 조건을 하나 더 넣으면서 조인 조건을 고치지 않으면 **조인하지 않은 테이블을 참조하는 쿼리**가 만들어집니다. QueryDSL이 대신 잡아 주지 않습니다.

📌 **성능 때문에 고른 것은 아닙니다.** 재 보니 이 조건부 조인이 **SQL을 줄이지는 않습니다.** Hibernate가 결과에 쓰이지 않는 to-one 조인을 SQL을 만들 때 이미 지워서, 조인을 일부러 적은 쿼리와 **글자까지 같은 SQL**이 나갔습니다([`admin-page-scope.md`](./admin-page-scope.md) §4-4-1 ③). QueryDSL의 장점은 성능이 아니라 **"목록과 총건수가 같은 조건을 쓰면서 조인 구성만 다르게 하는 코드를 안전하게 쓸 수 있다"는** 표현력입니다.

### 남은 것

- **C 운동/영상 목록**: 시작하면 마찬가지로 QueryDSL을 씁니다(§4-1). 작성 당시 보류였고 지금은 `ExerciseQueryRepositoryImpl`이 있습니다
- **§9 필터 항목 정의**: ✅ 해결됐습니다([`admin-page-scope.md`](./admin-page-scope.md) §3에서 A 5개 · B 4개로 확정)

---

## 1. 정한 것과 남은 것 (2026-07-31 기준, 굵은 변경은 표에 반영)

| 항목 | 상태 |
|---|---|
| Criteria API(`CriteriaBuilder`) 직접 사용 | ❌ 쓰지 않음 (확정) |
| 동적 쿼리 도구로 **QueryDSL** 채택 | ✅ **결정 (2026-07-31)** |
| 관리자 페이지를 만들 것인가 | ✅ **결정: 만듦** (QueryDSL 채택의 전제, §1-1) |
| 적용 대상 = 관리자 목록·검색 | ✅ 결정 (§4-1의 범위 구분 준수) |
| 통계 위젯·한 건 조회는 기존 방식 유지 | ✅ 결정 (§4-1) |
| 관리자 화면 **필터 항목 정의** | ✅ 해결 (§0-1) |
| 착수 시점 (의존성 선행 vs 기능과 동시) | ✅ 로컬 빌드를 먼저 확인하고 커밋은 기능 PR에서 (§11-2) |
| `JpaSpecificationExecutor` 함께 쓰기 | ❌ **쓰지 않기로 결정 (2026-07-31).** 조건 개수와 무관하게 동적 조회는 QueryDSL로 통일 (§6-1) |
| 리포트 목록 + keyset 페이징 신설 | 🔶 미결정 ([`report-read-path.md`](./report-read-path.md) §0-C에서 일부러 보류) |

### 1-1. 결정 기록 (2026-07-31)

**결정**: 동적 쿼리 도구로 QueryDSL을 채택하고 관리자 페이지에 처음 적용합니다.

**경위**: §3에서 남은 요구사항 8개 중 QueryDSL이 필요한 것은 관리자 대시보드 하나로 좁혀졌고(§3-1에서 루틴 추천은 근거에서 뺌), 실제로 정할 것은 "관리자 페이지를 만들 것인가"였습니다. 사용자가 관리자 페이지를 QueryDSL로 만들기로 확인했습니다.

**결정을 바꿀 조건**: §9에서 관리자 화면 필터를 정의한 결과 **1~2개로 끝나면** QueryDSL의 근거가 사라집니다(그 정도는 `Specification`으로 충분). 그때는 다시 검토합니다. 당시에는 "관리자 목록에 필터가 3개 이상 붙는다"고 가정했고, 이후 회원 5개·세션 4개로 정해져 가정이 맞았습니다.

**당시 정하지 않은 것**: 시작 시점(§8-1), QueryDSL 버전(§7), 필터 항목(§9). 이후 모두 정했습니다(§11).

---

## 2. 도입 전 상태: 코드 확인 (2026-07-31)

**동적 쿼리 도구가 없었습니다.** 아래는 모두 0건입니다.

| 확인 대상 | 결과 |
|---|---|
| `build.gradle`의 querydsl 의존성 / annotationProcessor / Q타입 경로 | 없음 |
| `com.querydsl.*`, `JPAQueryFactory` import | 0건 |
| `CriteriaBuilder` / `CriteriaQuery` / `JpaSpecificationExecutor` / `Specification` | 0건 |
| `EntityManager` 직접 주입 (main 소스) | 0건 |

**대신 쓰는 조회 방식 3가지:**

| 방식 | 위치 | 용도 |
|---|---|---|
| 파생 쿼리 + `@Query`(JPQL) | `repository/**` 12개 리포지토리 | 일반 조회 |
| `@Query(nativeQuery = true)` | `DailyLogRepository:34`(upsert), `OutboxEventRepository`(2건) | JPQL로 표현 불가한 것 |
| `JdbcTemplate` | `PoseDataService:70`, `FeedbackLogService:62`, `PoseDataPartitionScheduler` | 대량 배치 INSERT, `INSERT IGNORE`, 파티션 DDL |

**왜 쓸 곳이 없었나.** 기존 조회는 모두 조건 개수가 컴파일할 때 정해져 있습니다. 리포트 조회를 예로 들면 다음과 같습니다.

- `ReportRepository:10` `findBySessionId` — 조건 1개
- `SessionRepository:38` `findWeeklySessionsWithExercise` — `memberId` + 기간, **항상 둘 다 존재**
- `SessionRepository:48` `findDistinctActiveDates` — 동일

조건이 "있을 수도 없을 수도" 있는 곳이 하나도 없습니다. 이 상태에서 QueryDSL을 넣으면 Q타입 생성 설정만 늘고 코드는 더 길어집니다.

---

## 3. 남은 요구사항 8개: 항목별 판정

대상은 [`27-implementation-gaps.md`](../tasks/27-implementation-gaps.md)와 요구사항 정의 슬라이드(2026-05-23)를 비교해 확인한 미구현 8개입니다.

| 남은 기능 | 동적 쿼리 필요? | 근거 |
|---|:--:|---|
| 관절 색깔 시각화 | **무관** | 프론트 렌더링. `exercise.tsx`에 카메라·포즈 폴링은 있으나 스켈레톤 오버레이 없음. DB 쿼리 자체가 없는 영역 |
| 운동 타이머 | **무관** | 프론트 상태값. 백엔드는 `startTime~endTime`으로 `workoutMinutes`만 계산 |
| 운동 세트 자동 구분 | **아니오** | `set_no` 컬럼 추가 + `GROUP BY` 집계. 조건은 `sessionId` 고정 → JPQL로 충분. 현재 `SessionService:407`에 `"BE-09 세트 도입 시 확장"`으로 보류 명시 |
| 사용자 운동 패턴 분석 | **아니오** | `memberId` + 기간 고정 집계. 무거워지면 방향은 QueryDSL이 아니라 배치 + native |
| 운동 목표 달성현황 | **아니오** | `memberId` + 기간 + 목표유형. 조건이 항상 다 존재 → 파생 쿼리로 종결 |
| 데이터 기반 개인화 루틴 추천 | **아니오 (지금은)** | §3-1 참고. 권한 범위 A(강도·볼륨)는 직전 세션 읽기라 동적 조건 없음. 동적 후보 필터는 범위 B(종목 추천)에서만 필요하고 B는 2학기 |
| 카테고리 관리 | **약함** | CRUD. 목록에 검색어 1개 붙는 수준이면 `Specification`으로 충분 |
| **관리자 대시보드** | **예 (유일한 1순위)** | 목록 + 다중 필터 + 가변 정렬 + 페이징 (§4) |

**결론: 8개 중 6개는 관계없거나 필요 없고, 1개(카테고리 관리)는 Specification이면 되며, QueryDSL이 필요한 것은 관리자 대시보드 1개입니다.**

### 3-1. 루틴 추천에 대한 정정

처음에는 "추천 후보 필터가 런타임에 조합되므로 동적 쿼리가 필요하다"고 봤지만, [`recommendation-algorithm.md`](./recommendation-algorithm.md) §3과 비교해 보니 **틀렸습니다.**

- 권한 범위 **A(강도·볼륨 추천, 지금 하는 것)는** 직전 세션 기록을 읽어 progressive overload를 계산합니다. 조회 조건이 `memberId` + `exerciseId`로 고정이라 **동적 조건이 없습니다.**
- 범위 **B(운동 종목 루틴 추천)는** 후보 운동을 `레벨/부위/최근 수행 제외/페르소나`로 거르므로 동적 조건이 실제로 생깁니다. 다만 분석할 수 있는 운동이 스쿼트뿐이라 **2학기에 운동을 늘린 뒤**로 이미 미뤘습니다.

→ 루틴 추천은 QueryDSL을 도입할 근거가 되지 않습니다.

---

## 4. 왜 관리자 대시보드에만 필요한가

관리자 화면은 "목록 + 검색"입니다. 회원/세션/영상 목록에 `검색어 / 상태 / 기간 / 레벨` 같은 필터가 붙고 정렬 기준이 바뀌면 다음과 같습니다.

- 파생 쿼리로는 조합마다 메서드가 필요합니다. 조건 3개 → 8개, 4개 → 16개 (부분집합 수 2ⁿ).
- QueryDSL은 `null`인 조건이 자동으로 빠집니다.

```java
where(member.id.eq(memberId),
      statusEq(cond.status()),        // null 반환 시 조건 제외
      levelEq(cond.level()),
      joinedBetween(cond.from(), cond.to()))
```

**정렬 기준이 바뀌고 keyset 페이징까지 쓰면 차이가 더 커집니다.** offset 대신 커서를 쓰면 정렬 키마다 커서 WHERE 절 자체가 달라집니다. 최신순이면 `(createdAt, id) < (:ts, :id)`, 이름순이면 `(name, id) > (:name, :id)`. JPQL 문자열로는 정렬 키 개수만큼 쿼리를 복제해야 하고, QueryDSL은 커서 조건을 함수로 조립합니다. 당시 프로젝트에 keyset이 없었고([`report-read-path.md`](./report-read-path.md) §0-B ⑬), [`portfolio-benchmark.md`](./portfolio-benchmark.md)에서 keyset을 "채울 키워드"로 분류했으므로, 관리자 목록에서 둘을 함께 쓸 수 있다고 봤습니다.

### 4-1. 같은 화면에서도 나눠서 적용합니다

관리자 대시보드를 만들더라도 **모두 QueryDSL로 쓰면 안 됩니다.**

| 대시보드 구성요소 | 성격 | 적합한 방식 |
|---|---|---|
| 통계 위젯 (오늘 세션 수, 평균 싱크로율, 활성 사용자) | 조건 고정 집계 | JPQL / native |
| 목록 + 필터 + 정렬 + 페이징 | **런타임 조건 조합** | QueryDSL |
| 한 건 상세 조회 | 조건 1개 | 파생 쿼리 |

> ⚠️ **§6-1의 "동적 조회는 QueryDSL로 통일"과 어긋나지 않습니다.** 통일하는 것은
> 위 표 <b>둘째 줄</b>(필터가 붙는 목록)이고, "같은 동적 조회에 도구를 둘(QueryDSL +
> `Specification`) 두지 않는다"는 뜻입니다. 첫째 줄은 동적 조회가 아니라서 대상이 아닙니다.
> 관리자 페이지를 한 덩어리로 기억하면 헷갈리기 쉬워 적어 둡니다.
> 구현할 때 남긴 같은 메모가 [`admin-page-scope.md`](./admin-page-scope.md) §3-D에도 있습니다.
> 실제 구현(2026-08-06)도 이 표대로입니다. A·B 목록은 QueryDSL, D 위젯 5종은 JPQL입니다.

---

## 4-2. 동적 조립의 위험: QueryDSL로 해결되는 것과 남는 것

동적 쿼리가 왜 위험한지 정리합니다. 도입하는 근거이면서 **도입해도 남는 위험**의 목록이라 §4의 인덱스 이야기와 바로 이어집니다. 예시는 관리자 회원 목록(필터 5개, [`admin-page-scope.md`](./admin-page-scope.md) §3-A)입니다.

### ① 조합이 너무 많아 테스트로 다 확인할 수 없습니다

필터 5개를 각각 넣거나 뺄 수 있으면 가능한 쿼리는 **2⁵ = 32가지**이고, 정렬 기준 3개를 곱하면 96가지입니다. 통합 테스트로 확인할 수 있는 것은 현실적으로 3~5가지입니다. 정적 쿼리는 하나를 테스트하면 끝나지만, 동적 쿼리는 **테스트한 조합만** 확인된 상태이고 나머지는 사용자가 그 조합을 처음 고를 때 처음 실행됩니다.

### ② 기동할 때 하는 검증도 잃습니다

`@Query`의 JPQL은 Spring Data가 리포지토리 프록시를 만들 때 파싱되므로, 필드명 오타·문법 오류는 **애플리케이션 기동 시점에** 드러납니다(요청 시점이 아닙니다). 그런데 조건을 런타임에 문자열로 이어 붙이면 기동할 때는 완성된 쿼리가 없어 검증할 수 없습니다.

```java
String jpql = "SELECT m FROM Member m WHERE 1=1";
if (level != null)   jpql += " AND m.workoutLevel = :level";
if (persona != null) jpql += "AND m.selectedPersona = :persona";  // 앞 공백 누락
```

두 필터를 **동시에** 걸 때만 깨집니다. 하나씩 걸면 문제가 없으므로 기동도 QA도 통과합니다.

### ③ 정렬 컬럼은 파라미터로 바인딩할 수 없습니다 (보안)

값은 `:param`으로 바인딩되어 인젝션이 막히지만 **`ORDER BY`의 컬럼명은 바인딩할 수 없습니다.**

```java
jpql += " ORDER BY m." + sortKey;   // sortKey = 클라이언트 입력
```

화이트리스트가 없으면 그대로 주입 지점이 됩니다. "동적 정렬"은 필터가 1개뿐인 화면에서도 나오는 평범한 요구라 노출 빈도가 높습니다.

**QueryDSL이 자동으로 막아 주지는 않습니다.** 처음에 쓴 설명("`OrderSpecifier`가 타입 객체라 임의 문자열을 넣을 경로 자체가 없다")은 부정확했습니다(외부 리뷰로 정정). `PathBuilder`로 요청값에서 경로를 만들면 동적 정렬이 그대로 가능합니다:

```java
// QueryDSL을 써도 이렇게 짜면 같은 문제가 남는다
new PathBuilder<>(Member.class, "m").getComparable(sortKey, String.class).asc();
```

QueryDSL은 **막아 주는 것이 아니라 안전한 기본 방법을 줍니다.** Q타입(`member.createdAt.desc()`)을 쓰면 정렬 기준이 컴파일할 때 정해지므로 화이트리스트가 자연스러운 작성 방식이 됩니다. 문자열로 조립하려면 `PathBuilder`를 일부러 써야 합니다.

> **구현 규칙(적용 시 준수)**: 요청의 정렬 키는 **enum 또는 명시적 Q타입 매핑**으로 변환하고, 매핑에 없는 값은 400으로 거부합니다. `PathBuilder`에 요청값을 그대로 넘기지 않습니다.

### ④ 쿼리를 코드에서 찾기 어렵습니다

슬로우 쿼리 로그의 SQL을 코드에서 문자열로 검색해 찾을 수 없습니다. 조립된 쿼리는 코드에 그 형태로 있지 않기 때문입니다. [`observability-correlation-id.md`](./observability-correlation-id.md)로 추적할 수 있게 해 둔 프로젝트에서 이 부분만 뒤처지게 됩니다.

### ⑤ 조합마다 실행 계획이 다릅니다. **QueryDSL로 해결되지 않음** ⚠️

32가지 조합은 서로 다른 SQL 32개이고 실행 계획도 각각 다릅니다. 어떤 조합은 인덱스를 타고 어떤 조합은 풀스캔이 되어 **"항상 느린 것이 아니라 특정 필터 조합에서만 느린"** 상황이 생깁니다. 재현하기도 어렵습니다.

여기에 [`admin-page-scope.md`](./admin-page-scope.md) §4의 문제가 겹칩니다. 관리자 조회는 기존 인덱스(모두 `member_id`가 맨 앞)를 하나도 타지 못하므로 **32가지 조합이 모두 인덱스 없이 도는 상태에서 시작**합니다(작성 당시).

### ⑥ `(:p is null OR col = :p)`는 옵티마이저를 방해할 수 있습니다

JPQL로 동적 쿼리를 흉내 낼 때 흔히 쓰는 트릭인데, 옵티마이저가 조건을 미리 걷어내지 못해 인덱스 선택이 나빠질 수 있습니다. QueryDSL은 `null`이면 조건을 **생성하지 않습니다.**

> 🔶 **확실한 것과 아닌 것을 구분해야 합니다.** "SQL에 그 조건 형태가 나오지 않는다"는 확실합니다(QueryDSL의 동작이므로). 그러나 **그것이 실행계획·인덱스 선택을 개선한다는 것은 확인되지 않았습니다.** `is null OR` 패턴의 인덱스 영향은 일반적으로 알려진 것일 뿐 이 프로젝트에서 측정한 적이 없습니다. 확인하려면 관리자 쿼리 구현 후 **필터 조합별 `EXPLAIN` 측정**이 필요합니다.

### 정리: 조립할 때의 위험은 줄지만 실행할 때의 위험은 남습니다

| 위험 | QueryDSL로 해결되나 |
|---|:--:|
| ① 조합이 많아 테스트가 모자람 | ❌ 조합 수는 그대로 (문법 오류만 사라짐) |
| ② 기동 검증 상실 | ✅ 컴파일 타임으로 앞당겨짐 |
| ③ `ORDER BY` 인젝션 | 🔶 **일부.** 안전한 기본 방법을 주지만 `PathBuilder`로 우회 가능. 화이트리스트는 여전히 직접 구현해야 함 |
| ④ 코드에서 찾기 | 🔶 일부 |
| ⑤ 조합별 실행 계획 편차 | ❌ **그대로 남음** |
| ⑥ `is null OR` 옵티마이저 방해 | 🔶 **그런 조건이 나오지 않는 것은 확실, 실행 계획이 나아지는지는 미검증** |

**결론: QueryDSL은 조립할 때의 위험을 줄이고 실행할 때의 위험은 그대로 둡니다.** 그래서 관리자 페이지에서 실제로 어려운 것은 QueryDSL을 익히는 일이 아니라 ⑤를 어떻게 다룰지([`admin-page-scope.md`](./admin-page-scope.md) §4의 인덱스 대응 3안)입니다.

---

## 5. Criteria API 직접 사용: 쓰지 않음 ❌ (확정)

§3~§4의 두 경우를 `CriteriaBuilder`로도 만들 수 있지만 권하지 않습니다.

| 항목 | Criteria API 직접 | QueryDSL |
|---|---|---|
| 코드 길이 | 같은 쿼리에 3~4배 | 짧음 |
| 타입 안정성 | JPA static metamodel processor를 **또** 걸어야 함. 안 걸면 `"logDate"` 문자열이라 컴파일러가 오타를 잡지 못함 | Q타입으로 확보 |
| 신규 도입 사례 | 실무에서 드묾 | 표준적 |
| 채용 키워드 가치 | 낮음 | 높음 ([`25-portfolio-strategy.md`](../tasks/25-portfolio-strategy.md) 관점) |

**Criteria가 실제로 쓰이는 곳은 Spring Data의 `Specification` 하나입니다.** 내부가 Criteria 래퍼이며, 이미 있는 `spring-boot-starter-data-jpa`만으로 동작해 **의존성·빌드 설정 추가가 0**입니다. 즉 "Criteria를 쓴다"는 말은 사실상 "Specification을 쓴다"와 같습니다.

---

## 6. 3안 비교

| 안 | 내용 | 적합 조건 | 비용 | 리스크 |
|---|---|---|---|---|
| **A. 현행 유지** (파생 쿼리 + JPQL) | 아무것도 하지 않음 | 관리자 페이지를 만들지 않을 경우 | 0 | 없음. 남은 7개는 이것으로 모두 구현 가능 |
| **B. `JpaSpecificationExecutor`** | 리포지토리에 인터페이스 하나 추가 | 조건 2개 이하, 정렬 고정 | **의존성 0, 빌드 설정 0** | 조건이 늘면 가독성 급락 |
| **C. QueryDSL** | Q타입 생성 + `JPAQueryFactory` | 동적 조건이 있는 모든 조회 | §7 (의존성 4줄) | 필요 없이 넣으면 "이력서용"이라는 것이 드러남 |

**판단 기준 (2026-07-31 개정):**

> WHERE 절이 요청마다 늘었다 줄었다 하는가?
> **예 → C (조건 개수 무관)** · **아니오 → A**

### 6-1. B안(Specification)을 쓰지 않기로 한 결정 (2026-07-31)

처음에는 "조건 2개 이하면 B, 3개 이상이면 C"로 나누고, 운동/영상 관리 목록(필터 2개, [`admin-page-scope.md`](./admin-page-scope.md) §3-C)을 B의 후보로 남겨 뒀습니다. **이 기준을 버리고 동적 조회는 모두 C로 통일합니다.**

**전제 2개가 맞지 않게 됐습니다.**

1. **"의존성 0"이 더는 장점이 아닙니다.** 이 장점은 QueryDSL이 없을 때만 있습니다. 회원·세션 목록(§3의 A·B) 때문에 QueryDSL은 어차피 들어오므로, 이미 있는 라이브러리를 쓰지 않는다고 줄어드는 것이 없습니다.
2. **대상 테이블이 3행입니다.** 운동/영상 화면에서 보는 `exercises`에는 `mysql/data.sql`에 스쿼트·런지·플랭크 3개만 있고, 스쿼트를 먼저 하는 방침이라 당분간 늘지 않습니다. **어떤 방식을 쓰든 성능 차이가 0**이므로 성능이나 표현력을 따질 필요가 없습니다.

→ 남는 기준은 **일관성 하나입니다.**

**결정 근거: 조회 방식의 종류 수**

이 프로젝트에서는 이미 파생 쿼리 / JPQL / native / `JdbcTemplate` 4종을 쓰고 각각 이유가 분명합니다(배치는 JdbcTemplate, upsert는 native 등). QueryDSL을 5번째로 넣는 것은 "동적 조건"이라는 **새 이유**가 있어서 괜찮습니다. 그러나 Specification을 6번째로 더하면 그 이유는 **"동적 조건인데 조건이 적어서"가** 되고, 같은 문제에 도구가 둘이 됩니다.

"회원 목록은 QueryDSL인데 운동 목록은 왜 Specification인가"의 답이 "조건이 2개라서"인데, 이 규칙은 **코드에 드러나지 않고 문서에만 있습니다.** 문서에만 있는 규칙은 다음 사람이 지키기 어렵습니다.

**결정을 바꿀 조건**: QueryDSL 도입 자체가 취소될 때입니다(= 회원·세션 목록을 만들지 않기로 할 때). 그러면 전제 1이 다시 맞아 B가 정답이 됩니다.

**용어 주의**: `Specification`을 쓰지 않는다는 것이 "Criteria API를 아예 쓰지 않는다"는 뜻은 아닙니다. Specification은 Criteria를 감싼 것이므로, 쓰지 않는 것은 **그 래퍼를 우리 코드에서 쓰는 것**입니다. `CriteriaBuilder`를 직접 쓰지 않기로 한 것(§5)과는 별개의 결정입니다.

---

## 7. 도입 비용 (C안)

**✅ 측정 완료 (2026-07-31).** 아래는 로컬에서 실제로 적용해 빌드까지 돌려 본 결과입니다. 확인한 뒤 `build.gradle`은 되돌렸습니다(§8-1 (a): 커밋은 기능 PR에서).

### 7-1. 필요한 의존성: 버전을 적지 않아도 됩니다

**Spring Boot 3.5.16이 QueryDSL 5.1.0을 이미 관리합니다**(`./gradlew dependencyManagement`로 확인: `com.querydsl:querydsl-jpa 5.1.0` 등). 그래서 버전을 비우고 분류자만 적으면 BOM의 버전을 그대로 씁니다.

```gradle
implementation 'com.querydsl:querydsl-jpa::jakarta'
annotationProcessor 'com.querydsl:querydsl-apt::jakarta'
annotationProcessor 'jakarta.annotation:jakarta.annotation-api'
annotationProcessor 'jakarta.persistence:jakarta.persistence-api'
```

`jakarta` 분류자는 여전히 필수입니다. 빠뜨리면 `javax` 기반 아티팩트가 딸려옵니다.

### 7-2. protobuf와 Q타입 경로 충돌: **걱정할 필요가 없었습니다**

원래 이 문서에는 "생성 소스 경로가 3종으로 늘어 clean/Docker 빌드가 꼬일 수 있다"고 적었지만 **확인해 보니 틀렸습니다.**

- Q타입은 `build/generated/sources/annotationProcessor/java/main`에 생깁니다. 이 경로는 **Gradle java 플러그인이 자동으로 소스셋에 넣으므로** `sourceSets` 블록(`build.gradle:108-117`)에 **더할 것이 없습니다.**
- protobuf가 쓰는 `build/generated/source/**`(단수 `source`)와 **디렉토리가 다릅니다.** 겹치지 않습니다.
- 그래서 §6 C안에서 실제로 바뀌는 것은 **`dependencies` 블록 4줄뿐**입니다.

### 7-3. 검증 내역

| 실행 | 결과 |
|---|---|
| `./gradlew clean compileJava` | BUILD SUCCESSFUL |
| Q타입 생성 확인 | **13개** (`QSession`, `QMember`, `QReport`, `QPoseData`, `QOutboxEvent` 등 전 엔티티) |
| `./gradlew clean bootJar -x test --no-daemon` | BUILD SUCCESSFUL — **로컬 검증** |
| `./gradlew test` (전체) | BUILD SUCCESSFUL — Lombok 애노테이션 프로세서와의 충돌 없음 |

#### ✅ Docker 이미지 빌드도 확인 (2026-08-04)

초판에서 **"남은 미검증"으로** 남겼던 항목입니다. 위 결과는 모두 로컬 Gradle 실행이라 `gradle:jdk21` 이미지 안에서 도는 `backend/Dockerfile`과 똑같지 않았습니다(처음에 쓴 *"Dockerfile과 동일한 커맨드"* 는 정확하지 않아 외부 리뷰로 고쳤습니다). 이미지의 Gradle 버전 차이, 컨테이너 안의 네트워크와 캐시 조건을 확인하지 못했습니다.

**도입할 때(2026-08-04) 실제로 확인했습니다.**

| 실행 | 결과 |
|---|---|
| `docker build -f backend/Dockerfile backend` | ✅ **성공** — 이미지 656MB |
| `./gradlew clean compileJava` (도입 후 재확인) | ✅ BUILD SUCCESSFUL |
| Q타입 생성 (도입 후 재확인) | ✅ **13개** — §7-3 초판 측정과 동일 |
| `./gradlew test` 전체 (도입 후 재확인) | ✅ BUILD SUCCESSFUL |

**§7-2도 다시 확인했습니다.** `sourceSets` 블록에 아무것도 더하지 않았고 protobuf 생성 경로와 충돌하지 않았습니다. 실제로 바뀐 것은 **`dependencies` 4줄 + 설정 클래스 1개**였습니다.

> 이로써 [`../tasks/28-remaining-work-plan.md`](../tasks/28-remaining-work-plan.md) §3에 있던 **"Docker 이미지 빌드 미검증이라 막히면 +1~3h"** 위험은 없어졌습니다.

**결론: 도입 비용은 예상보다 적습니다.** 버전을 정할 필요도, 빌드 스크립트 구조를 바꿀 필요도 없고 의존성 4줄이면 됩니다.

---

## 8. 시작 조건 (대부분 결정됨)

원래 조건 3개 중 T1이 맞아 §1-1의 결정을 했습니다. 기록으로 남깁니다.

- **T1. 관리자 페이지를 만들기로 결정**: ✅ **해당 (2026-07-31)**
- **T2. 리포트 히스토리 목록 신설**: 🔶 아직 아님([`report-read-path.md`](./report-read-path.md) §0-C ⑬ 보류). 하게 되면 이미 있는 QueryDSL을 그대로 씁니다
- **T3. 범위 B 루틴 추천 시작**: 🔶 아직 아님. 2학기에 운동을 늘린 뒤(§3-1)

### 8-1. 시작 순서 (2026-07-31에 (a)로 확정, §11-2)

의존성을 언제 넣을지 두 방식을 비교했습니다.

| 방식 | 장점 | 단점 |
|---|---|---|
| **(a) 의존성 먼저.** 지금 `build.gradle`에 넣고 Q타입 생성 + 로컬/Docker 빌드만 검증, 사용처는 나중 | §7의 protobuf ↔ Q타입 생성 경로 충돌(미검증 예측)을 **기능 작업과 분리해서** 확인 가능. 나중에 기능 만들다 빌드 문제로 막히지 않음 | 한동안 **사용처 없는 의존성**이 트리에 남음. 이 상태로 커밋 히스토리가 남으면 "먼저 넣고 나중에 쓸 곳을 찾은" 것처럼 보임 |
| **(b) 기능과 함께.** 필터 항목 정의 → 관리자 목록 API와 같은 PR에서 의존성 추가 | 커밋 히스토리가 "필요해서 넣었다"로 남음. §9를 먼저 처리하게 됨 | 빌드 문제가 생기면 기능 작업 중에 겪음 |

> 커밋 기록으로는 (b)가 낫지만, §7의 위험이 그때 미검증이라 (a)도 얻는 것이 있었습니다. 결국 로컬에서 (a)로 먼저 확인하고 커밋은 (b)처럼 기능 PR에서 했습니다.

---

## 9. 한계와 정하지 않은 것 (2026-07-31 기준)

- **관리자 페이지의 필터 항목이 당시 어디에도 정의돼 있지 않았습니다.** §4의 "조건 3~4개"는 일반적인 관리자 화면을 가정한 추정이었고, 필터가 1~2개로 끝나면 **B안으로 충분하고 C안의 근거는 사라집니다.** 그래서 관리자 화면 요구사항을 먼저 정해야 했습니다(→ §0-1에서 해결).
- §7의 빌드 경로 충돌은 미검증 예측이었습니다(→ §7-2에서 틀린 것으로 확인).
- 당시 관리자 기능은 `AdminExerciseController:24`의 임계값 변경 `PATCH` 1개뿐이었고 목록 조회 API는 없었습니다.
- 운동 영상 관리는 등록(`ExercisesController:33` `POST /exercises/{id}/reference`)만 있고 목록·수정·삭제가 없어, "관리"라고 하려면 목록 조회부터 만들어야 했습니다. 그때도 §4의 판단이 그대로 적용됩니다.

---

## 10. 함께 찾은 것: 세트 표기가 서로 다름 (이 문서와 별개)

§3의 "운동 세트 자동 구분"을 확인하다가 찾았습니다. 세트 기능이 없어 값을 고정해 둔 곳이 두 군데인데 값이 달랐습니다.

- `ReportService.java:96` → `"1세트 x %d회"`
- `SessionService.java:408` → `"0세트 x %d회"`

같은 세션인데 화면에 따라 "0세트"와 "1세트"로 다르게 표시됐습니다. 동적 쿼리와 관계없는 결함이라 따로 등록했습니다 → **[#69](https://github.com/Shadowfit/init/issues/69)**.

**해결(2026-07-31)**: `"1세트"`로 통일했습니다. 새로 고른 것이 아니라 [`report-aggregation.md`](./report-aggregation.md) 결정 5(`setInfo = "1세트 x {totalReps}회" 고정`)로 되돌린 것이고, `SessionService`의 `"0세트"`가 그 결정과 달랐던 것입니다. 표기는 `global/util/SetSummaryFormatter` 한 곳에 모아 BE-09를 시작할 때 한 곳만 고치면 되게 했고, `total_reps`가 null일 수 있는 것(`schema.sql:71`)도 그 안에서 처리합니다.

---

## 11. 결정 후 남은 작업

1. ~~관리자 화면 필터 항목 정의~~: **[`admin-page-scope.md`](./admin-page-scope.md)에 초안을 썼습니다** (2026-07-31). 회원 목록 5개·세션 목록 4개라 §1-1의 재검토 조건에 해당하지 않아 **QueryDSL 결정이 유효**합니다. 같은 문서 §4에서 **관리자 조회에 기존 인덱스가 하나도 쓰이지 않는다**는 더 큰 문제가 드러났습니다(QueryDSL로 해결되지 않음).
2. ~~시작 순서 결정~~: ✅ **로컬 확인은 먼저, 커밋은 기능 PR에서**로 정했습니다(2026-07-31 확인).
3. ~~QueryDSL 버전 확인~~: ✅ 해결됐습니다. Boot 3.5.16이 5.1.0을 관리하므로 버전을 적지 않아도 됩니다(§7-1). Boot 4.2.1에서도 같습니다.
4. ~~빌드 경로 충돌 확인~~: ✅ 해결됐습니다. 충돌이 없고 `sourceSets`를 바꿀 필요가 없습니다(§7-2·§7-3).
5. 적용할 때 **§4-1의 구분을 지킵니다.** 목록·검색만 QueryDSL로 하고 통계 위젯과 한 건 조회는 기존 방식을 씁니다.
6. **Criteria API를 직접 쓰지 않습니다** (§5, 확정).
7. **`Specification`을 함께 쓰지 않습니다.** 동적 조회는 조건 개수와 관계없이 QueryDSL로 통일합니다(§6-1, 2026-07-31 확정).

