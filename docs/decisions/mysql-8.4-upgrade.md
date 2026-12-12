# MySQL 8.0.46 → 8.4.13 올리기

- 상태: PR 로 제안(2026-12-12). 머지하면 **다음 자동 배포에서 운영 DB 가 업그레이드된다.**
- 관련: tasks/38 보안·운영 점검(«MySQL 8.0 지원 종료»), `docker-compose.prod.yml` mysql 서비스

## 왜

MySQL 8.0 은 2026-04 에 지원이 끝났다. 보안 수정이 더 나오지 않는다. 8.4 는 다음 LTS 이고 8.0 에서 바로 올릴 수 있다.

## 로컬에서 실제로 올려 봤다 — 플래그 하나가 운영을 멈출 뻔했다

[`../verification/2026-12-12-mysql-84-upgrade/upgrade-test.sh`](../verification/2026-12-12-mysql-84-upgrade/upgrade-test.sh): 운영 compose 와 같은 `command` 플래그로 8.0.46 에 데이터를 넣고, 정상 종료한 뒤 **같은 볼륨**으로 8.4.13 을 띄운다.

| 판 | 결과 |
|---|---|
| 1차(운영 플래그 그대로) | 데이터 사전·서버 업그레이드는 **끝난 뒤** `unknown option '--skip-character-set-client-handshake'` 로 **기동 거부** |
| 2차(그 플래그만 뺌) | 8.4.13 기동, `utf8mb4`/`utf8mb4_unicode_ci`, `binlog_format=ROW`, 앱 계정 접속, 한글·이모지 행 그대로, READ COMMITTED 쓰기 됨 |

1차가 위험한 이유: 업그레이드가 디스크에 반영된 뒤 멈춘다. **8.4 로도 못 뜨고 8.0 으로도 못 돌아간다**(8.0 은 8.4 데이터 사전을 읽지 못한다). 그래서 이 PR 은 그 플래그를 운영·dev compose·Testcontainers 에서 모두 뺐다.

플래그가 하던 일(클라이언트가 요청한 문자셋을 무시하고 서버 문자셋을 강제)은 이미 다른 곳이 맡고 있다 — JDBC URL `characterEncoding=UTF-8`(Connector/J 는 utf8mb4 로 매핑), `mysql/my.cnf` 의 `[client] default-character-set=utf8mb4`·`init-connect`.

인증: 8.4 는 `mysql_native_password` 를 기본으로 끈다. 운영 계정은 8.0 이미지가 만든 것이라 이미 `caching_sha2_password` 다(1차·2차 모두 `mysql.user` 확인). JDBC URL 에 `allowPublicKeyRetrieval=true` 가 있어 그대로 붙는다.

## 머지 전에 사람이 할 것 (되돌릴 수 없다)

1. **새 백업**: 호스트에서 `/opt/shadowfit/backup/mysql-backup.sh` 를 한 번 돌리고 S3 에 올라갔는지 본다(docs/21). 업그레이드 뒤 8.0 으로 돌아가는 유일한 길은 **8.0 컨테이너를 새 볼륨으로 띄우고 이 덤프를 복구**하는 것이다.
2. 사용자가 적은 시간에 머지한다. 업그레이드 동안(로컬 빈 DB 에서 약 90초, 운영은 데이터 양에 따라 더) API 가 멈춘다. `deploy.sh` 의 `wait_healthy` 는 300초를 기다린다.

## 배포 뒤 확인

- `docker logs shadowfit-mysql | grep -E "upgrade|ERROR"` — `Server upgrade from '80046' to '80413' completed`
- `docker exec shadowfit-mysql mysql -uroot -p -e "SELECT VERSION()"` → 8.4.13
- 백엔드 기동 로그의 «binlog 형식 확인 — log_bin=1 binlog_format=ROW»(`BinlogFormatStartupCheck`)
- 앱으로 로그인·운동 한 번·리포트

## 되돌리기와 주의

- `deploy.sh` 의 자동 롤백은 **이미지 태그만** 바꾸고 새 compose(8.4)를 그대로 쓴다 — MySQL 은 8.4 로 남는다. 안전하다.
- 위험한 것은 **이 PR 보다 옛 번들을 다시 배포**하는 것이다. 옛 compose 의 8.0.46 은 업그레이드된 데이터로 뜨지 못한다. 그래야 한다면 위 1번 덤프로 복구한다.
- `binlog_format` 은 8.4 에서 «폐지 예정» 경고가 붙지만 동작은 같다(`BinlogFormatStartupCheck` 가 계속 본다).

## 결정 로그

- 2026-12-12: 로컬 업그레이드 시험 2회, 플래그 제거로 제안. 머지·백업은 사람이.
