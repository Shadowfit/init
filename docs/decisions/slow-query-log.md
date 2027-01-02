# 운영 MySQL 느린 쿼리 기록: 나중에 «무엇이 느렸나»를 확인하기

작성일: 2026-12-17
상태: **✅ 적용** · 운영에는 머지 뒤 첫 배포로 반영합니다(배포할 때 MySQL이 다시 뜨면서 설정을 읽습니다. §4). 값 두 개(§5)는 2026-12-17 사용자 확정.
관련 문서: [`../19-deployment.md`](../19-deployment.md)(mysqld_exporter는 dev에만), [`large-table-ddl-in-deploy.md`](./large-table-ddl-in-deploy.md), [`erasure-survives-restore.md`](./erasure-survives-restore.md)

---

## 0. 문제

운영 MySQL은 `slow_query_log = OFF`였고(2026-12-17 운영에서 확인) MySQL 내부 지표 수집기도 없었습니다. 실제 사용자가 들어온 뒤 화면이 느려져도
어떤 쿼리 때문인지 나중에 알 방법이 없었습니다. 로컬 부하 실험에서 찾은 쿼리 문제(#629 관리자 집계 등)가 운영에서도 생기는지 확인할 수 없었습니다.

## 1. 켠 설정: `mysql/my.cnf`

| 설정 | 값 | 이유 |
|---|---|---|
| `slow_query_log` | ON | |
| `slow_query_log_file` | `/var/lib/mysql/slow.log` | 데이터 디렉터리 → 운영 호스트 `/mnt/shadowfit/mysql/slow.log`. 컨테이너를 다시 만들어도 남습니다 |
| `long_query_time` | **0.5초** | 지금 규모에서는 쿼리가 대부분 수 ms라 흔히 쓰는 1초보다 낮게 잡았습니다 |
| `log_slow_admin_statements` | ON | ALTER·OPTIMIZE도 기록해 큰 테이블 DDL에 걸린 시간을 확인합니다 |
| `log_slow_extra` | ON | 검사한 행 수·임시 테이블·정렬 정보로 원인을 찾습니다 |

dev compose도 같은 파일을 쓰므로 dev에서도 켜집니다.

로컬 확인(MySQL 8.0.46): 설정을 모두 읽고 에러 없이 뜹니다. `SELECT SLEEP(0.6)`·`CREATE TABLE`(0.54초)·`ALTER … ALGORITHM=COPY`(0.91초)는 `Rows_examined` 등과 함께
기록되고 `SLEEP(0.2)`는 기록되지 않습니다. 파일을 옮기고 `FLUSH SLOW LOGS`를 실행하면 새 파일이 열립니다.
⚠️ Windows Docker에서 바인드 마운트한 설정은 «world-writable»이라 MySQL이 **무시합니다.** 로컬에서 확인할 때는 파일을 컨테이너에 복사해야 합니다(운영 리눅스는 0644라 해당 없음).

## 2. 개수: CloudWatch `SlowQueries`

`publish-host-metrics.sh`(5분)가 `SHOW GLOBAL STATUS LIKE 'Slow_queries'`의 증가분을 올립니다. 처음에는 기준값만 저장하고 0을 올립니다. MySQL이 다시 떠서 카운터가 줄면 현재 값을 증가분으로 봅니다.
**알람은 걸지 않았습니다.** 사용자가 0명이라 정상 값을 모릅니다. 사용자가 생기면 한두 주 값을 본 뒤 정합니다.

**주간 보고(2026-12-23)**: `slow_query_report.py`가 매주 월요일 총 시간이 긴 문장과 쓰이지 않은 인덱스를 Discord로 보냅니다. slow.log가 아니라
`performance_schema`의 digest(값이 지워진 문장)를 읽으므로 아래의 개인정보 문제가 없습니다. 바로 보려면 호스트에서 `python3 /opt/shadowfit/db/slow_query_report.py --dry-run`을 실행합니다.

## 3. 문장: 3일만 보관

slow.log에는 쿼리 문장이 그대로 남습니다. JDBC가 값을 문장에 넣어 보내므로(**Connector/J 기본값인 클라이언트 쪽 prepared statement**) 이메일 같은 값도 기록될 수 있습니다.
탈퇴 회원의 정보를 파기하는 기준(`erasure-survives-restore.md`)에 맞춰 오래 두지 않습니다. `rotate-slowlog.sh`가 매일 자정(KST) `slow.log → .1 → .2 → .3 → 삭제` 순서로 넘깁니다.
데이터 볼륨의 EBS 스냅숏에는 그 시점의 3일치가 들어갑니다. 손으로 만든 스냅숏을 오래 두지 않아야 한다는 기준(같은 문서 §2)이 여기에도 적용됩니다.

보는 법(호스트, SSM): `sudo tail -n 50 /mnt/shadowfit/mysql/slow.log` · 요약은 컨테이너 안에서 `mysqldumpslow -s t /var/lib/mysql/slow.log`.

## 4. 함께 발견한 문제: 배포마다 MySQL이 다시 뜸

`deploy.sh`는 compose의 프로젝트 디렉터리를 **릴리스마다 새 폴더**(`/opt/shadowfit/releases/<번들>`)로 잡습니다. 그래서 `./mysql/my.cnf` 바인드 마운트의 원본 경로가
배포마다 바뀌고, compose가 MySQL 컨테이너를 **매번 다시 만듭니다**(2026-12-17 운영: 배포 3분 뒤 mysql «Up 3 minutes»). 배포할 때마다 DB가 잠깐 내려가고, 버퍼풀이
비워지고, `Slow_queries` 같은 상태 카운터가 0이 됩니다. 이번 설정이 다음 배포에 바로 반영되는 것도 이 때문이지만 의도한 동작은 아니어서 별도 작업으로 다룹니다.

**같은 문제가 있던 서비스**: `ai-nginx`(`./nginx-ai/default.conf`. 프로젝트 디렉터리 기준 상대 경로라 역시 `$REL`)와 `edge`(Caddyfile·`site` 폴더, override의 `$REL/...`)도
배포마다 다시 만들어졌습니다. edge는 그동안 80·443이 잠깐 끊깁니다. 백엔드·AI의 바인드 마운트(기준 영상·피드 사진)는 `host.env`의 `/mnt/shadowfit/...` 고정 경로라 해당하지 않습니다.

**해결 (2026-12-17, `infra/host/conf/pin-conf.sh`)**: `deploy.sh`가 네 원본을 `/opt/shadowfit/conf/<이름>/<내용 sha256 앞 16자>/`에 복사해 두고
override가 그 경로를 마운트합니다. 내용이 같으면 경로도 같아 compose가 «바뀐 것 없음»으로 보고, 내용이 바뀌면 경로도 바뀌어 **그 서비스만** 다시 만듭니다.
고정 경로 하나에 덮어쓰는 방식은 쓰지 않았습니다. 경로가 그대로면 compose가 컨테이너를 다시 만들지 않고, 파일 하나짜리 바인드 마운트는 inode에 묶여 새 파일로 바꿔도 컨테이너에 보이지 않습니다
(따로 `--force-recreate`를 해야 합니다). 사본은 `umask 077`에서 만들어지므로 권한을 644/755로 지정합니다(MySQL 컨테이너 사용자가 읽을 수 있어야 하고, 누구나 쓸 수 있는 `.cnf`는 MySQL이 무시합니다).
이름마다 최근 5개와 지금 override가 가리키는 것만 남깁니다.

로컬 재현(Docker 29.1.2 · Compose 2.40.3, `deploy.sh`의 `dc()`와 같은 `-p`·`--project-directory <릴리스>`·`-f prod -f override`로, 같은 저장소 파일을 `releases/r1`·`r2`에 풀어 `up -d mysql ai-nginx edge`):

| | 1차 → 같은 번들 2차 | my.cnf만 바꾼 3차 |
|---|---|---|
| 고치기 전(`$REL` 경로) | mysql·ai-nginx·edge 셋 다 `Recreate`, ID 모두 바뀜 | — |
| 고친 뒤(내용 해시 경로) | 셋 다 `Running`, ID 그대로(mysql `408c1cd3e188` → `408c1cd3e188`) | mysql만 `Recreate`, ai-nginx·edge `Running` |

⚠️ 이 변경을 처음 배포할 때는 마운트 경로가 `$REL/...` → `conf/...`로 바뀌므로 셋 다 **마지막으로 한 번** 다시 만들어집니다. 그다음 배포부터는 유지됩니다.
**운영 확인 (2026-12-17, #1116 병합 뒤 태그를 비운 수동 배포 두 번 — 이미지는 그대로)**:

| 시점 | mysql 컨테이너 | 시작(UTC) | my.cnf 마운트 원본 |
|---|---|---|---|
| 배포 전 (12:13, #1114 배포 — 고치기 전이라 이때도 재생성됨) | `3f17a9b7c686` | 12:14:04 | `/opt/shadowfit/releases/20261217-121344-f42bf6b9/mysql/my.cnf` |
| 1차 배포 (번들 `20261217-121741-6602d7f6`) — 경로 이전으로 마지막 재생성 | `773c194dc1b2` | 12:17:59 | `/opt/shadowfit/conf/mysql-cnf/00fb50125ed2b70a/my.cnf` |
| 2차 배포 (번들 `20261217-122016-6602d7f6`) | `773c194dc1b2` | 12:17:59 | 같은 경로 |

- 2차 배포 뒤 mysql·ai-nginx·edge·backend 네 컨테이너 모두 ID·시작 시각이 그대로였습니다. deploy.sh의 «배포:»부터 «성공»까지는 69초에서 19초로 줄었습니다.
- MySQL이 고정 경로의 설정을 읽습니다: `@@slow_query_log=1`, `@@long_query_time=0.5`, `@@log_slow_extra=1`, 2차 배포 뒤 `Uptime` 240초(12:17:59부터 이어짐). 사본 권한 `644 root`.
- my.cnf 해시 `00fb50125ed2b70a`는 로컬에서 재현했을 때와 같습니다. 내용이 같으면 어느 호스트에서나 경로가 같습니다.

다시 확인할 때는 `docker inspect -f '{{.Id}} {{.State.StartedAt}}' shadowfit-mysql` 결과가 배포 전후로 같은지 봅니다.

## 5. 확정한 값 (2026-12-17 사용자 확정, 처음엔 Claude 선택)

- [x] `long_query_time = 0.5`초
- [x] 문장 보관 **3일**(회전 3개)

## 6. 교착(데드락) 내용 기록 (2027-01-02)

`DbDeadlocks` 지표는 교착 **횟수**만 셉니다. 어떤 쿼리끼리 부딪혔는지는 `SHOW ENGINE INNODB STATUS`에 마지막 한 건만 남아 나중에 원인을 찾을 수 없었습니다.
`mysql/my.cnf`에 `innodb_print_all_deadlocks = ON`을 넣어 교착마다 에러 로그에 남깁니다. 에러 로그는 컨테이너 표준 오류를 거쳐 CloudWatch(`/shadowfit-prod/containers`, 14일)로 갑니다.

**찾는 법**: 로그에서 `deadlock`이 아니라 **`LOCK WAIT`** 로 찾습니다. 기본 로그 수준(`log_error_verbosity = 2`)은 «Transactions deadlock detected» 같은 제목 줄(`[Note]`)을 빼고
두 쿼리와 잠금 정보만 남깁니다. 시각은 CloudWatch가 받은 시각으로 봅니다.

로컬 확인(MySQL 8.4.13, 두 트랜잭션이 행 두 개를 반대 순서로 수정):

| 로그 수준 | 두 쿼리와 잠금 | 제목·시각·어느 쪽을 되돌렸는지 |
|---|---|---|
| 2(기본값, 지금) | 남음 | 안 남음 |
| 3 | 남음 | 남음. 대신 평소 알림(`[Note]`)도 모두 남아, 새 데이터 폴더로 처음 뜰 때 약 460줄이 더 찍힘 |

수준 2로도 원인 쿼리를 알 수 있어 올리지 않았습니다.

⚠️ **값이 그대로 찍힙니다.** 쿼리 문장뿐 아니라 잠긴 행의 칸 값도 글자와 16진수로 남습니다. 로그 그룹의 이메일 가림은 글자로 된 이메일을 위한 것이라 **16진수로 찍힌 값은 가리지 못합니다.**
그래서 이 로그는 «민감»으로 분류합니다([`../27-data-classification.md`](../27-data-classification.md)). slow.log(3일)보다 오래 남지만 교착이 날 때만 생깁니다.

## 결정 로그

- 2026-12-17: DBA 측면 분석 «풀기 어려운 문제» 6번에서 시작. 설정·지표·회전 적용, 로컬 MySQL 8.0.46으로 확인, 시험 지표 17·회전 7.
- 2026-12-17: §4 해결: 설정 파일을 내용 해시 경로(`pin-conf.sh`)에서 마운트. 로컬 compose 재현으로 같은 번들 재배포 시 컨테이너 ID 유지 확인, 시험 15.
- 2026-12-17: §4 사본 보관 위치(`/opt/shadowfit/conf`)·이름마다 5개 보관 사용자 확정(처음엔 Claude 선택). 이어서 해시 16자도 사용자 확정.
- 2026-12-17: §4 운영 확인: 병합 뒤 같은 main으로 두 번 배포, 2차에서 mysql 컨테이너 ID·시작 시각 유지, 설정값 반영 확인.
- 2027-01-02: §6 교착 내용 기록을 켬(사용자 승인). 로그 수준은 기본값 2 유지(Claude 선택), 보관은 컨테이너 로그와 같은 14일.
