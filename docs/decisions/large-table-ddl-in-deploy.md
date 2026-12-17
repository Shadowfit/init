# 큰 테이블 DDL 과 배포 — 부팅 중 Flyway · 5분 헬스 대기 · 자동 롤백이 맞물리는 곳

작성일: 2026-12-17
상태: **✅ 가드 적용(검사 오류 규칙 + Flyway 락 대기 10초) · 실측 완료(로컬)**. 값 두 개(§6)는 2026-12-17 사용자 확정.
연관: [`online-ddl-vs-blocking-alter.md`](./online-ddl-vs-blocking-alter.md)(도구 비교 실측 — 차단 ALTER 69초 vs pt-osc 113초·컷오버 30~364ms),
`.github/scripts/migration_risk_check.py`, `infra/host/deploy.sh`, 원시 결과 [`../../loadtest/results/ddl-in-deploy-2026-12-17/`](../../loadtest/results/ddl-in-deploy-2026-12-17/README.md)

---

## 0. 무엇이 비어 있었나

`online-ddl-vs-blocking-alter.md` 는 «큰 ALTER 를 어떤 도구로 거나» 를 쟀고, `migration_risk_check.py` 는 위험한 문장에 **경고**를 띄웠다.
비어 있던 것은 그 DDL 이 **우리 배포 경로 안에서** 돌 때다.

```
deploy.sh rollout:  새 이미지 up → 백엔드 부팅 → Flyway migrate(부팅 안) → healthy 까지 최대 300초 → 스모크
                    300초를 넘기면 → 직전 태그로 롤백(백엔드 컨테이너 교체)
```

MySQL DDL 은 트랜잭션으로 되돌아가지 않는다. 그래서 오래 걸리는 DDL 이 배포에 실리면:

1. 300초가 지나 배포가 롤백된다 — 백엔드 컨테이너가 내려가며 Flyway 의 연결이 끊긴다.
2. **서버는 그 DDL 을 계속한다**(§1 E4·E6). 롤백된 옛 코드 아래에서 스키마가 바뀐다.
3. Flyway 기록(`flyway_schema_history`)은 남지 않는다 — 기록은 DDL 이 끝난 뒤 같은 연결로 쓰는데 그 연결이 없다.
4. 다음 배포는 같은 마이그레이션을 다시 하고 «Duplicate column» 등으로 부팅이 실패한다 → 또 롤백. 손으로 고칠 때까지 배포가 막힌다.

행이 0 인 지금은 아무 DDL 이나 1초 안에 끝나 안 보인다. pose_data 가 1억 행 규모(설계 추정, 월 단위)로 가면 드러난다.

## 1. 실측 (2026-12-17, 로컬)

무대: MySQL **8.0.46**(운영과 같은 이미지), `innodb_buffer_pool_size=256M`(운영과 같음), 운영 `SHOW CREATE TABLE pose_data` 그대로(월 파티션 5개·
유니크 키·보조 인덱스), **200만 행 / 1,493MiB**(버퍼풀의 약 6배). Windows Docker Desktop 이라 **절대 시간은 하드웨어 종속** — 비교와 «되나/안 되나» 만 인용한다.

| # | 무엇을 | 결과 |
|---|---|---|
| E1 | 열 추가 — ALGORITHM 없이 / `ALGORITHM=INSTANT` | 4.72초 / 1.97초. 둘 다 INSTANT 로 됐다(행 수와 무관한 메타데이터 변경). 파티션 표에서도 된다 |
| E2 | 인덱스 추가 — `INSTANT` / `INPLACE, LOCK=NONE` | **0.02초에 거절**(ERROR 1845) / **107.86초** |
| E3 | 열 타입 변경 — `INSTANT` / `INPLACE` | 둘 다 **0.01초에 거절**(ERROR 1846 «Need to rebuild the table»). 이 변경은 COPY 만 된다 |
| E4 | COPY ALTER 를 걸고 3초 뒤 클라이언트를 `kill -9` | 서버는 **계속했다** — 끊긴 지 **1,345초(22분) 뒤에도** «copy to tmp table». 배포의 헬스 대기 300초를 4배 넘겨서도 돌고 있었다(끝까지는 기다리지 않았다) |
| E5 | 긴 트랜잭션이 표를 쥔 동안 INSTANT 열 추가 → 그 뒤에 단순 조회 | 기본값(1년): 조회가 **18.54초** 멈췄다(DDL 이 기다린 만큼). `lock_wait_timeout=3`: DDL 이 3.02초에 ERROR 1205 로 포기, 조회는 **2.01초** |
| E6 | E5 처럼 MDL 을 기다리는 DDL 의 클라이언트를 `kill -9` | 서버에 «Waiting for table metadata lock» 으로 **남았고**, 락이 풀리자 **열이 실제로 추가됐다** |

읽는 법:

- **E2·E3 가 이 문서의 열쇠다.** `ALGORITHM=INSTANT` 를 적어 두면, INSTANT 로 못 하는 변경은 **아무것도 바꾸지 않고 즉시 실패**한다. 배포는 몇 초 만에 실패·롤백되고
  옛 코드와 옛 스키마가 그대로 맞는다. 적지 않으면 MySQL 이 조용히 INPLACE/COPY 를 골라 몇 분~몇십 분을 돈다.
- **E4·E6 은 §0 의 2번을 실측으로 바꾼다.** 끊긴 클라이언트의 DDL 은 사라지지 않는다 — COPY 든, MDL 을 기다리던 INSTANT 든.
- **E5 는 INSTANT 도 공짜가 아니라는 것.** INSTANT 는 데이터는 안 건드리지만 시작·끝에 배타 MDL 이 필요하다. 그걸 기다리는 동안 그 표의 **다른 조회가 전부 뒤에 줄을 선다.**
  기다림의 상한(`lock_wait_timeout`)이 곧 «뒤에 선 조회가 멈출 수 있는 최대 시간» 이다.

## 2. 규칙 — 배포에 싣는 큰 테이블 DDL 은 INSTANT 만

`migration_risk_check.py` 의 두 규칙을 **경고에서 오류(PR 차단)로** 올렸다. 큰 테이블 = `BIG_TABLES`(pose_data·exercise_sessions·exercise_session_sets·
session_feedback_logs·outbox_events — 사용에 비례해 행이 는다).

| 규칙 | 걸리는 것 | 이유 |
|---|---|---|
| `big-table-not-instant` | `ALTER TABLE <큰 표>` · `CREATE INDEX … ON <큰 표>` · 문자열 속 `ALTER TABLE <큰 표>`(PREPARE 용) 에 `ALGORITHM=INSTANT` 가 없다 | E2·E3·E4 |
| `big-table-dml` | 큰 표를 바꾸는 `UPDATE`·`DELETE`·`INSERT … SELECT` | V6·V9 의 모양. 행 수만큼 걸리고 부팅 중 Flyway 가 그동안 붙잡는다 |

넘기려면 문장 위에 `-- migration-check: ok <이유>` — **오류는 이유가 있어야** 조용해진다(`ok` 만 적으면 여전히 오류). 이미 main 에 있는 파일(V5~V43)은 PR 비교 대상이 아니라 영향이 없다.
`--all` 로 돌리면 옛 파일 34곳이 경고로 보인다 — V6(유니크 키 추가)·V9(pose_data 전체 UPDATE)·V28(MODIFY) 이 지금 운영 규모였다면 각각 §0 의 사고였다.

## 3. Flyway 연결의 락 대기 상한 — 10초

`application.yml` `spring.flyway.init-sqls: SET SESSION lock_wait_timeout = 10`. 앱 연결에는 걸지 않는다(Flyway 연결만).

- 운영에서 표를 오래 쥐는 것: 새벽 `mysqldump --single-transaction`(덤프하는 동안 표마다 MDL), 손으로 연 세션.
- 10초 안에 락을 못 잡으면 마이그레이션이 실패하고 아무것도 안 바뀐다(E5) → 배포 롤백 → 다시 배포하면 된다.
- 끊긴 뒤 서버에 남은 DDL(E6)도 최대 10초 뒤 스스로 포기한다 — 기본값이면 락이 풀리는 순간(몇 시간 뒤일 수도) 롤백된 옛 코드 아래에서 적용된다.
- 시험: `FlywayLockWaitTimeoutConfigTest` 가 운영 yml 을 직접 읽어 1~60초인지 본다(시험 리소스의 같은 이름 파일이 운영 파일을 가려 스프링 컨텍스트로는 못 본다).

## 4. INSTANT 로 안 되는 변경은 — 배포 밖에서 먼저, 마이그레이션은 조건부로

인덱스 추가(E2)·타입 변경(E3)·파티션 재구성은 INSTANT 가 없다. 순서:

1. **운영에 손으로 먼저 건다** — 트래픽이 적은 시간에, SSM 으로 호스트에서.
   ```bash
   docker exec -i shadowfit-mysql sh -c 'mysql -u root -p"$MYSQL_ROOT_PASSWORD" shadowfit' <<'SQL'
   SET SESSION lock_wait_timeout = 5;
   ALTER TABLE pose_data ADD INDEX ix_x (rep_number), ALGORITHM=INPLACE, LOCK=NONE;   -- 인덱스: 쓰기를 막지 않는다(E2 108초)
   SQL
   ```
   타입 변경·파티션 재구성처럼 INPLACE 도 안 되는 것은 pt-osc(`online-ddl-vs-blocking-alter.md` — 컷오버 30~364ms, 시간 1.64배, binlog 가 그만큼 는다).
2. **마이그레이션은 «이미 됐으면 건너뛰는» 조건부로** 쓴다. 운영에서는 건너뛰고(1초 미만), dev·시험·새 환경에서는 실제로 돈다.
   ```sql
   -- migration-check: ok 운영에는 2026-12-20 손으로 먼저 걸었다(large-table-ddl-in-deploy.md §4). 여기선 없을 때만 만든다
   SET @ddl = IF((SELECT COUNT(*) FROM information_schema.statistics
                   WHERE table_schema = DATABASE() AND table_name = 'pose_data' AND index_name = 'ix_x') = 0,
                 'ALTER TABLE pose_data ADD INDEX ix_x (rep_number), ALGORITHM=INPLACE, LOCK=NONE',
                 'DO 0');
   PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
   ```
   검사는 문자열 속 ALTER 도 본다 — 이유 주석이 없으면 막힌다.
   로컬 8.0.46 에서 이 틀을 두 번 돌려 확인했다 — 1회차는 인덱스를 만들고, 2회차는 `DO 0` 으로 건너뛴다. Flyway 를 거쳐 돌려 보지는 않았다.
3. **큰 DML** 은 마이그레이션에 넣지 않는다. PK 범위로 나눈 배치(예: 1만 행씩, 사이에 잠깐 쉼)를 배포 밖에서 돌린다.

열 삭제·이름 변경은 기존 경고 규칙(drop·rename)대로 «안 쓰게 한 배포 다음에» — 롤백된 옛 코드가 새 스키마에서도 돌아야 한다(expand → contract).

## 5. 검토했지만 안 한 것

- **Flyway 를 부팅에서 떼어 deploy.sh 의 별도 단계로** — 마이그레이션이 헬스 대기 밖에서 돌게 된다. 그러나 INSTANT 만 싣는 규칙이면 부팅 마이그레이션은 초 단위이고,
  긴 DDL 은 §4 로 애초에 배포 밖에 있다. 부팅 순서·롤백 경로를 바꾸는 비용에 비해 얻는 게 작아 보류. 배포에 긴 마이그레이션을 실어야 하는 날이 오면 다시 연다.
- **gh-ost** — 파티션 표 지원 여부가 여전히 미검증(`online-ddl-vs-blocking-alter.md` §9-1).
- **운영 실측** — 운영 DB 는 비어 있어 의미가 없다. 로컬 200만 행으로 메커니즘(되나/안 되나·끊겨도 도나)만 확인했다.

## 6. 확정한 값 (2026-12-17 사용자 확정, 처음엔 Claude 선택)

- [x] `lock_wait_timeout = 10`초 — 짧은 조회는 끝날 만큼 길고, 뒤에 줄 선 조회가 견딜 만큼 짧다.
- [x] 큰 테이블 규칙을 경고가 아니라 **오류**로 — 경고는 PR 화면의 노란 줄이라 지나치기 쉽고, 이유 한 줄이면 넘어가므로 막는 비용이 작다.

## 결정 로그

- 2026-12-17: DBA 측면 분석(«풀기 어려운 문제» 1번)에서 착수. 로컬 200만 행 실측 E1~E6, 검사 규칙 2개를 오류로, Flyway 락 대기 10초 적용.
