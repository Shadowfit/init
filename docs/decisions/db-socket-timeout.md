# DB가 «응답 없이» 사라졌을 때 얼마나 기다리나: `socketTimeout` · `connectTimeout`

작성일: 2026-12-24
상태: **✅ 적용·값 확정(§5)**, 운영 배포 전
관련 문서: [`failover-app-reconnect.md`](./failover-app-reconnect.md)(요청이 16분 동안 멈추는 것을 처음 측정) · [`large-table-ddl-in-deploy.md`](./large-table-ddl-in-deploy.md)(연결이 끊겨도 서버에서 DDL이 계속 실행되는 문제) ·
원시 결과 [`../../loadtest/results/db-socket-timeout-2026-12-24/`](../../loadtest/results/db-socket-timeout-2026-12-24/README.md)

---

## 0. 문제

2026-11-08 EC2 측정에서 DB 쪽 네트워크를 끊자 이미 보낸 요청 13~14개가 **약 16분**(961~965초) 동안 멈췄습니다. Connector/J에 `socketTimeout`이 없어
리눅스가 TCP 재전송을 포기할 때까지 기다린 것입니다. 그동안 이 요청들이 풀(15개)의 연결과 스레드를 차지합니다. 당시에는 값을 정하지 않았습니다.

## 1. 측정 (2026-12-24, 로컬 3회)

MySQL 8.4.13 · HikariCP 6.3.3(풀 15, 30초) · Connector/J 9.7.0. MySQL 쪽 라우팅을 막아 75초 동안 응답이 나가지 않게 했습니다. 설정마다 초당 10번 요청했습니다.

| 설정 | 연결을 차지한 채 멈춘 최장 시간 (1·2·3회) |
|---|---|
| 지정 안 함(지금까지) | 84.3 · 85.6 · 85.8초 — 네트워크가 돌아와야 끝났습니다(최댓값이 아닙니다. 최댓값은 11-08에 잰 약 16분입니다) |
| `socketTimeout` 10초 | 10.0 · 10.5 · 10.0초 |
| 30초 | 30.1 · 30.5 · 30.0초 |
| 60초 | 60.1 · 60.1 · 60.1초 |

끊긴 동안 새 연결 하나를 여는 데 걸린 시간은 설정이 없으면 **30.0초**(Hikari가 정한 로그인 한도), `connectTimeout` 5초면 **5.0초**였습니다.

**짧을수록 좋은 것은 아닙니다. 락 대기보다는 길어야 합니다.** 다른 트랜잭션이 잠근 행을 UPDATE로 기다리게 해 봤습니다(`innodb_lock_wait_timeout` 기본 50초, 3회 모두 같은 결과).

| `socketTimeout` | 끝난 시각 | 앱이 받는 것 | 연결 | 1초 뒤 서버 |
|---|---|---|---|---|
| 10초 | 약 11초 | `CommunicationsException` (08S01) | 버려짐 | 그 UPDATE가 **계속 기다리는 중** |
| 30초 | 약 31초 | 같음 | 버려짐 | 같음 |
| **60초** | 약 51초 | **1205** (40001) | 그대로 씁니다 | 문장 끝남 |

`ExerciseGrpcService`의 배치 저장 재시도는 1205·1213이 번역된 `PessimisticLockingFailureException`만 처리합니다. 50초보다 짧으면 락 대기로 실패했을 때 재시도하지 않습니다.
앱이 포기한 UPDATE도 서버에 남아 있다가 락이 풀리면 실행될 수 있습니다.

## 2. 정한 값

- `socketTimeout` **60초**: 측정한 값 중 락 대기 한도(50초)보다 긴 것은 60초뿐입니다.
- `connectTimeout` **5초**: DB가 같은 호스트의 컨테이너라 정상이면 수 ms 안에 연결됩니다.
- 둘 다 앱 풀(`spring.datasource.hikari.data-source-properties`)에만 적용합니다.

## 3. Flyway는 따로 연결합니다

Flyway는 앱 풀을 함께 쓰고 있었습니다. 그대로 두면 60초 넘는 마이그레이션을 클라이언트가 끊습니다. **서버는 DDL을 계속 실행하는데 이력은 남지 않아** 다음 배포가 막힙니다
(`large-table-ddl-in-deploy.md` §0과 같은 사고). 그래서 `spring.flyway.url`·`user`·`password`를 앱과 같은 값으로 따로 적어 전용 연결을 씁니다.

이렇게 바꾸면서 달라진 점도 있습니다. 전에는 Hikari가 DB를 30초까지 기다렸지만 전용 연결은 풀을 거치지 않습니다. 그래서 `connect-retries: 10`·간격 상한 3초(합 27초)를 넣었습니다.

시험 `DbSocketTimeoutMySqlTest`(실제 MySQL, 운영 yml을 직접 읽음)로 세 가지를 확인합니다. 값이 서버의 `innodb_lock_wait_timeout`보다 긴지, 드라이버까지 적용됐는지,
풀의 쿼리는 끊기고 더 긴 마이그레이션은 끝까지 실행되는지입니다.

## 4. 남는 것

- **60초 넘는 정상 쿼리도 끊깁니다.** 새벽 작업인 파티션 DDL(`PoseDataPartitionScheduler`)과 고아 행 점검(`PoseDataOrphanMonitor`)이 해당될 수 있습니다. 운영 행이 0이라
  (2026-12-17) 지금은 문제가 없습니다. 둘 다 실패하면 로그를 남기고 다음 날 다시 실행합니다. 행이 늘어 60초에 가까워지면 그 작업만 `Connection.setNetworkTimeout`으로 늘립니다.
- **쓰기 중에 끊기면 저장됐는지 알 수 없습니다.** COMMIT을 보낸 뒤 끊기면 저장됐을 수도 있습니다. 배치 저장은 멱등이라(`uk_pose_event`) 다시 보내도 되지만, 다른 쓰기 API는 하나씩 확인하지 않았습니다.
- 네트워크가 끊긴 동안 새 요청은 여전히 Hikari `connection-timeout` 30초를 기다립니다. 줄일지는 이번에 다루지 않았습니다.
- 운영 호스트가 중지 상태라 운영에서는 확인하지 않았습니다.

## 5. 확정한 값 (2026-12-24 사용자 확정, 처음엔 Claude 선택)

- [x] `socketTimeout` 60초
- [x] `connectTimeout` 5초
- [x] Flyway `connect-retries` 10 · 간격 상한 3초

## 결정 로그

- 2026-12-24: 사용자 요청으로 시작. 로컬에서 3회 측정하고 설정·시험 추가.
- 2026-12-24: 소켓 60초·연결 5초·Flyway 재시도 10회(간격 상한 3초) 사용자 확정.
