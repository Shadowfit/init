# 큰 테이블 DDL과 배포: 부팅 중 Flyway · 5분 헬스 대기 · 자동 롤백이 겹칠 때

작성일: 2026-12-17
상태: **✅ 적용(검사 오류 규칙 + Flyway 락 대기 10초) · 로컬 측정 완료**. 값 두 개(§6)는 2026-12-17 사용자 확정.
관련 문서: [`online-ddl-vs-blocking-alter.md`](./online-ddl-vs-blocking-alter.md)(도구 비교 측정. 차단 ALTER 69초 vs pt-osc 113초·컷오버 30~364ms),
`.github/scripts/migration_risk_check.py`, `infra/host/deploy.sh`, 원시 결과 [`../../loadtest/results/ddl-in-deploy-2026-12-17/`](../../loadtest/results/ddl-in-deploy-2026-12-17/README.md)

---

## 0. 문제

`online-ddl-vs-blocking-alter.md`에서는 «큰 ALTER를 어떤 도구로 실행할까»를 측정했고, `migration_risk_check.py`는 위험한 문장에 **경고**를 띄웠습니다.
하지만 그 DDL이 **우리 배포 과정에서** 실행될 때 어떻게 되는지는 확인하지 않았습니다.

```
deploy.sh rollout:  새 이미지 up → 백엔드 부팅 → Flyway migrate(부팅 안) → healthy 까지 최대 300초 → 스모크
                    300초를 넘기면 → 직전 태그로 롤백(백엔드 컨테이너 교체)
```

MySQL DDL은 트랜잭션으로 되돌릴 수 없습니다. 그래서 오래 걸리는 DDL을 배포에 넣으면 다음과 같이 됩니다.

1. 300초가 지나 배포가 롤백됩니다. 백엔드 컨테이너가 내려가면서 Flyway의 연결이 끊깁니다.
2. **서버는 그 DDL을 계속 실행합니다**(§1 E4·E6). 롤백된 옛 코드가 도는 동안 스키마가 바뀝니다.
3. Flyway 기록(`flyway_schema_history`)이 남지 않습니다. DDL이 끝난 뒤 같은 연결로 기록하는데 그 연결이 없기 때문입니다.
4. 다음 배포에서 같은 마이그레이션을 다시 실행해 «Duplicate column» 등으로 부팅이 실패하고 또 롤백됩니다. 손으로 고칠 때까지 배포할 수 없습니다.

행이 0인 지금은 어떤 DDL이든 1초 안에 끝나 드러나지 않습니다. pose_data가 1억 행 규모(설계 추정, 월 단위)가 되면 드러납니다.

## 1. 실측 (2026-12-17, 로컬)

환경: MySQL **8.0.46**(운영과 같은 이미지), `innodb_buffer_pool_size=256M`(운영과 같음), 운영 `SHOW CREATE TABLE pose_data` 그대로(월 파티션 5개·
유니크 키·보조 인덱스), **200만 행 / 1,493MiB**(버퍼풀의 약 6배). Windows Docker Desktop이라 **절대 시간은 하드웨어에 따라 다릅니다.** 조건 간 비교와 «되나/안 되나»만 인용합니다.

| # | 무엇을 | 결과 |
|---|---|---|
| E1 | 열 추가: ALGORITHM 없이 / `ALGORITHM=INSTANT` | 4.72초 / 1.97초. 둘 다 INSTANT로 됐습니다(행 수와 무관한 메타데이터 변경). 파티션 표에서도 됩니다 |
| E2 | 인덱스 추가: `INSTANT` / `INPLACE, LOCK=NONE` | **0.02초에 거절**(ERROR 1845) / **107.86초** |
| E3 | 열 타입 변경: `INSTANT` / `INPLACE` | 둘 다 **0.01초에 거절**(ERROR 1846 «Need to rebuild the table»). 이 변경은 COPY로만 할 수 있습니다 |
| E4 | COPY ALTER를 실행하고 3초 뒤 클라이언트를 `kill -9` | 서버는 **계속 실행했습니다.** 끊긴 지 **1,345초(22분) 뒤에도** «copy to tmp table». 배포의 헬스 대기 300초의 4배가 지나도 실행 중이었습니다(끝날 때까지 기다리지는 않았습니다) |
| E5 | 긴 트랜잭션이 표를 잡고 있는 동안 INSTANT 열 추가 → 그 뒤에 단순 조회 | 기본값(1년): 조회가 **18.54초** 멈췄습니다(DDL이 기다린 만큼). `lock_wait_timeout=3`: DDL이 3.02초에 ERROR 1205로 포기, 조회는 **2.01초** |
| E6 | E5처럼 MDL을 기다리는 DDL의 클라이언트를 `kill -9` | 서버에 «Waiting for table metadata lock»으로 **남았고**, 락이 풀리자 **열이 실제로 추가됐습니다** |

결과를 정리하면 다음과 같습니다.

- **E2·E3이 가장 중요합니다.** `ALGORITHM=INSTANT`를 적어 두면 INSTANT로 할 수 없는 변경은 **아무것도 바꾸지 않고 바로 실패**합니다. 배포는 몇 초 만에 실패해 롤백되고
  옛 코드와 옛 스키마가 그대로 맞습니다. 적지 않으면 MySQL이 알리지 않고 INPLACE/COPY를 골라 몇 분~몇십 분 동안 실행합니다.
- **E4·E6에서 §0의 2번을 실제로 확인했습니다.** 클라이언트가 끊겨도 COPY나 MDL을 기다리던 INSTANT나 모두 서버에 남아 있습니다.
- **E5에서 보듯 INSTANT도 다른 조회를 막을 수 있습니다.** 데이터는 바꾸지 않지만 시작과 끝에 배타 MDL이 필요하고, 그것을 기다리는 동안 그 표의 **다른 조회도 모두 기다립니다.**
  DDL이 기다리는 최대 시간(`lock_wait_timeout`)이 곧 «뒤에 있는 조회가 멈출 수 있는 최대 시간»입니다.

## 2. 규칙: 배포에는 큰 테이블의 INSTANT DDL만 넣음

`migration_risk_check.py`의 두 규칙을 **경고에서 오류(PR 차단)로** 바꿨습니다. 큰 테이블은 `BIG_TABLES`입니다(pose_data·exercise_sessions·exercise_session_sets·
session_feedback_logs·outbox_events. 사용할수록 행이 늘어나는 표).

| 규칙 | 걸리는 것 | 이유 |
|---|---|---|
| `big-table-not-instant` | `ALTER TABLE <큰 표>` · `CREATE INDEX … ON <큰 표>` · 문자열 속 `ALTER TABLE <큰 표>`(PREPARE 용)에 `ALGORITHM=INSTANT`가 없습니다 | E2·E3·E4 |
| `big-table-dml` | 큰 표를 바꾸는 `UPDATE`·`DELETE`·`INSERT … SELECT` | V6·V9가 이런 문장이었습니다. 행 수만큼 오래 걸리고 그동안 부팅이 끝나지 않습니다 |

검사를 넘기려면 문장 위에 `-- migration-check: ok <이유>`를 적습니다. **이유가 있어야** 오류가 없어집니다(`ok`만 적으면 여전히 오류). 이미 main에 있는 파일(V5~V43)은 PR 비교 대상이 아니라 영향이 없습니다.
`--all`로 실행하면 옛 파일 34곳이 경고로 나옵니다. V6(유니크 키 추가)·V9(pose_data 전체 UPDATE)·V28(MODIFY)은 행이 많은 운영 DB에서 실행했다면 §0과 같은 사고가 났을 것입니다.

## 3. Flyway 연결은 락을 최대 10초만 기다림

`application.yml`의 `spring.flyway.init-sqls: SET SESSION lock_wait_timeout = 10`으로 설정합니다. 앱 연결에는 적용하지 않습니다(Flyway 연결만).

- 운영에서 표를 오래 잡고 있을 수 있는 것은 새벽 `mysqldump --single-transaction`(덤프하는 동안 표마다 MDL)과 손으로 연 세션입니다.
- 10초 안에 락을 얻지 못하면 마이그레이션이 실패하고 아무것도 바뀌지 않습니다(E5). 배포가 롤백되면 다시 배포하면 됩니다.
- 연결이 끊긴 뒤 서버에 남은 DDL(E6)도 최대 10초 뒤 스스로 포기합니다. 기본값이면 락이 풀릴 때(몇 시간 뒤일 수도 있습니다) 롤백된 옛 코드가 도는 중에 적용됩니다.
- 시험: `FlywayLockWaitTimeoutConfigTest`가 운영 yml을 직접 읽어 1~60초인지 확인합니다(시험 리소스에 이름이 같은 파일이 있어 스프링 컨텍스트로는 운영 파일을 볼 수 없습니다).

## 4. INSTANT로 할 수 없는 변경: 배포 밖에서 먼저 하고 마이그레이션은 조건부로 작성

인덱스 추가(E2)·타입 변경(E3)·파티션 재구성은 INSTANT로 할 수 없습니다. 순서는 다음과 같습니다.

1. **운영에서 손으로 먼저 실행합니다.** 트래픽이 적은 시간에 SSM으로 호스트에 접속해 실행합니다.
   ```bash
   docker exec -i shadowfit-mysql sh -c 'mysql -u root -p"$MYSQL_ROOT_PASSWORD" shadowfit' <<'SQL'
   SET SESSION lock_wait_timeout = 5;
   ALTER TABLE pose_data ADD INDEX ix_x (rep_number), ALGORITHM=INPLACE, LOCK=NONE;   -- 인덱스: 쓰기를 막지 않는다(E2 108초)
   SQL
   ```
   타입 변경·파티션 재구성처럼 INPLACE로도 할 수 없는 것은 pt-osc를 씁니다(`online-ddl-vs-blocking-alter.md`. 컷오버 30~364ms, 시간 1.64배, binlog가 그만큼 늘어남).
2. **마이그레이션은 «이미 됐으면 건너뛰는» 조건부로** 씁니다. 운영에서는 건너뛰고(1초 미만), dev·시험·새 환경에서는 실제로 실행합니다.
   ```sql
   -- migration-check: ok 운영에는 2026-12-20 손으로 먼저 걸었다(large-table-ddl-in-deploy.md §4). 여기선 없을 때만 만든다
   SET @ddl = IF((SELECT COUNT(*) FROM information_schema.statistics
                   WHERE table_schema = DATABASE() AND table_name = 'pose_data' AND index_name = 'ix_x') = 0,
                 'ALTER TABLE pose_data ADD INDEX ix_x (rep_number), ALGORITHM=INPLACE, LOCK=NONE',
                 'DO 0');
   PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
   ```
   검사는 문자열 속 ALTER도 확인하므로 이유 주석이 없으면 막힙니다.
   로컬 8.0.46에서 이 방식을 두 번 실행해 확인했습니다. 1회차는 인덱스를 만들고 2회차는 `DO 0`으로 건너뜁니다. Flyway로도 확인했습니다(2027-01-02, [28번 §6](../28-schema-change-procedure.md#6-연습-기록)).
3. **큰 DML**은 마이그레이션에 넣지 않습니다. PK 범위로 나눠(예: 1만 행씩, 사이에 잠깐 쉼) 배포 밖에서 실행합니다.

열 삭제·이름 변경은 기존 경고 규칙(drop·rename)대로 그 열을 쓰지 않는 코드를 먼저 배포한 다음에 합니다. 롤백된 옛 코드가 새 스키마에서도 동작해야 하기 때문입니다(expand → contract).

## 5. 검토했지만 하지 않은 것

- **Flyway를 부팅에서 분리해 deploy.sh의 별도 단계로 실행**: 마이그레이션이 헬스 대기와 겹치지 않습니다. 하지만 INSTANT만 넣으면 부팅 중 마이그레이션은 몇 초 안에 끝나고,
  긴 DDL은 §4에 따라 배포 밖에서 실행합니다. 부팅 순서와 롤백 방식을 바꾸는 작업에 비해 얻는 것이 적어 보류했습니다. 배포에 긴 마이그레이션을 꼭 넣어야 하면 다시 검토합니다.
- **gh-ost**: 파티션 표를 지원하는지 아직 확인하지 못했습니다(`online-ddl-vs-blocking-alter.md` §9-1).
- **운영에서 측정**: 운영 DB가 비어 있어 의미가 없습니다. 로컬 200만 행으로 되는지와 연결이 끊겨도 계속 실행되는지만 확인했습니다.

## 6. 확정한 값 (2026-12-17 사용자 확정, 처음엔 Claude 선택)

- [x] `lock_wait_timeout = 10`초: 짧은 조회가 끝나기에 충분하고, 뒤에서 기다리는 조회가 너무 오래 멈추지 않는 값입니다.
- [x] 큰 테이블 규칙을 경고가 아니라 **오류**로: 경고는 PR 화면에서 지나치기 쉽습니다. 이유 한 줄만 적으면 넘어갈 수 있어 오류로 해도 부담이 적습니다.

## 결정 로그

- 2026-12-17: DBA 측면 분석(«풀기 어려운 문제» 1번)에서 시작. 로컬 200만 행으로 E1~E6 측정, 검사 규칙 2개를 오류로 변경, Flyway 락 대기 10초 적용.
