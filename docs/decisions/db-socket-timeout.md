# DB 가 «응답 없이» 사라졌을 때 얼마나 기다리나 — `socketTimeout` · `connectTimeout`

작성일: 2026-12-24
상태: **✅ 적용·값 확정(§5)** — 운영 배포 전
연관: [`failover-app-reconnect.md`](./failover-app-reconnect.md)(16분 매달림을 처음 잰 곳) · [`large-table-ddl-in-deploy.md`](./large-table-ddl-in-deploy.md)(끊긴 DDL 은 서버에서 계속 돈다) ·
원시 결과 [`../../loadtest/results/db-socket-timeout-2026-12-24/`](../../loadtest/results/db-socket-timeout-2026-12-24/README.md)

---

## 0. 무엇이 비어 있었나

2026-11-08 EC2 측정에서 DB 쪽 네트워크를 끊자 이미 나간 요청 13~14개가 **약 16분**(961~965초) 매달렸다. Connector/J `socketTimeout` 이 없어
리눅스가 TCP 재전송을 포기할 때까지 기다린 것이다. 그 요청들은 그동안 풀(15개)의 연결과 스레드를 쥐고 있다. 당시 값은 정하지 않고 남겨 뒀다.

## 1. 실측 (2026-12-24, 로컬 3판)

MySQL 8.4.13 · HikariCP 6.3.3(풀 15, 30초) · Connector/J 9.7.0. MySQL 쪽 라우팅을 막아 75초 동안 응답이 안 나가게 했다. 요청은 팔마다 초당 10번.

| 팔 | 연결을 쥔 채 매달린 최장 시간 (1·2·3판) |
|---|---|
| 지정 안 함(지금까지) | 84.3 · 85.6 · 85.8초 — 단절이 풀려야 끝났다(그래서 이 값은 상한이 아니다. 상한은 11-08 의 약 16분) |
| `socketTimeout` 10초 | 10.0 · 10.5 · 10.0초 |
| 30초 | 30.1 · 30.5 · 30.0초 |
| 60초 | 60.1 · 60.1 · 60.1초 |

끊긴 동안 새 연결 하나를 여는 시간: 지정 안 함 **30.0초**(Hikari 가 건 로그인 한도) → `connectTimeout` 5초면 **5.0초**.

**짧을수록 좋은 게 아니다 — 락 대기.** 다른 트랜잭션이 쥔 행을 UPDATE 로 기다리게 했다(`innodb_lock_wait_timeout` 기본 50초, 3판 같음):

| `socketTimeout` | 끝난 시각 | 앱이 받는 것 | 연결 | 1초 뒤 서버 |
|---|---|---|---|---|
| 10초 | 약 11초 | `CommunicationsException` (08S01) | 버려짐 | 그 UPDATE 가 **계속 기다리는 중** |
| 30초 | 약 31초 | 같음 | 버려짐 | 같음 |
| **60초** | 약 51초 | **1205** (40001) | 그대로 쓴다 | 문장 끝남 |

`ExerciseGrpcService` 의 배치 저장 재시도는 1205·1213 이 번역된 `PessimisticLockingFailureException` 만 받는다. 50초보다 짧으면 락 대기는 이 재시도에 안 걸린다.
게다가 앱이 포기한 UPDATE 가 서버에 남아, 락이 풀리면 실행될 수 있다.

## 2. 정한 것

- `socketTimeout` **60초** — 잰 값 중 락 대기 한도(50초)보다 긴 유일한 값.
- `connectTimeout` **5초** — DB 가 같은 호스트의 컨테이너라 정상이면 수 ms 다.
- 둘 다 앱 풀(`spring.datasource.hikari.data-source-properties`)에만 건다.

## 3. Flyway 는 따로 연결한다

Flyway 는 앱 풀을 같이 썼다. 그대로 두면 60초 넘는 마이그레이션을 클라이언트가 끊고, **서버는 DDL 을 계속하는데 이력만 안 남아** 다음 배포가 막힌다
(`large-table-ddl-in-deploy.md` §0 과 같은 사고). 그래서 `spring.flyway.url`·`user`·`password` 를 앱과 같은 값으로 명시해 전용 연결을 쓴다.

부작용 하나: 예전엔 Hikari 가 DB 를 30초까지 기다려 줬는데 전용 연결은 풀을 안 거친다. `connect-retries: 10`·간격 상한 3초(합 27초)로 메웠다.

시험 `DbSocketTimeoutMySqlTest`(실제 MySQL, 운영 yml 을 직접 읽음): 값이 서버의 `innodb_lock_wait_timeout` 보다 긴지 · 드라이버까지 내려갔는지 ·
풀의 쿼리는 끊기고 더 긴 마이그레이션은 끝까지 도는지.

## 4. 남는 것

- **60초 넘는 정상 쿼리도 끊긴다.** 후보는 새벽 작업인 파티션 DDL(`PoseDataPartitionScheduler`)과 고아 행 점검(`PoseDataOrphanMonitor`)이다. 운영 행이 0 이라
  (2026-12-17) 지금은 해당 없다. 둘 다 실패를 로그로 남기고 다음 날 다시 한다. 행이 쌓여 60초에 가까워지면 그 작업만 `Connection.setNetworkTimeout` 으로 늘린다.
- **끊긴 쓰기는 «실패» 가 아니라 «모름» 이다.** COMMIT 을 보낸 뒤 끊기면 저장됐을 수 있다. 배치 저장은 멱등이라(`uk_pose_event`) 다시 보내도 되지만 다른 쓰기 API 는 하나씩 확인하지 않았다.
- 단절 중 새 요청은 여전히 Hikari `connection-timeout` 30초를 기다린다. 줄일지는 이번에 다루지 않았다.
- 운영 호스트는 중지 상태라 운영에서는 확인하지 않았다.

## 5. 확정한 값 (2026-12-24 사용자 확정, 처음엔 Claude 선택)

- [x] `socketTimeout` 60초
- [x] `connectTimeout` 5초
- [x] Flyway `connect-retries` 10 · 간격 상한 3초

## 결정 로그

- 2026-12-24: 사용자 요청으로 착수. 로컬 3판 실측, 설정·시험 추가.
- 2026-12-24: 소켓 60초·연결 5초·Flyway 재시도 10회(간격 상한 3초) 사용자 확정.
