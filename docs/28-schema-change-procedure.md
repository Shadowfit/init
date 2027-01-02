# 28. 스키마 변경 절차 (#1384)

변경 하나를 «요청 → 사전 확인 → 실행 → 사후 확인» 하고, 잘못되면 되돌리는 순서입니다. 이유와 측정은 [큰 테이블 DDL 과 배포](decisions/large-table-ddl-in-deploy.md)·[온라인 DDL 비교](decisions/online-ddl-vs-blocking-alter.md)에 있습니다.

## 0. 어느 길로 가나

| 변경 | 길 |
|---|---|
| 작은 표의 변경, 큰 표의 `ALGORITHM=INSTANT` 변경 | **배포에 싣는다** (Flyway) |
| 큰 표의 인덱스 추가 (`INPLACE, LOCK=NONE`) | **배포 밖에서 먼저** 실행하고, 마이그레이션은 조건부로 |
| 큰 표의 타입 변경·파티션 재구성 | **배포 밖에서** pt-osc |
| 큰 표의 `UPDATE`·`DELETE` | **배포 밖에서** PK 범위로 나눠 |

큰 표는 `migration_risk_check.py` 의 `BIG_TABLES` 입니다. 행을 지우거나 열을 없애는 변경은 «코드에서 먼저 빼고 다음 배포에서 지우는» 두 번에 나눕니다(예: #1446).

## 1. 변경 요청 (PR 본문에 붙여 쓴다)

```
목적:
대상 표와 지금 행 수·크기:
DDL (ALGORITHM 까지):
길: 배포에 싣는다 / 배포 밖에서 먼저
예상 시간과 근거(로컬·CI 에서 몇 행으로 몇 초):
영향받는 쿼리와 EXPLAIN:
이전 앱 버전으로 되돌려도 되는가:
되돌리는 SQL (없으면 «백업 복원뿐»):
멈추는 기준:
```

## 2. 실행 전 확인

- [ ] 백업: 최근 S3 덤프가 있습니다([백업과 복원](21-backup-and-restore.md)). 되돌릴 수 없는 변경이면 직전에 하나 더 뜹니다.
- [ ] 크기와 행 수
  ```sql
  SELECT table_rows, ROUND((data_length+index_length)/1024/1024) AS mib
    FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = '대상';
  ```
- [ ] 디스크 여유: `df -h` 가 대상 크기보다 커야 합니다. 표를 다시 만드는 변경은 사본과 binlog 만큼 더 씁니다.
- [ ] 긴 트랜잭션이 없습니다. 있으면 DDL 이 그 뒤에서 기다리고, 그동안 그 표의 조회도 멈춥니다.
  ```sql
  SELECT trx_mysql_thread_id, TIMESTAMPDIFF(SECOND, trx_started, NOW()) AS sec
    FROM information_schema.innodb_trx WHERE trx_started < NOW() - INTERVAL 60 SECOND;
  ```
- [ ] 새벽 덤프 시간을 피합니다.
- [ ] 이전 앱 버전이 새 스키마에서 돕니다(PR 의 `rollback-compat`).
- [ ] 실행 전 스키마를 저장합니다: `SHOW CREATE TABLE 대상\G`
- [ ] 영향받는 쿼리의 `EXPLAIN` 을 저장합니다.

## 3. 실행

### 3-1. 배포에 싣는 변경

마이그레이션에 `ALGORITHM=INSTANT` 를 적고 평소처럼 배포합니다. INSTANT 로 할 수 없으면 MySQL 이 바로 거절해 아무것도 바뀌지 않습니다. Flyway 연결은 락을 10초만 기다립니다.

### 3-2. 배포 밖에서 먼저 하는 변경

```bash
docker exec -i shadowfit-mysql sh -c 'mysql -u root -p"$MYSQL_ROOT_PASSWORD" shadowfit'
```
```sql
SET SESSION lock_wait_timeout = 5;
ALTER TABLE pose_data ADD INDEX ix_x (rep_number), ALGORITHM=INPLACE, LOCK=NONE;
```

`ERROR 1205` 면 아무것도 바뀌지 않은 것입니다. 2의 긴 트랜잭션을 다시 보고 나중에 합니다. 그다음 마이그레이션은 «이미 있으면 건너뛰는» 조건부로 씁니다([틀](decisions/large-table-ddl-in-deploy.md#4-instant로-할-수-없는-변경-배포-밖에서-먼저-하고-마이그레이션은-조건부로-작성)).

## 4. 멈추기와 되돌리기

**멈추는 기준**은 실행 전에 요청서에 적습니다. 정해진 공통값은 없습니다(오류가 늘거나, 쓰기가 실패하거나, 디스크가 차는 경우).

| 상황 | 할 일 |
|---|---|
| 실행 중에 멈춰야 함 | `SHOW PROCESSLIST` 로 그 문장의 id 를 찾아 `KILL QUERY <id>`. **터미널이나 연결을 끊는 것으로는 멈추지 않습니다** — 서버는 계속 실행합니다 |
| 인덱스 추가를 되돌림 | `ALTER TABLE … DROP INDEX …, ALGORITHM=INPLACE, LOCK=NONE` |
| 열 추가를 되돌림 | 코드에서 먼저 빼고 다음 배포에서 `DROP COLUMN` |
| 열·표를 지웠거나 값을 바꿈 | SQL 로는 못 되돌립니다. 백업 복원(그 뒤의 쓰기는 잃습니다) |
| 마이그레이션이 중간에 실패 | 아래 |

### 마이그레이션이 중간에 실패했을 때

MySQL 의 DDL 은 트랜잭션으로 되돌아가지 않아 앞 문장은 남습니다. 2027-01-02 에 CI 에서 연습했습니다([기록](../infra/ops-lab/e1-migration-fail/README.md)).

1. **서비스부터 살립니다.** `deploy.sh` 가 직전 이미지로 되돌립니다. 열이나 표를 **더하는** 마이그레이션이면 직전 버전이 그대로 뜹니다.
2. **원인을 봅니다.** 배포 로그의 `SQL State`·`Message`·`Line` 줄입니다. 재시작한 컨테이너의 마지막 줄에는 «실패한 기록이 있다» 만 나옵니다.
3. **아직 도는 DDL 이 없는지 봅니다**: `SHOW PROCESSLIST`. 앱이 죽어도 MySQL 은 DDL 을 끝까지 실행하고, 그때까지 실패 기록이 없을 수 있습니다.
4. **남은 것을 찾습니다.** 마이그레이션 파일에서 `Line` 앞의 문장들이 적용된 것입니다. `SHOW CREATE TABLE` 로 확인합니다.
5. **손으로 정리하고 실패 기록을 지웁니다.** 기록을 지우기 전에는 고친 판도 뜨지 못합니다.
   ```sql
   -- 예: 앞 문장이 더한 것을 되돌린다
   ALTER TABLE 대상 DROP COLUMN 새_열;
   DROP TABLE 새_표;
   DELETE FROM flyway_schema_history WHERE version = '실패한 번호' AND success = 0;
   ```
   `flyway repair` 도 실패 기록만 지웁니다. 남은 열과 표는 어느 쪽이든 손으로 지워야 합니다.
6. 고친 마이그레이션을 배포하고 §5 를 확인합니다.

**백업 복원은 데이터를 바꾸거나 지운 마이그레이션에만 씁니다.** 백업 뒤에 들어온 데이터를 잃습니다. 덤프에 없는 새 표는 복원이 지우지 않으므로 먼저 `DROP TABLE` 합니다.

## 5. 실행 후 확인

- [ ] `SHOW CREATE TABLE` 이 의도한 모양입니다. 배포했다면 `flyway_schema_history` 의 마지막 줄이 `success = 1` 입니다.
- [ ] 2에서 저장한 쿼리의 `EXPLAIN` 이 의도대로 바뀌었고, 다른 쿼리의 계획이 나빠지지 않았습니다.
- [ ] 백엔드 오류 로그와 알람([runbook](alarm-runbook.md))에 새 것이 없습니다.
- [ ] 느린 쿼리가 늘지 않았습니다.
- [ ] `docs/data-dictionary.json` 에 설명을 더했습니다(PR 검사가 확인합니다).

## 6. 연습 기록

2026-12-30, [`rehearse.sh`](../infra/ops-lab/schema-change/rehearse.sh) 로 `pose_data` 에 인덱스를 더했다가 되돌렸습니다.

환경은 **GitHub Actions 러너**의 MySQL 8.4(버퍼풀 256M), 200만 행 / 약 1.9GiB 입니다. 로컬 PC 는 디스크가 가득 차 쓰지 못했습니다. 한 번 돌린 값이라 시간은 참고만 합니다.

| 단계 | 결과 |
|---|---|
| 긴 트랜잭션이 있는 동안 ALTER | 5초 뒤 `ERROR 1205`, 스키마 안 바뀜 |
| `ADD INDEX … INPLACE, LOCK=NONE` | 7초. 그동안 쓰기 177건, 실패 0건, 가장 느린 것 961ms(`docker exec` 시간 포함, DDL 없을 때의 값은 재지 않음) |
| 실행 계획 | `rep_number` 조건이 1,829,641행 인덱스 전체 스캔에서 394,154행 `ref` 로 |
| 되돌리기 | 1초. `SHOW CREATE TABLE` 이 실행 전과 같음 |

**연습하지 않은 것**: 배포 경로(3-1), pt-osc, `KILL QUERY`.

다시 하려면(Docker 필요, 인자는 행 수를 백만 단위로):
```bash
bash infra/ops-lab/schema-change/rehearse.sh 2
```
