# 운영 MySQL 느린 쿼리 기록 — 사후에 «무엇이 느렸나» 를 볼 수 있게

작성일: 2026-12-17
상태: **✅ 적용** · 운영 반영은 머지 뒤 첫 배포(MySQL 이 배포 때 다시 뜨며 설정을 읽는다 — §4). 값 두 개(§5)는 2026-12-17 사용자 확정.
연관: [`../19-deployment.md`](../19-deployment.md)(mysqld_exporter 는 dev 에만), [`large-table-ddl-in-deploy.md`](./large-table-ddl-in-deploy.md), [`erasure-survives-restore.md`](./erasure-survives-restore.md)

---

## 0. 문제

운영 MySQL 은 `slow_query_log = OFF`(2026-12-17 운영에서 확인), MySQL 내부 지표 수집기도 운영에는 없다. 실제 사용자가 들어온 뒤 화면이 느려지면
어떤 쿼리 때문인지 사후에 알 방법이 없다. 로컬 부하 실험에서 찾은 쿼리 문제(#629 관리자 집계 등)가 운영에서 실제로 나는지도 볼 수 없다.

## 1. 무엇을 켰나 — `mysql/my.cnf`

| 설정 | 값 | 이유 |
|---|---|---|
| `slow_query_log` | ON | |
| `slow_query_log_file` | `/var/lib/mysql/slow.log` | 데이터 디렉터리 → 운영 호스트 `/mnt/shadowfit/mysql/slow.log`. 컨테이너를 다시 만들어도 남는다 |
| `long_query_time` | **0.5초** | 이 규모 쿼리는 대부분 수 ms 다. 흔한 1초보다 일찍 본다 |
| `log_slow_admin_statements` | ON | ALTER·OPTIMIZE 도 — 큰 테이블 DDL 이 실제로 얼마나 걸렸는지 남는다 |
| `log_slow_extra` | ON | 검사한 행 수·임시 테이블·정렬 칸 — 원인을 좁힌다 |

같은 파일을 dev compose 도 쓴다 — dev 에서도 켜진다.

로컬 확인(MySQL 8.0.46): 설정이 다 읽히고 에러 없이 뜬다. `SELECT SLEEP(0.6)`·`CREATE TABLE`(0.54초)·`ALTER … ALGORITHM=COPY`(0.91초)가 `Rows_examined` 등과 함께
기록되고 `SLEEP(0.2)` 는 빠진다. 파일을 옮기고 `FLUSH SLOW LOGS` 하면 새 파일이 열린다.
⚠️ Windows Docker 에서 바인드 마운트한 설정은 «world-writable» 이라 MySQL 이 **무시한다** — 로컬에서 확인할 때는 파일을 컨테이너에 복사해야 한다(운영 리눅스는 0644 라 해당 없음).

## 2. 개수 — CloudWatch `SlowQueries`

`publish-host-metrics.sh`(5분)가 `SHOW GLOBAL STATUS LIKE 'Slow_queries'` 의 증가분을 올린다. 처음은 기준만(0), MySQL 이 다시 떠 카운터가 줄면 지금 값을 증가분으로 본다.
**알람은 걸지 않았다** — 정상 값을 아직 모른다(사용자 0명). 사용자가 생기고 한두 주 값을 본 뒤 정한다.

**주간 보고(2026-12-23)**: `slow_query_report.py` 가 매주 월요일 총 시간 상위 문장과 안 쓰인 인덱스를 Discord 로 보낸다. slow.log 가 아니라
`performance_schema` 의 digest(값이 지워진 문장)를 읽으므로 아래 개인정보 문제가 없다. 지금 보려면 호스트에서 `python3 /opt/shadowfit/db/slow_query_report.py --dry-run`.

## 3. 문장 — 3일만 둔다

slow.log 에는 쿼리 문장이 그대로 남고, JDBC 가 값을 문장에 넣어 보내므로(**Connector/J 기본 — 클라이언트 쪽 prepared statement**) 이메일 같은 값이 찍힐 수 있다.
탈퇴 회원의 파기(`erasure-survives-restore.md`)와 맞추려고 오래 두지 않는다: `rotate-slowlog.sh` 가 매일 자정(KST) `slow.log → .1 → .2 → .3 → 삭제`.
데이터 볼륨의 EBS 스냅숏에는 그 시점의 3일치가 들어간다 — 손으로 만든 스냅숏을 오래 두지 않는 것(같은 문서 §2)이 여기에도 해당한다.

보는 법(호스트, SSM): `sudo tail -n 50 /mnt/shadowfit/mysql/slow.log` · 요약은 컨테이너 안에서 `mysqldumpslow -s t /var/lib/mysql/slow.log`.

## 4. 곁에서 찾은 것 — 배포마다 MySQL 이 다시 뜬다

`deploy.sh` 는 compose 의 프로젝트 디렉터리를 **릴리스마다 새 폴더**(`/opt/shadowfit/releases/<번들>`)로 잡는다. `./mysql/my.cnf` 바인드 마운트의 원본 경로가
배포마다 바뀌어 compose 가 MySQL 컨테이너를 **매번 다시 만든다**(2026-12-17 운영: 배포 3분 뒤 mysql «Up 3 minutes»). 결과: 배포마다 DB 가 잠깐 내려가고, 버퍼풀이
비워지고, `Slow_queries` 같은 상태 카운터가 0 이 된다. 이번 설정이 다음 배포에 바로 반영되는 것은 이 덕분이지만, 의도한 동작은 아니다 — 별도 작업으로 다룬다.

**같은 원인을 가진 것**: `ai-nginx`(`./nginx-ai/default.conf` — 프로젝트 디렉터리 기준 상대 경로라 역시 `$REL`)와 `edge`(Caddyfile·`site` 폴더, override 의 `$REL/...`)도
배포마다 다시 만들어졌다 — edge 는 80·443 이 잠깐 끊긴다. 백엔드·AI 의 바인드 마운트(기준 영상·피드 사진)는 `host.env` 의 `/mnt/shadowfit/...` 고정 경로라 해당 없다.

**해결 (2026-12-17, `infra/host/conf/pin-conf.sh`)**: `deploy.sh` 가 네 원본을 `/opt/shadowfit/conf/<이름>/<내용 sha256 앞 16자>/` 에 복사해 두고
override 가 그 경로를 마운트한다. 내용이 같으면 경로가 같아 compose 가 «바뀐 것 없음» 으로 보고, 내용이 바뀌면 경로가 바뀌어 **그 서비스만** 다시 만든다.
고정 경로 하나에 덮어쓰는 방식은 택하지 않았다 — 경로가 그대로라 compose 가 재생성하지 않고, 파일 하나짜리 바인드는 inode 에 묶여 바꿔치기한 새 내용도 컨테이너에 안 보인다
(따로 `--force-recreate` 를 챙겨야 한다). 사본은 `umask 077` 아래서 만들어지므로 권한을 644/755 로 못박는다(MySQL 컨테이너 사용자가 읽어야 하고, 누구나 쓸 수 있는 `.cnf` 는 MySQL 이 무시한다).
이름마다 최근 5개 + 지금 override 가 가리키는 것만 남긴다.

로컬 재현(Docker 29.1.2 · Compose 2.40.3, `deploy.sh` 의 `dc()` 와 같은 `-p`·`--project-directory <릴리스>`·`-f prod -f override` 로, 같은 저장소 파일을 `releases/r1`·`r2` 에 풀어 `up -d mysql ai-nginx edge`):

| | 1차 → 같은 번들 2차 | my.cnf 만 바꾼 3차 |
|---|---|---|
| 고치기 전(`$REL` 경로) | mysql·ai-nginx·edge 셋 다 `Recreate`, ID 모두 바뀜 | — |
| 고친 뒤(내용 해시 경로) | 셋 다 `Running`, ID 그대로(mysql `408c1cd3e188` → `408c1cd3e188`) | mysql 만 `Recreate`, ai-nginx·edge `Running` |

⚠️ 이 변경이 처음 배포될 때는 마운트 경로가 `$REL/...` → `conf/...` 로 한 번 바뀌므로 셋 다 **마지막으로 한 번** 다시 만들어진다. 그다음 배포부터 유지된다.
**운영 확인 (2026-12-17, #1116 병합 뒤 태그를 비운 수동 배포 두 번 — 이미지는 그대로)**:

| 시점 | mysql 컨테이너 | 시작(UTC) | my.cnf 마운트 원본 |
|---|---|---|---|
| 배포 전 (12:13, #1114 배포 — 고치기 전이라 이때도 재생성됨) | `3f17a9b7c686` | 12:14:04 | `/opt/shadowfit/releases/20261217-121344-f42bf6b9/mysql/my.cnf` |
| 1차 배포 (번들 `20261217-121741-6602d7f6`) — 경로 이전으로 마지막 재생성 | `773c194dc1b2` | 12:17:59 | `/opt/shadowfit/conf/mysql-cnf/00fb50125ed2b70a/my.cnf` |
| 2차 배포 (번들 `20261217-122016-6602d7f6`) | `773c194dc1b2` | 12:17:59 | 같은 경로 |

- 2차 배포 뒤 mysql·ai-nginx·edge·backend 네 컨테이너 모두 ID·시작 시각이 그대로였다. deploy.sh 의 «배포:» → «성공» 이 69초 → 19초.
- MySQL 이 고정 경로의 설정을 읽는다: `@@slow_query_log=1`, `@@long_query_time=0.5`, `@@log_slow_extra=1`, 2차 배포 뒤 `Uptime` 240초(12:17:59 부터 이어짐). 사본 권한 `644 root`.
- my.cnf 해시 `00fb50125ed2b70a` 는 로컬 재현 때와 같다 — 같은 내용이면 어느 호스트에서도 같은 경로다.

다음에 볼 때: `docker inspect -f '{{.Id}} {{.State.StartedAt}}' shadowfit-mysql` 가 배포 전후로 같은지.

## 5. 확정한 값 (2026-12-17 사용자 확정, 처음엔 Claude 선택)

- [x] `long_query_time = 0.5`초
- [x] 문장 보관 **3일**(회전 3개)

## 결정 로그

- 2026-12-17: DBA 측면 분석 «풀기 어려운 문제» 6번에서 착수. 설정·지표·회전 적용, 로컬 MySQL 8.0.46 로 확인, 시험 지표 17·회전 7.
- 2026-12-17: §4 해결 — 설정 파일을 내용 해시 경로(`pin-conf.sh`)에서 마운트. 로컬 compose 재현으로 같은 번들 재배포 시 컨테이너 ID 유지 확인, 시험 15.
- 2026-12-17: §4 사본 보관 위치(`/opt/shadowfit/conf`)·이름마다 5개 보관 사용자 확정(처음엔 Claude 선택). 이어서 해시 16자도 사용자 확정.
- 2026-12-17: §4 운영 확인 — 병합 뒤 같은 main 으로 두 번 배포, 2차에서 mysql 컨테이너 ID·시작 시각 유지, 설정값 반영 확인.
