# MySQL 8.0.46 → 8.4.13 올리기

- 상태: PR로 제안(2026-12-12). 머지하면 **다음 자동 배포에서 운영 DB를 업그레이드합니다.**
- 관련: tasks/38 보안·운영 점검(«MySQL 8.0 지원 종료»), `docker-compose.prod.yml` mysql 서비스

## 올리는 이유

MySQL 8.0은 2026-04에 지원이 끝나 보안 수정이 더 나오지 않습니다. 8.4는 다음 LTS이고 8.0에서 바로 올릴 수 있습니다.

## 로컬에서 올려 보고 기동을 막는 플래그를 찾았습니다

[`../verification/2026-12-12-mysql-84-upgrade/upgrade-test.sh`](../verification/2026-12-12-mysql-84-upgrade/upgrade-test.sh): 운영 compose와 같은 `command` 플래그로 8.0.46에 데이터를 넣고, 정상 종료한 뒤 **같은 볼륨**으로 8.4.13을 띄웁니다.

| 시험 | 결과 |
|---|---|
| 1차(운영과 같은 플래그) | 데이터 사전·서버 업그레이드는 **끝난 뒤** `unknown option '--skip-character-set-client-handshake'`로 **기동 거부** |
| 2차(그 플래그만 뺌) | 8.4.13 기동, `utf8mb4`/`utf8mb4_unicode_ci`, `binlog_format=ROW`, 앱 계정 접속, 한글·이모지 행 그대로, READ COMMITTED 쓰기 됨 |

1차처럼 되면 위험합니다. 업그레이드가 디스크에 반영된 뒤 멈추기 때문에 **8.4로도 뜨지 않고 8.0으로도 돌아갈 수 없습니다**(8.0은 8.4 데이터 사전을 읽지 못합니다). 그래서 이 PR에서 운영·dev compose·Testcontainers에 있던 플래그를 모두 뺐습니다.

이 플래그는 클라이언트가 요청한 문자셋을 무시하고 서버 문자셋을 쓰게 합니다. 빼도 되는 이유는 다른 설정이 같은 역할을 하기 때문입니다. JDBC URL의 `characterEncoding=UTF-8`(Connector/J가 utf8mb4로 바꿉니다)과 `mysql/my.cnf`의 `[client] default-character-set=utf8mb4`·`init-connect`입니다.

인증도 문제가 없습니다. 8.4는 `mysql_native_password`를 기본으로 끄지만, 운영 계정은 8.0 이미지가 만들어 이미 `caching_sha2_password`를 씁니다(1차·2차 모두 `mysql.user` 확인). JDBC URL에 `allowPublicKeyRetrieval=true`가 있어 그대로 접속됩니다.

## 머지 전에 사람이 할 일 (되돌릴 수 없습니다)

1. **새 백업**: 호스트에서 `/opt/shadowfit/backup/mysql-backup.sh`를 한 번 실행하고 S3에 올라갔는지 확인합니다(docs/21). 업그레이드한 뒤 8.0으로 돌아가려면 **8.0 컨테이너를 새 볼륨으로 띄우고 이 덤프를 복구**하는 방법밖에 없습니다.
2. 사용자가 적은 시간에 머지합니다. 업그레이드하는 동안 API가 멈춥니다(로컬 빈 DB에서 약 90초, 운영은 데이터가 많을수록 더 걸립니다). `deploy.sh`의 `wait_healthy`는 300초까지 기다립니다.

## 배포 뒤 확인

- `docker logs shadowfit-mysql | grep -E "upgrade|ERROR"`: `Server upgrade from '80046' to '80413' completed`
- `docker exec shadowfit-mysql mysql -uroot -p -e "SELECT VERSION()"` → 8.4.13
- 백엔드 기동 로그의 «binlog 형식 확인 — log_bin=1 binlog_format=ROW»(`BinlogFormatStartupCheck`)
- 앱으로 로그인·운동 한 번·리포트

## 되돌리기와 주의

- `deploy.sh`의 자동 롤백은 **이미지 태그만** 바꾸고 새 compose(8.4)를 그대로 씁니다. MySQL은 8.4로 남으므로 안전합니다.
- **이 PR보다 오래된 번들을 다시 배포하면 위험합니다.** 옛 compose의 8.0.46은 업그레이드된 데이터로 뜨지 못합니다. 꼭 배포해야 한다면 위 1번 덤프로 복구합니다.
- 8.4에서는 `binlog_format`에 «폐지 예정» 경고가 나오지만 동작은 같습니다(`BinlogFormatStartupCheck`로 계속 확인합니다).

## 결정 로그

- 2026-12-12: 로컬에서 업그레이드를 2회 시험하고 플래그를 빼자고 제안. 머지·백업은 사람이 합니다.
