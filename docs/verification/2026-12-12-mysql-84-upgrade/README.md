# MySQL 8.0.46 → 8.4.13 제자리 업그레이드 시험 (2026-12-12)

로컬 Docker 29.1.3(Windows). `upgrade-test.sh` — 8.0.46 으로 데이터를 넣고 정상 종료한 뒤 같은 볼륨으로 8.4.13 을 띄운다.

| 파일 | 내용 |
|---|---|
| `result-with-flag.txt` | 운영 플래그 그대로(`--skip-character-set-client-handshake` 포함). 업그레이드는 끝났지만 **기동 거부**. 1단계 접속 오류는 시험 스크립트가 초기화 중에 붙은 탓(2차에서 TCP 대기로 고침) |
| `result-without-flag.txt` | 그 플래그만 뺌. 기동·문자셋·binlog·앱 계정·데이터 정상 |

한계: 빈 DB 에 행 하나라 운영 데이터 양의 업그레이드 시간은 재지 않았다. 판단은 [`../../decisions/mysql-8.4-upgrade.md`](../../decisions/mysql-8.4-upgrade.md).
