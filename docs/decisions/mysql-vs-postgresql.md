# MySQL vs PostgreSQL: 이 프로젝트에서 무엇이 결정하는가

작성일: 2026-08-11
상태: **분석/추천** — 새로 확정한 것 없음. 현행(MySQL) 유지가 권고이고, 그 근거를 «이미 만든 측정 자료»가 아니라 «지금 조건»으로 다시 정리합니다 ([[feedback_user_decides_not_claude]])
대상: "왜 MySQL이냐"에 답해야 할 때 — 면접, 포트폴리오 한 장, 앞으로 같은 질문이 다시 나왔을 때
관련 문서: [`./db-portfolio-roadmap.md §11-1`](./db-portfolio-roadmap.md)(이 문서로 이관), [`./project-destination-and-exit-criteria.md`](./project-destination-and-exit-criteria.md) E4, [`../portfolio/realmysql-experiments.md`](../portfolio/realmysql-experiments.md)

---

## 0. 이 문서를 쓴 이유

기존 §11-1(2026-07-05)은 **"엔진 우위 주장 3개가 전부 과장이었다"** 까지만 적었습니다.
그래서 남은 답이 *"이미 MySQL로 재놨으니까"* 였는데, 이건 **면접에서 한 번 더 물으면 답하기 어렵습니다**.
"자산이 없었으면 뭘 고르셨겠어요?"에 답이 없기 때문입니다.

이 문서에서는 **그 이유를 빼고** 다시 정리합니다. 결론은 바뀌지 않지만 **근거가 바뀝니다.**

---

## 1. 결론 4줄

1. **기술적으로는 무승부에 가깝습니다.** 이 워크로드가 MySQL에 특별히 맞는 것은 아닙니다.
2. **greenfield였다면 PostgreSQL을 골랐을 것입니다.** 관측·PITR·VACUUM에서 재 볼 것이 더 많습니다.
3. **지금 이 조건(운영자 1명 · 마감 · 이미 동작하는 시연)에서는 MySQL이 맞습니다.**
4. **MySQL을 지지하는 근거는 둘뿐입니다. 전환 비용과 운영 여력.** "현업에서 많이 써서"는 아닙니다.

---

## 2. 엔진 우위 주장 3개: 모두 과장이었습니다 (§11-1에서 이관)

| 과장했던 주장 | 반증 |
|---|---|
| InnoDB 클러스터드 인덱스가 시계열 append에 유리 | 절반만 맞음. `pose_data.id` AUTO_INCREMENT(단조 PK)로 InnoDB에서 생기는 문제를 피한 것뿐입니다. PostgreSQL 힙 테이블은 PK 값과 무관하게 자연 append라 처음부터 이 문제가 없습니다 → 무승부 |
| 파티션 `DROP` TTL 패턴이 MySQL에 맞음 | 자체 실측([`realmysql-experiments.md:116`](../portfolio/realmysql-experiments.md))이 이미 아님을 확인 — `session_id=` 조회는 pruning 이득 **0**. 파티셔닝의 장점은 보존정책(`DROP PARTITION` O(1))인데 PG 선언적 파티셔닝의 `DETACH`+`DROP`도 동일하게 O(1) |
| JSON 오프페이지 회피(projection −98.7%, [조건](../portfolio/realmysql-experiments.md#projection-98-7))가 MySQL 강점 | (정정 #822: 2.3KB JSON은 off-page로 나가지 않고 행 안에 저장됩니다 — «off-page 회피»라는 설명 자체가 틀렸습니다.) JSON을 결과에서 빼 앱으로 보내지 않는 것은 어떤 RDBMS·ORM에서나 되는 일반 원리이고 엔진의 차별점이 아닙니다(JSON이 행 안에 있으면 행 페이지를 읽을 때 그 바이트도 함께 읽힙니다 — projection이 줄이는 것은 페이지 읽기가 아니라 결과로 꺼내 전송하는 작업입니다)(InnoDB off-page와 PostgreSQL **TOAST**도 원리상 동일)<br>(그 −98.7%도 **precompute·폴백 경로 한정**이고 3컬럼 시절 값이다) |

**면접에서 엔진 자체의 기술적 필연성을 주장하지 않습니다.**

---

## 3. 흔히 쓰는 분류표를 이 프로젝트에 적용하면

> *"읽기위주 + 단순스키마 + CDC필요 = MySQL / 복잡한 도메인 + JSON + 분석쿼리 = PostgreSQL"*

틀린 표는 아니지만 **6칸의 근거 수준이 서로 다르고, 이 프로젝트는 어느 칸에도 뚜렷하게 해당하지 않습니다.**

| 칸 | 평가 | 내용 |
|---|---|---|
| 읽기위주 = MySQL | **거의 옛말** | MyISAM 시절의 이야기. 자세히 물으면 근거를 대기 어려움 |
| 단순스키마 = MySQL | **방향이 반대** | MySQL의 장점이 아니라 **PG 장점이 꼭 필요하지 않은 조건**입니다 |
| CDC = MySQL | **셋 중 근거가 가장 확실** | binlog가 서버 단위 순서 로그라 잘 지원됩니다. PG logical decoding은 replication slot이 밀리면 WAL이 쌓입니다 |
| JSON = PG | 참 | `jsonb` + GIN. MySQL은 generated column 또는 multi-valued index 우회 |
| 분석쿼리 = PG | 참 | 병렬 쿼리 · partial/expression 인덱스 · BRIN · hash join 성숙도 |
| 복잡한 도메인 = PG | 참 | 타입 시스템 · exclusion constraint · **트랜잭셔널 DDL** |

**PG 쪽 세 칸은 이름만 해당하고 실제로는 거의 쓰지 않습니다:**

- **JSON 칸** — 코드베이스 전체에 JSON path 질의가 **0건**(`JSON_EXTRACT`/`JSON_TABLE`/`->>` 없음, 2026-08-11 확인).
  `joint_coordinates`는 통째 저장·통째 조회이고, projection −98.7%([조건](../portfolio/realmysql-experiments.md#projection-98-7))는 **아예 읽지 않아서** 얻은 효과입니다.
  즉 이 프로젝트의 JSON 컬럼은 구조화 데이터가 아니라 사실상 **BLOB**이라 jsonb/GIN의 장점을 쓸 곳이 없습니다.
- **분석쿼리 칸** — 실제 집계는 [`SessionFeedbackLogRepository.java:30`](../../backend/src/main/java/com/shadowfit/repository/exercise/SessionFeedbackLogRepository.java) ·
  [`PoseDataRepository.java:58`](../../backend/src/main/java/com/shadowfit/repository/exercise/PoseDataRepository.java)처럼
  `session_id =`로 좁힌 뒤 `COUNT`/`AVG` + `GROUP BY`입니다. 윈도우 함수도 재귀 CTE도 넓은 스캔도 없습니다.
- **CDC 칸** — 현재 **0**. outbox까지만 갔고 Debezium은
  [`outbox-reliable-messaging.md:125`](./outbox-reliable-messaging.md)에서 «outbox가 공급하는 하류»로 언급만 돼 있습니다.
  ⚠️ 다만 **앞으로 해당할 수 있는 유일한 칸**입니다. E3의 복제를 실제로 측정하면 binlog 덕분에 실습이 쉬워집니다.

---

## 4. 이 프로젝트의 워크로드: 쓰기 중심

엔드포인트 수는 거의 반반(GET 13 / 쓰기 18)이지만 **엔드포인트 수로 판단하면 안 됩니다.**

| | 사실 | 근거 |
|---|---|---|
| 볼륨 | `pose_data`는 **프레임당 1행**, rep당 5~30행 | [`pose-ingest-downsampling.md:30`](./pose-ingest-downsampling.md) |
| 읽기 | 그걸 읽는 건 리포트 조회 **세션당 1회**, `GROUP BY` 집계 한 번 | 위 리포지터리 |
| 실측 병목 | **DB INSERT** (batch로 throughput +99%, [조건](./load-test-strategy.md#batch-insert-99)) | `realmysql-experiments` ②a |
| 핫 행 | `exercise_sessions`가 rep마다 `totalReps`·`avgSyncRate`·`version`·`lastActiveAt` 갱신 | [`Session.java`](../../backend/src/main/java/com/shadowfit/model/exercise/Session.java) |

> **가장 많이 쓴 데이터가 가장 적게 읽힙니다.** 이 제품의 가장 큰 특징입니다.

사용자가 보는 화면은 전부 읽기(리포트·캘린더·주간요약)라 **UX는 읽기 중심, 부하는 쓰기 중심**으로 나뉩니다.

**정리하면** PG가 나은 점(옵티마이저·인덱스 표현력)은 **작은 테이블**에서 효과가 있고,
MySQL이 나은 점(핫 UPDATE·vacuum 없음)은 **큰 테이블·실제 병목**에서 효과가 있습니다.

---

## 5. 파트별 판정

| 파트 | 유리 | 크기 | 왜 |
|---|---|:--:|---|
| 세션 행 반복 UPDATE | **MySQL** | 큼 | InnoDB in-place vs PG 새 튜플. HOT update가 완화하지만 **fillfactor 여유가 있어야 되고 기본값은 100(여유 0)**이라 튜닝해야 비슷해집니다. 세션 종료 시 `status` 변경은 인덱스 컬럼(`idx_session_member_status_start`)이라 HOT이 적용되지 않습니다 |
| 커넥션 모델 | **MySQL** | 큼 | PG는 커넥션이 늘면 PgBouncer가 사실상 필수 |
| 조회의 예측 가능성 | **MySQL** | 중 | PG index-only scan은 visibility map 의존 → **쓰기 잦은 테이블에서 같은 쿼리가 시점 따라 다릅니다.** MySQL은 느릴 때도 얼마나 느릴지 예측할 수 있습니다 |
| binlog | **MySQL** | 중 | 복제·PITR·CDC·`gh-ost`가 모두 하나의 로그를 씁니다. 배우고 관리할 것도 하나 |
| `pose_data` 대량 append | 무승부 | — | 양쪽 다 쓰기 증폭이 있고 방식만 다름(doublewrite vs full_page_writes) |
| 파티션 TTL `DROP` | 무승부 | — | §2 참조 |
| outbox 폴링 | 무승부 | 작음 | `FOR UPDATE SKIP LOCKED` 양쪽 다 있음 |
| 실행계획 관측 | **PostgreSQL** | 큼 | `EXPLAIN (ANALYZE, BUFFERS)`가 추정 대 실제·페이지 히트를 한 번에. MySQL은 `Handler_*`·`innodb_buffer_pool_reads`를 **모아서 직접 계산**해야 합니다 |
| 인덱스 표현력 | **PostgreSQL** | 큼 | partial · expression · `INCLUDE` 커버링 · **BRIN**(1억 행 시계열 컬럼에 쓰면 인덱스가 GB→KB). 대안 없음 |
| 백업 / PITR | **PostgreSQL** | 큼 | `pg_basebackup` + WAL 아카이빙이 **내장돼 있고 잘 지원됩니다**. MySQL은 XtraBackup(서드파티) 또는 `mysqldump`(느림) |
| 스키마 마이그레이션 | **PostgreSQL** | 중 | `CREATE INDEX CONCURRENTLY` 내장, `ADD COLUMN` 기본값이 메타데이터 연산, **트랜잭셔널 DDL** |
| 파티션 전환 DDL | **MySQL** | 중 | PG에는 `ALTER TABLE ... PARTITION BY`가 **없습니다.** 96분([조건](../portfolio/realmysql-experiments.md#drop-partition-625x))짜리 그 변환이 «직접 만든 이전 절차»가 됩니다 |
| 메모리 사용량(idle) | **PostgreSQL** | 중 | MySQL 8은 `performance_schema` 때문에 아무 일을 하지 않아도 메모리를 많이 씁니다. PG의 커넥션당 프로세스 약점은 풀 5~9에서는 문제가 되지 않습니다 |
| 배포·비용 생태계 | **PostgreSQL** | **큼** | Neon·Supabase 등 무료/서버리스 티어. **DB를 서버 밖으로 옮기는 저렴한 방법** |

---

## 6. 각각을 고를 때 포기하는 것

### MySQL을 택하면

| 항목 | 포기하는 것 |
|---|---|
| **백엔드(쓰기·동시성)** | **사실상 없음** — 병목이 INSERT와 핫 행 UPDATE인데 둘 다 MySQL이 불리하지 않습니다 |
| **DBA** | 내장 PITR · `EXPLAIN (ANALYZE, BUFFERS)` · 트랜잭셔널 DDL · 인덱스 표현력(BRIN 등) · VACUUM/bloat 경험 |
| **프로덕트** | 서버리스 무료 티어(→ DB를 서버 밖으로 저렴하게 옮길 수 없음) · `jsonb`+GIN(앞으로도 쓸 수 없음) · `pgvector` |

트랜잭셔널 DDL 포기의 **예가 저장소에 있습니다.** [`2026-08-07-consolidate-session-member-indexes.sql:84-87`](../../mysql/migrations/2026-08-07-consolidate-session-member-indexes.sql)의 직접 쓴 롤백 블록이 바로 그 비용입니다.

### PostgreSQL을 택하면

| 항목 | 포기하는 것 |
|---|---|
| **백엔드(쓰기·동시성)** | **대부분 여기에 있음** — 핫 행을 제자리에서 고치는 UPDATE · autovacuum을 관리하지 않아도 되는 점 · 일정한 조회 속도 · PgBouncer가 필요 없는 점 · XID wraparound를 신경 쓰지 않아도 되는 점 |
| **DDL·파티션** | `ALTER TABLE ... PARTITION BY` 부재 → 비교 대상이 DB 기능이 아니라 직접 만든 코드가 됩니다. ACCESS EXCLUSIVE 락이 긴 조회를 기다리면 뒤의 요청을 모두 막아 `lock_timeout`+재시도가 꼭 필요합니다 |
| **운영·생태계** | `mysqld-exporter` → `postgres_exporter` 대시보드 재작성 · `pt-osc`/`gh-ost` 대신 `pgroll`/`pg_repack`(자료 양이 다름) · 막혔을 때 물어볼 사람 |
| **프로덕트** | **거의 없음. 오히려 얻는 쪽** |

⚠️ `pose_data`는 TTL이 `DROP PARTITION`이라 **vacuum과 무관**합니다. PG의 vacuum 부담은 세션 테이블 쪽에 집중됩니다.

### 두 목록의 성격이 다릅니다

| | 비용의 성격 |
|---|---|
| MySQL의 포기 | 대부분 **한 번만 하면 됨** — XtraBackup 연결, 롤백 스크립트, 카운터 계산 쿼리 |
| PostgreSQL의 포기 | 대부분 **계속 관리해야 함** — autovacuum·fillfactor·락 큐·슬롯을 계속 봐야 함 |

**운영자가 1명이고 마감이 있으면 계속 관리해야 하는 쪽의 부담이 더 큽니다.** 운영자가 여럿이거나 오래 운영할 제품이면 반대입니다.

---

## 7. 판단 기준 넷

| 기준 | 묻는 것 | 나은 쪽 |
|---|---|---|
| 포트폴리오/DBA | 뭘 배우고 보여주나 | **PostgreSQL** |
| 프로덕트 | 배포·비용·메모리·백업 | **PostgreSQL** (매니지드 전제) |
| 운영 여력 | 1인이 유지 가능한가 | **MySQL** — 단 매니지드를 쓰면 차이가 많이 줄어듦 |
| 전환 비용 | 지금 바꾸면 뭘 잃나 | **MySQL** (압도적) |

🔴 **주의**: 프로덕트 기준에서 PG가 나은 것은 «DB를 매니지드로 옮긴다»는 조건에서인데,
**그렇게 옮기면 운영 여력에서 MySQL을 지지하던 근거(적은 관리·적은 구성 요소)도 함께 사라집니다.**
워크로드 성질에서 오는 것(핫 UPDATE·index-only scan이 조건에 따라 달라지는 점)만 남습니다.

> 그래서 **실제로 정할 것은 «MySQL이냐 PG냐»가 아니라 «DB를 서버 밖으로 옮길 것이냐»입니다.**

**그리고 지금 MySQL을 권하는 이유는 결국 하나 — 전환 비용.**
남은 일이 «측정이 아니라 정리»([`project-destination-and-exit-criteria.md §5`](./project-destination-and-exit-criteria.md))인데,
엔진 교체는 E2(모든 수치가 조건·근거를 갖는다)를 처음부터 다시 해야 하는 일입니다.
**"더 나은 엔진을 안 골랐다"가 아니라 "지금 바꿀 이유가 없다"가 맞습니다.**

---

## 8. 기업이 MySQL을 쓰는 이유: 그리고 이 중 몇 개가 해당하나

⚠️ 아래는 검색으로 확인한 것이 아니라 **일반적으로 알려진 배경**입니다.

| 기업의 이유 | 이 프로젝트 |
|---|---|
| **경로 의존** — LAMP 시대의 기본값이었고, 결정하는 사람들이 익숙함 | ❌ 신규 프로젝트 |
| **사람을 구할 수 있다** — 장애 때 아는 사람이 있는가 | ✅ 막혔을 때 답을 찾을 수 있는가 |
| **복제가 쉽고 스케일 패턴이 정형화** — read replica, 샤딩 문화(Vitess) | ❌ 복제하지 않음 |
| **Aurora MySQL** — 복제·페일오버·백업이 사실상 해결 | ❌ 쓰지 않음 |
| **대규모 운영 사고가 적다** — VACUUM 없음, 커넥션 가벼움 | ✅ 1인 운영이라 그대로 해당 |
| **워크로드가 생각보다 단순** — 분석은 어차피 DW(BigQuery 등)에서 처리 | ❌ DW 없음 |
| **검증된 대규모 도구** — pt-toolkit · gh-ost · Vitess · Orchestrator | 🔶 pt-osc는 실제로 씀 |

**기업이 MySQL을 쓰는 이유 대부분은 «규모»에서 오는데 이 프로젝트는 그런 규모가 아닙니다.**
→ **"현업에서 많이 쓰니까요"는 답이 되지 않습니다.**

### 반대 흐름

신규 채택은 PostgreSQL로 기울고 있습니다(개발자 설문 기준 PG가 앞선 지 몇 년 됐습니다. 단 그건 «사용률»이지 «기업 프로덕션 점유»가 아닙니다).
대략 **레거시·대형은 MySQL, 신규·스타트업은 PG**. 국내는 MySQL이 더 강하게 남아 있다고 보는데
**이건 채용 공고를 보고 느낀 것이지 실측이 아닙니다**([[user_career_target]]).

그리고 **둘은 서로 비슷해지고 있습니다.** MySQL 8이 CTE·윈도우 함수·CHECK 제약·INSTANT DDL을 받으면서
2010년대 초반의 «MySQL은 장난감»이라는 말은 지금 맞지 않습니다.

---

## 9. 면접 답변 (E4 대상)

### Q. 왜 MySQL 인가요?

> "이 프로젝트는 쓰기가 중심입니다. `pose_data`가 프레임당 1행이고 실측 병목도 INSERT였습니다.
> 세션 행이 rep마다 갱신되는 핫 행이라 MVCC 튜플 증식이 부담이고, 운영자가 저 혼자라
> autovacuum·fillfactor를 상시 관리하는 비용이 큽니다.
> 그리고 조회가 잦으면서 쓰기도 잦은 테이블이라 PG의 index-only scan은 visibility map 때문에
> 시점에 따라 성능이 달라지는데, MySQL은 느릴 때도 얼마나 느릴지 예측할 수 있습니다."

### Q. 요즘 PostgreSQL이 낫다던데요?

> "**PG가 나은 부분이 더 많은 것은 맞습니다.** 관측·PITR·인덱스 표현력에서 확실히 낫습니다.
> 다만 제 워크로드는 거기에 해당하지 않습니다. greenfield였으면 PG를 골랐을 거고, 그 경우
> 핫 UPDATE와 커넥션에서 손해를 봤을 겁니다. 지금 안 바꾸는 이유는 엔진 우열이 아니라
> 이미 잰 수치가 모두 InnoDB 조건이라 다시 재야 하는 비용 때문입니다."

### Q. 저 분류표(읽기=MySQL, JSON=PG)는요?

> "적용해 봤는데 어느 칸에도 해당하지 않았습니다. JSON은 쓰지만 **안을 질의하지 않아서** — 코드에 JSON path 질의가 0건이고,
> projection 최적화도 아예 읽지 않아서 얻은 효과였습니다. 집계도 세션 단위라 옵티마이저 차이가 드러나지 않습니다."

🔴 **저 분류표를 그대로 인용하지 않습니다.** "읽기위주=MySQL"에서 "왜요?"라고 물으면 답하기 어렵습니다.

---

## 10. 미결정

- [ ] **E3의 복제를 측정할 것인가** — 측정하면 §3의 CDC 칸에 처음으로 실제 내용이 생깁니다
- [ ] **DB를 서버 밖 매니지드로 옮길 것인가** — §7에서 말한 실제 선택. 옮기기로 하면 엔진도 다시 검토할 수 있습니다
- [ ] 이 문서를 [`../portfolio/one-pager.md`](../portfolio/one-pager.md)에서 링크할지

---

## 결정 로그

- 2026-07-05: §11-1(`db-portfolio-roadmap.md`)에 초판. 엔진 우위 주장 3개가 과장임을 확인.
- 2026-08-11: 별도 문서로 분리·확장. **새 결정 없음** — 현행 MySQL 유지가 그대로 권고이고,
  근거만 «이미 재놨으니까»에서 «전환 비용 + 운영 여력»으로 바꿨습니다.
  §11-1은 이 문서로 가는 링크로 줄임.
