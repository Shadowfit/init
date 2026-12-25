# 스키마 마이그레이션 적용 이력: 무엇으로 추적할 것인가

작성: 2026-08-07
상태: **✅ ㄱ(Flyway) 채택·적용 완료** (2026-08-07 사용자 확인, [#118](https://github.com/Shadowfit/init/pull/118)). 결정 내역은 §8에 있습니다
계기: [이슈 #115](https://github.com/Shadowfit/init/issues/115) — dev DB가 `schema.sql`과 2건 벌어져 있었고, 그 결과 `UPDATE ... SET last_active_at`이 `Unknown column`으로 실패합니다
관련 문서: [`session-liveness-vs-elapsed-time.md`](./session-liveness-vs-elapsed-time.md)(문제의 컬럼을 도입한 결정) · [`../tasks/24-semester2-plan.md`](../tasks/24-semester2-plan.md) OP-04(이미 계획돼 있던 항목) · [`../tasks/28-remaining-work-plan.md`](../tasks/28-remaining-work-plan.md) §2-4(CD)

> **2026-12-25 코드 기준 안내:** Flyway가 적용돼 있습니다. 마이그레이션은 `backend/src/main/resources/db/migration`에 있고, 서버가 뜰 때 적용하지 않은 것을 실행합니다. `mysql/schema.sql`은 `V1__baseline.sql`로 옮겨 없앴고 docker-compose의 initdb 마운트도 뺐습니다. §1~§5에서 `schema.sql`과 initdb를 현재형으로 말하는 부분은 도입 전 상태입니다.

---

## 0. 요약

이슈는 *"적용 이력을 추적하는 장치가 없다"* 는 제목이지만, 실제 피해(§2의 실패하는 UPDATE)는 **이력이 없어서가 아니라 적용을 빠뜨려서** 생겼습니다. 둘은 다른 문제이고 **필요한 도구도 다릅니다.** Flyway는 적용을 빠뜨리는 것은 막지만, 누가 DB를 직접 바꿔 생긴 차이(드리프트)는 찾지 못합니다(§3).

지금 이 문제가 있는 환경은 **사실상 1대뿐**입니다(§4). 그래서 도입하는 이유는 "지금 문제가 있어서"가 아니라 **"[#4 CD](../tasks/28-remaining-work-plan.md)를 붙이면 배포할 때마다 생길 문제라서"입니다**.

---

## 1. 스키마 소스가 둘이 아니라 셋입니다

이슈에서는 `schema.sql` ↔ `migrations/` 두 소스로 정리했는데, **테스트 DB라는 세 번째 소스가 있습니다.**

| # | 소스 | 무엇을 만드나 | 누가 검사하나 |
|:--:|---|---|---|
| ① | **Java 엔티티** (`ddl-auto: create-drop`, `src/test/resources/application.yml`) | 테스트 DB | (자기 자신) |
| ② | **`mysql/schema.sql`** (`ddl-auto: none`, initdb) | 신규 설치 DB | `SchemaEnumConsistencyTest`가 ①↔②의 **ENUM만** |
| ③ | **`mysql/migrations/`** | 기존 인스턴스 | **아무도** |

`SchemaEnumConsistencyTest`의 클래스 주석에 이 구조가 이미 적혀 있습니다. *"테스트 DB는 Java 엔티티에서 스키마를 생성한다. 즉 Java와 `schema.sql`이 어긋나도 테스트 쪽에는 언제나 Java 기준 스키마가 만들어져 초록불이 뜬다."* ([`SchemaEnumConsistencyTest.java:37-41`](../../backend/src/test/java/com/shadowfit/global/SchemaEnumConsistencyTest.java#L37-L41))

**#115는 여기서 한 걸음 더 나간 문제입니다.** 그 테스트는 ①↔②를 ENUM 한정으로 보지만, **실행 중인 DB는 어느 소스와도 대조되지 않습니다.** ③은 파일이 쌓일 뿐, 무엇을 실행했는지 어디에도 남지 않습니다.

> 그래서 `last_active_at`이 **엔티티에도 있고**(`Session.java:93`) **`schema.sql`에도 있는데**(`schema.sql:84`) 테스트는 모두 통과했습니다. 두 소스는 서로 같았고, 다른 것은 **셋 중 어느 것도 검사하지 않는 실제 DB**였습니다.

---

## 2. 왜 이 컬럼에서 문제가 생겼나

`last_active_at`을 쓰는 코드가 **JPA가 아니라 raw JDBC**입니다.

```java
// PoseDataService.java:114
jdbcTemplate.update("UPDATE exercise_sessions SET last_active_at = ? WHERE id = ?", ...)
```

JPA 경로였다면 `ddl-auto: validate`로 서버가 뜰 때 막을 수 있었습니다(현재는 `none`). raw JDBC는 그 검사 대상도 아니라 **쿼리를 실제로 실행할 때까지 알 수 없습니다.**

> 🔶 **미검증**: 이슈 §2의 단서와 같습니다. 확인한 것은 *"이 DB에서 위 UPDATE 문 자체가 실패한다"* 뿐이고, 앱을 띄워 요청을 보내 본 것은 아닙니다. 엔티티 매핑(`Session.java:93`)이 있어 더 일찍 다른 방식으로 실패할 수도 있는데, 이것도 확인하지 않았습니다.

이 마이그레이션 파일도 **나중에 채워 넣은 것**입니다. [`2026-08-03-add-sessions-last-active-at.sql:13-16`](../../mysql/migrations/2026-08-03-add-sessions-last-active-at.sql#L13-L16)에 *"PR #102는 `schema.sql`만 고치고 이 파일을 빠뜨린 채 머지됐다"* 라고 적혀 있습니다. **비슷한 누락이 두 번 있었습니다. 처음에는 파일을 빠뜨렸고, 다음에는 그 파일의 실행을 빠뜨렸습니다.**

---

## 3. Flyway는 드리프트를 찾지 못합니다

선택지를 비교하기 전에 짚어 둘 점입니다. 잘못 알기 쉬운데, 그러면 §5 표도 잘못 읽게 됩니다.

| | 막는 것 | 못 막는 것 |
|---|---|---|
| **Flyway (ㄱ)** | *"파일이 있는데 안 돌았다"* — 부팅 시 미적용분을 감지해 적용하거나 멈춘다 | *"누가 손으로 DB를 바꿨다"* — Flyway는 **자기 파일의 실행 여부만** `flyway_schema_history`에 기록합니다. 실제 스키마를 읽지 않습니다 |
| **드리프트 탐지 (ㄴ)** | *"실제 DB가 기대와 다르다"* — 원인이 무엇이든 | **적용은 여전히 사람이** 합니다. 탐지가 곧 수리가 아닙니다 |

**둘 중 하나를 고르는 것이 아니라 서로 다른 문제를 막습니다.** #115의 사고는 ㄱ이 있었으면 막았을 사고이고, "EC2가 어디까지 갔는지 모른다"(이슈 §4)는 ㄴ으로 알 수 있습니다.

### 3-1. baseline을 쓸 때의 주의점: 순서가 정해져 있습니다

지금 dev DB에 Flyway를 baseline으로 얹으면, Flyway는 **"기존 스키마는 이미 완성된 상태"** 로 기록하고 baseline 이전 파일을 **영구히 건너뜁니다.** 즉 미적용 2건이 **실행되지 않은 채 "적용됨"으로 기록되어**, 지금은 보이는 문제가 보이지 않게 됩니다.

> **그래서 ㄱ을 고르기 전에 이슈 §6의 수동 적용을 먼저 해야 합니다.**

---

## 4. 환경이 몇 대인가: 이슈의 "각자 다른 지점" 재검토

이슈 §4는 *"다른 개발 환경·CI·EC2 배포본이 각자 다른 지점에 가 있을 가능성이 높다"* 를 핵심 문제로 봤습니다. **아직 그런 일은 일어나지 않았습니다.**

| 환경 | 상태 |
|---|---|
| 로컬 dev DB | **1대.** 차이가 발견된 그 DB |
| CI | `ddl-auto: create-drop` — 매번 엔티티에서 새로 만듭니다. 마이그레이션과 무관 |
| EC2 | **상시 인스턴스 없음.** 2026-07-25 풀 사이징 재검증 2대 · 2026-08-08 격자 재측정 3대(app·db·obs) 모두 **실측 후 삭제**([[풀 사이징 AWS 재검증]], [`pool-cliff-vs-concurrency.md`](./pool-cliff-vs-concurrency.md)) |
| 부하테스트 스크래치 DB | `schema.sql`을 매번 통째로 적용해 만들고 버린다([`measure_admin_filter_explain.sh:72-88`](../../loadtest/measure_admin_filter_explain.sh#L72-L88)) |

**"누가 어디까지 돌렸는지 모른다"는 지금은 1대만의 문제입니다.** 다만 [#4 CD](../tasks/28-remaining-work-plan.md#4-cd--배포-문서-713h--59h)가 남은 4덩어리 중 **두 번째로 할 일**이고, CD를 붙이면 "배포는 자동인데 스키마 적용은 수동"이 되어 **배포할 때마다 같은 문제가 생길 수 있습니다**.

> 이 문서의 핵심 이유입니다. **CD를 붙인 뒤에 고치면 지금보다 비용이 더 듭니다.** 그래서 CD보다 먼저 합니다.

---

## 5. 선택지 비교

이슈 §5의 ㄱ~ㄹ을 비교했습니다. **시간은 모두 추정입니다**([[모든 건 현업 수준으로]]).

| | 내용 | 얻는 것 | 단점 | 추정 |
|:--:|---|---|---|:--:|
| **ㄱ** | Flyway 도입 + baseline | 빠뜨린 것을 **서버가 뜰 때** 알 수 있음. CD 전에 할 일이 해결됨. 채용에서 보는 역량 | 의존성 2개. `schema.sql`의 역할을 다시 정해야 함. **§3-1을 먼저 해야 함** | **4~7h** |
| **ㄴ** | 드리프트 탐지 스크립트 (`information_schema` ↔ 기대값) | 원인과 관계없이 지금 상태를 알 수 있음. EC2·CI 어디서든 한 번 실행하면 됨 | 적용은 여전히 수동. **비교 범위를 먼저 정해야 함**(§5-2) | **2~4h** |
| **ㄷ** | README에 적용 순서·기대 상태 문서화 | 0에서 1 | 사람이 지켜야 함. **PR #102가 이렇게 실패했다** — 파일 주석에 다 적혀 있었는데도 빠뜨렸다 | 0.5h |
| **ㄹ** | 볼륨 폐기 + `schema.sql` 재생성을 표준 절차로 | 절차가 단순해진다 | **이 프로젝트에서는 비용이 특히 크다** — §5-1 | 0h |

### 5-1. ㄹ이 이 프로젝트에서 비용이 큰 이유

이 프로젝트에서 **볼륨을 지우면 부하 실험용 데이터도 사라지고**, 다시 만드는 비용이 큽니다. 1억 행을 넣는 데 **로컬에서 16~48분**이 걸렸습니다([`realmysql-experiments.md §3`](../portfolio/realmysql-experiments.md), `loadtest/seed/seed_pose_scale.sh`). 볼륨 폐기를 표준 절차로 삼으면 **스키마를 고칠 때마다 그 비용을 냅니다.**

> **2026-08-07 실측 정정.** 이 문서 첫 버전에는 *"dev 볼륨에 1억 행 / ~11GB가 들어 있다"* 고 적었는데 **사실이 아닙니다.** 지금 볼륨의 실제 상태는 이렇습니다.
>
> | 스키마 | 크기 | 내용 |
> |---|:--:|---|
> | `shadowfit` | **0.00 GB** | `pose_data` 0행. 애플리케이션 데이터만 소량(세션 7행) |
> | `shadowfit_idx110` | 0.88 GB | [#110](https://github.com/Shadowfit/init/issues/110) 팬아웃 측정용 데이터 (`es_f5`/`es_f500`/`es_f2000` 각 ~100만 행) |
>
> 1억 행은 `pose_data`가 아니라 **`pose_data_scale`이라는 별도 테이블**에 있었고(2026-06-03), 이미 지웠습니다. 즉 ㄹ의 단점은 *"지금 들어 있는 것을 잃는다"*가 아니라 **"다시 만드는 데 드는 시간"입니다**. ㄹ을 권하지 않는 결론은 같고 이유가 다릅니다.

게다가 이 프로젝트의 실험은 대부분 데이터가 들어 있는 상태에서 재므로([`db-portfolio-roadmap.md §7`](./db-portfolio-roadmap.md)), 볼륨을 지우면 측정할 바탕이 없어집니다. 위 `shadowfit_idx110`이 그 예입니다. **지금 볼륨에 들어 있는 실험 데이터**인데, ㄹ을 표준으로 삼으면 매번 사라집니다.

### 5-2. ㄴ을 고르면 비교 범위를 먼저 정해야 합니다

`information_schema`를 `schema.sql` 기대값과 **통째로 비교하면 매일 다른 결과가 나옵니다.** `PoseDataPartitionScheduler`가 매일 04:00에 `pose_data`의 파티션을 **추가·삭제**하기 때문입니다([`PoseDataPartitionScheduler.java:55`](../../backend/src/main/java/com/shadowfit/service/exercise/PoseDataPartitionScheduler.java#L55)).

즉 **파티션 목록이 달라지는 것은 정상**입니다. 비교 대상을 **컬럼과 인덱스로 한정**하고 파티션은 빼야 쓸모가 있습니다. (구현이 어려운 것이 아니라 **범위를 정하는** 문제입니다. 정하지 않으면 경보가 매일 울려 아무도 보지 않게 됩니다.)

### 5-3. ㄱ을 고르면 `schema.sql`을 지워야 하나

**지울 필요가 없고, 지우면 세 곳이 동작하지 않습니다.**

| `schema.sql`을 읽는 곳 | 지우면 못 쓰는 것 |
|---|---|
| `docker-compose.yml:18-20` initdb | 신규 설치 경로 |
| `SchemaEnumConsistencyTest` | ①↔② ENUM 비교 |
| `measure_admin_filter_explain.sh:75` | 관리자 필터 측정 스크립트 |

Flyway는 이 파일을 그대로 **`V1__baseline.sql`로 캡처**해 쓸 수 있습니다([`24-semester2-plan.md:212`](../tasks/24-semester2-plan.md)에도 같은 방식이 위험 대응으로 적혀 있습니다). 다만 그러면 **"신규 설치는 initdb, 기존은 Flyway"** 라는 두 경로가 남으므로, 어느 쪽을 기준으로 삼을지 ㄱ을 고를 때 같이 정해야 합니다. 위 추정이 4~7h로 벌어진 이유입니다.

---

## 6. 이미 계획에 있던 항목입니다

[`24-semester2-plan.md:42`](../tasks/24-semester2-plan.md)에 **OP-04 (Flyway 도입, 베이스라인 잡기) 4h**가 2학기 Week 1에, 위험 대응(`:212`)까지 함께 적혀 있습니다. Week 1 마일스톤은 *"CI 동작, Flyway 베이스라인 확정"* 입니다.

**#115는 그 계획을 아직 하지 않아 생긴 결함입니다.** 그래서 "할까 말까"보다 **"2학기 Week 1에 할까, 지금 할까"를** 정하면 됩니다.

- 지금 할 이유: #4 CD가 두 번째로 할 일이고, 그보다 먼저 하는 것이 비용이 적습니다(§4). dev DB에서 실제로 문제가 있었습니다(§8-1에서 해결 확인. 다만 **적용된 것만 확인했고 누가 언제 했는지는 모릅니다**)
- 미룰 이유: 지금 문제가 있는 환경은 1대뿐이고, 이슈 §6의 수동 적용으로 바로 해결됩니다. 4~7h를 남은 일 넷에서 빼야 합니다

---

## 7. 추천: 채택됨

> 아래는 작성할 때의 **추천**이고, 2026-08-07 사용자 확인으로 **그대로 채택**했습니다. 확정한 내용과 조건은 §8에 있습니다.

**0단계 (무엇을 고르든 먼저) — ✅ 완료 확인 (2026-08-07)**: 이슈 §6의 수동 적용 3건입니다. §3-1 때문에 ㄱ을 고르면 **반드시 먼저** 해야 합니다.

```
mysql/migrations/2026-08-03-add-admin-list-indexes.sql
mysql/migrations/2026-08-03-add-sessions-last-active-at.sql
mysql/migrations/2026-08-07-consolidate-session-member-indexes.sql   # 반드시 마지막
```

dev DB를 실측한 결과 **3건 모두 이미 반영돼 있었습니다.** 검증 내역은 §8-1.

**추천: ㄱ(Flyway)을 #4 CD를 시작하기 직전에 합니다.** 이유는 셋입니다.

1. **순서** (§4) — CD를 붙이면 배포할 때마다 같은 문제가 생깁니다. 지금 넣는 편이 비용이 적습니다
2. **이미 계획된 항목** (§6) — OP-04를 앞당길 뿐 범위를 늘리지 않습니다
3. **비어 있는 부분을 채웁니다.** 백엔드 신입 채용에서 마이그레이션 도구 경험을 자주 보는데([[백엔드 포지션 지원]]), 지금은 없습니다

**ㄴ은 ㄱ 대신 하는 일이 아니라 별개의 일입니다** (§3). ㄱ을 넣어도 "손으로 바꾼 DB"는 알 수 없습니다. 다만 지금 그 문제가 있다는 근거가 없으므로 **정하지 않고 남겨 둡니다.**

**ㄷ만 하는 것은 추천하지 않습니다.** PR #102가 그렇게 실패했습니다. 마이그레이션 파일마다 *"Flyway가 없어 기존 인스턴스는 이 디렉터리가 담당한다"* 가 이미 적혀 있었는데도 빠뜨렸습니다. 문서가 없어서 생긴 문제가 아닙니다.

---

## 8. 결정 로그

- 2026-08-07: 문서 작성. [이슈 #115](https://github.com/Shadowfit/init/issues/115)의 ㄱ~ㄹ을 비교하고 **ㄱ(#4 CD 직전) 추천**.
- 2026-08-07: **✅ ㄱ(Flyway 도입 + baseline) 채택 확정** — 사용자 확인. §7 추천 그대로.
  - **착수 시점**: [#4 CD](../tasks/28-remaining-work-plan.md#4-cd--배포-문서-713h--59h) 직전. CD가 붙으면 "배포는 자동, 스키마 적용은 수동"이 되어 배포할 때마다 같은 문제가 생기므로(§4) 먼저 합니다
  - **선행 조건**: §7 0단계 수동 적용 3건이 **반드시 먼저**. baseline을 먼저 찍으면 미적용 2건을 영구히 건너뛰고 "적용됨"으로 기록합니다(§3-1)
  - **`schema.sql`은 유지**합니다(§5-3). 지우면 initdb·`SchemaEnumConsistencyTest`·관리자 필터 측정 스크립트 세 곳이 동작하지 않습니다. `V1__baseline.sql`로 캡처하는 방식을 쓰되, 신규 설치(initdb)와 기존(Flyway) 중 어느 쪽을 기준으로 삼을지는 **구현할 때 정합니다**
  - **ㄴ(드리프트 탐지)은 채택하지 않습니다.** 기각이 아니라 **별개의 일로 남겨 둡니다**(§3). ㄱ을 넣어도 "손으로 바꾼 DB"는 알 수 없지만, 지금 그 문제가 있다는 근거가 없습니다
  - **범위 밖**: OP-04를 앞당길 뿐 범위를 늘리지 않습니다(§6). 이 결정에 CD 자체나 드리프트 탐지 구현은 포함되지 않습니다
- 2026-08-07: **✅ 0단계(수동 적용 3건) 완료 확인** — 실측 결과 3건 모두 이미 반영. 상세는 §8-1. **이제 Flyway baseline을 적용할 수 있습니다.**

### 8-1. 0단계 검증 내역 (2026-08-07, 로컬 `shadowfit-mysql`)

`information_schema`로 최종 상태를 대조했습니다. **DDL을 새로 실행하지는 않았습니다.** 이 3건은 `IF NOT EXISTS`를 쓸 수 없어 두 번 실행하면 실패하므로(각 파일의 "멱등성" 주석) 상태부터 확인했고, 실행할 것이 없었습니다.

| 마이그레이션 | 기대 | 실측 |
|---|---|:--:|
| `add-sessions-last-active-at` | `exercise_sessions.last_active_at` | ✅ |
| `add-admin-list-indexes` | `idx_session_status_starttime` | ✅ |
| ″ | `idx_users_created_at` | ✅ |
| `consolidate-session-member-indexes` | `idx_session_member_status_start` 추가 | ✅ |
| ″ | `idx_session_starttime_member` 추가 | ✅ |
| ″ | 옛 `idx_session_member_starttime` 제거 | ✅ 없음 |
| ″ | 옛 `idx_session_member_status` 제거 | ✅ 없음 |

`exercise_sessions` 보조 인덱스 최종 구성 = `exercise_id`(FK) · `member_exercise_status_start` · `member_status_start` · `starttime_member` · `status_starttime` — §5-3의 목표 상태와 일치합니다.

**§2에서 실패하던 UPDATE도 직접 실행해 확인했습니다.**

```sql
UPDATE exercise_sessions SET last_active_at = NOW() WHERE id = -1;   -- affected 0, 에러 없음
```

`Unknown column`이 나지 않습니다. #115에서 **발견한 문제는 해결됐습니다.**

> 🔶 **여전히 미검증**: §2의 단서는 그대로 남습니다. 확인한 것은 *"이 문장이 파싱·실행된다"* 까지이고, **앱을 띄워 실제 요청으로 확인한 것은 아닙니다.**

> **누가 언제 적용했는지는 모릅니다.** `users`의 `CREATE_TIME`이 2026-08-07 15:41, `exercise_sessions`가 16:32로 마이그레이션 순서와 맞지만, `CREATE_TIME`은 `ALTER`로도 갱신되므로 근거로는 약합니다. **Flyway를 썼다면 `flyway_schema_history` 한 줄로 알 수 있었을 것입니다.** 이번 확인으로 ㄱ이 필요한 이유가 하나 더 분명해졌습니다.
