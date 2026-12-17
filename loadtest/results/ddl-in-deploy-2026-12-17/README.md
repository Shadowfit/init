# 큰 테이블 DDL × 배포 경로 실측 — 2026-12-17 (로컬)

결정 문서: [`../../../docs/decisions/large-table-ddl-in-deploy.md`](../../../docs/decisions/large-table-ddl-in-deploy.md)

## 무대

- MySQL 8.0.46(운영 이미지와 같은 버전), `--innodb-buffer-pool-size=256M`(운영과 같음), Windows Docker Desktop.
- `seed.sql`: 운영 `SHOW CREATE TABLE pose_data` 그대로(월 파티션 5개, PK `(id, created_at)`, 유니크 키, 보조 인덱스) + 세션 8,000 × 250행 = **200만 행, 1,493MiB**. 시드 16분.
- `exp.sh`: 컨테이너 안에서 `sh /tmp/exp.sh`. E1~E6 을 차례로 돈다(E5·E6 은 E4 보다 먼저 따로 돌렸다 — E3c COPY 가 중간에 끊겨서).

절대 시간은 이 PC 에 묶인다. «되나/안 되나», «끊겨도 도나», 상대 크기만 인용한다.

## 결과

```
E1a ADD COLUMN (ALGORITHM 없음)          4.72s
E1b ADD COLUMN ALGORITHM=INSTANT         1.97s
E2a ADD INDEX ALGORITHM=INSTANT          0.02s  ERROR 1845 ALGORITHM=INSTANT is not supported for this operation
E2b ADD INDEX INPLACE LOCK=NONE        107.86s
E3a MODIFY(타입) ALGORITHM=INSTANT       0.01s  ERROR 1846 ... Need to rebuild the table
E3b MODIFY(타입) ALGORITHM=INPLACE       0.01s  ERROR 1846 ... Cannot change column type INPLACE
E3c MODIFY(타입) ALGORITHM 없음 → COPY   (중간에 컨테이너를 멈춰 끊김 — E4 가 같은 COPY 를 잰다)

E4  COPY ALTER 를 걸고 3초 뒤 클라이언트 kill -9
    → 서버는 계속했다: 끊긴 지 703초, 1,345초 뒤에도 «copy to tmp table»
    (끝까지는 기다리지 않았다 — 이 PC 에서 200만 행 COPY 는 22분을 넘는다. 실험 컨테이너를 멈춰 끝냈다)

E5  긴 트랜잭션(15초)이 표를 쥔 동안 INSTANT ADD COLUMN, 그 1초 뒤 단순 SELECT
    lock_wait_timeout 기본(1년): SELECT 18.54s · DDL 19.54s(기다렸다 성공)
    lock_wait_timeout=3        : SELECT  2.01s · DDL  3.02s ERROR 1205 Lock wait timeout exceeded

E6  MDL 을 기다리는 INSTANT DDL 의 클라이언트를 kill -9
    → 서버에 «Waiting for table metadata lock» 으로 남음 → 락이 풀리자 열이 생겼다(count = 1)
```

조건부 마이그레이션 틀(결정 문서 §4)도 작은 표에서 두 번 돌렸다 — 1회차 `ALTER ... ADD INDEX` 실행, 2회차 `DO 0`.
