# 알람 대응 문서

Discord 알람의 «대응:» 링크가 이 문서의 해당 절을 엽니다. 절 제목은 알람 이름에서 `shadowfit-prod-`를 뺀 것입니다.

알람을 새로 만들면 여기에 같은 이름의 `###` 절을 추가합니다. 빠지면 `infra/terraform/lambda/test_alert_forwarder.py`가 실패합니다. 조건과 기준값은 [`infra/README.md`](../infra/README.md)의 알람 표와 `infra/terraform/`에 있습니다.

> 2026-12-24에 코드와 기존 문서를 읽고 썼습니다. 실제 장애에 써 본 절차는 아직 아닙니다. 써 보고 다른 점이 있으면 고칩니다.

## 먼저 볼 것

1. **여러 개가 함께 왔는지 봅니다.** `instance-status-check`나 `api-down`이 있으면 그것부터 봅니다. 나머지는 따라온 것일 수 있습니다.
2. **서버를 일부러 껐는지 확인합니다.** 끄면 `api-down`, `ai-down`, `backup-missing`, `outbox-metric-missing` 등이 옵니다. 정상입니다.
3. **방금 배포했는지 봅니다.** GitHub Actions의 «Deploy — prod 호스트»를 확인합니다. 되돌리는 방법은 [롤백](../infra/README.md#롤백)에 있습니다.
4. **전체 상태를 봅니다.** CloudWatch 대시보드 `shadowfit-prod-overview`를 엽니다.

아래 명령은 SSM으로 서버에 접속한 뒤 실행합니다.

```bash
docker ps
docker stats --no-stream
free -m
df -h / /mnt/shadowfit
```

로그가 많이 쏟아진 때에는 일부가 CloudWatch에 없을 수 있습니다. 로그 전송이 밀리면 앱을 멈추지 않고 로그를 버리게 되어 있습니다. 서버에서 `docker logs`도 함께 봅니다.

## 서비스가 안 됨

### api-down

밖에서 `https://api.<도메인>/health`가 실패합니다. 사용자가 앱을 쓸 수 없습니다.

1. `docker ps`에서 `shadowfit-edge`와 `shadowfit-backend`가 떠 있는지 봅니다.
2. 백엔드 문제면 `docker logs --tail 100 shadowfit-backend`를 봅니다.
3. `shadowfit-mysql`이 꺼져 있으면 `mountpoint /mnt/shadowfit`으로 데이터 디스크가 붙었는지 봅니다. 붙지 않았으면 MySQL은 일부러 시작하지 않습니다. 빈 DB로 뜨는 것을 막기 위해서입니다.
   - AWS 콘솔에서 데이터 볼륨이 서버에 연결됐는지 확인하고 `sudo mount -a`를 실행합니다.
   - `ls /mnt/shadowfit/mysql`에 파일이 보이면 `docker start shadowfit-mysql`을 실행합니다. 디스크를 붙여도 MySQL이 저절로 켜지지는 않습니다.
   - **`/mnt/shadowfit/mysql` 폴더를 직접 만들지 않습니다.** 만들면 MySQL이 빈 DB로 뜹니다.
4. 모두 정상이면 `docker logs --tail 100 shadowfit-edge`에서 인증서 오류를 찾고, 보안 그룹의 443 포트를 확인합니다.

### ai-down

밖에서 `https://ai.<도메인>/health`가 실패합니다. 운동 분석이 안 됩니다.

1. `docker ps`에서 `shadowfit-edge`, AI 앞단 nginx, `shadowfit-ai`가 떠 있는지 봅니다.
2. `docker logs --tail 100 shadowfit-ai`를 봅니다.
3. `container-oom`이 함께 왔으면 그 절을 봅니다.

### instance-status-check

앱이 아니라 EC2 서버의 문제입니다.

1. EC2 콘솔의 «상태 검사» 탭에서 시스템과 인스턴스 중 무엇이 실패했는지 봅니다.
2. `auto-recover`나 `auto-reboot`가 이미 동작했으면 5분쯤 기다립니다.
3. 돌아오지 않으면 인스턴스를 중지했다가 시작합니다. 데이터 디스크와 고정 IP는 남습니다. **인스턴스를 종료(삭제)하지 않습니다.**
4. 서버를 되살릴 수 없으면 [실제 복구](./21-backup-and-restore.md#실제-복구-호스트를-잃었을-때)로 갑니다.

### auto-recover

AWS 하드웨어 문제로 서버가 다른 하드웨어로 자동으로 옮겨집니다. 끝나면 `docker ps`로 컨테이너가 모두 떴는지 확인합니다.

### auto-reboot

OS가 멈춘 것으로 보여 서버가 자동으로 재부팅됐습니다.

1. `docker ps`로 컨테이너가 모두 떴는지 확인합니다.
2. 다시 울리면 EC2 콘솔의 «시스템 로그 가져오기»와 `journalctl -b -1 -p err`로 원인을 봅니다. 메모리가 모자랐는지 먼저 확인합니다.

### container-restarts

컨테이너가 저절로 다시 떴습니다. 그때 진행 중이던 운동이 끊겼을 수 있습니다. 배포로는 울리지 않습니다.

1. `journalctl -u shadowfit-host-metric --since '30 min ago'`에서 어느 컨테이너인지 찾습니다.
2. `docker inspect <이름> --format '{{.State.OOMKilled}} {{.State.ExitCode}}'`로 끝난 이유를 봅니다.
3. `docker logs --since 30m <이름>`에서 다시 뜨기 직전의 로그를 봅니다.
4. 백엔드의 `ExitCode`가 3이고 로그에 `OutOfMemoryError`가 있으면 JVM의 힙이 모자란 것입니다. 서버는 덤프를 남기고 스스로 다시 뜹니다. 아래 «백엔드 안을 들여다보기»의 순서로 봅니다.

### container-oom

메모리가 모자라 커널이 프로세스를 죽였습니다.

1. `journalctl -k | grep -i 'out of memory'`에서 무엇이 죽었는지 봅니다.
2. `docker stats --no-stream`과 `free -m`으로 지금 여유를 봅니다.
3. 반복되면 `infra/terraform/variables.tf`의 메모리 한도, AI 워커 수, 인스턴스 크기를 다시 정합니다.

### 백엔드 안을 들여다보기

운영 이미지에는 `jcmd`, `jmap`이 없습니다. 아래 방법은 서버를 멈추지 않습니다.

**응답이 멈췄을 때**: 스레드가 무엇을 기다리는지 로그에 찍습니다. 10초 간격으로 세 번 찍어 같은 곳에 머무는 스레드를 찾습니다.

```bash
docker exec shadowfit-backend sh -c 'kill -3 1'
docker logs --since 1m shadowfit-backend
```

`docker kill --signal=QUIT`는 쓰지 않습니다. 스레드는 찍히지만 Docker가 사람이 멈춘 컨테이너로 여겨, 다음에 서버가 죽어도 다시 띄우지 않습니다.

스레드 대부분이 `HikariPool.getConnection`에서 기다리면 DB 커넥션이 바닥난 것입니다.

먼저 누수 경고를 봅니다. 운영에서는 커넥션을 60초 넘게 쥔 코드의 위치가 로그에 남습니다. 아래 명령은 경고 시각과 빌려 간 코드의 자리를 한 줄씩 보여 줍니다.

```bash
docker logs --since 1h shadowfit-backend 2>&1 | awk '/leak detection triggered|reported leaked/ {
  at = match($0, /at com\.shadowfit[^\\]*/) ? substr($0, RSTART, RLENGTH) : "(돌려줌, 또는 우리 코드가 아님)"
  print substr($0, 16, 19), at }' | tail -20
```

나중에 돌려주면 로그에 `Previously reported leaked connection`이 남습니다. 그때는 새는 것이 아니라 오래 걸린 작업입니다. 경고가 없으면 스레드로 찾습니다. 많이 보이는 `CustomUserDetailsService`는 피해를 보는 쪽입니다. **기다리지 않는 스레드** 중 우리 서비스 코드에 있는 것을 찾습니다. 그런 스레드가 없으면 빌린 커넥션을 닫지 않은 것이므로, 오래 쉬는 연결의 마지막 쿼리를 봅니다.

```bash
docker exec shadowfit-mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -e "
  SELECT p.PROCESSLIST_TIME sec, LEFT(s.SQL_TEXT, 120) last_sql
  FROM performance_schema.threads p JOIN performance_schema.events_statements_current s USING (THREAD_ID)
  WHERE p.PROCESSLIST_COMMAND = \"Sleep\" ORDER BY sec DESC LIMIT 15"'
```

커넥션이 바닥나면 서버는 스스로 회복하지 않습니다. 위 내용을 남긴 뒤 `docker restart shadowfit-backend`로 다시 띄웁니다.

**메모리가 계속 늘 때**: 옆에 JDK 컨테이너를 잠깐 띄워 클래스별 개수를 봅니다. 늘고 있는지만 알 수 있고 누가 쥐고 있는지는 덤프를 봐야 합니다. 회원 정보는 나오지 않습니다. 세는 동안 전체 GC가 한 번 일어나 응답이 잠깐 멈춥니다. 시간을 두고 두 번 떠서 늘어난 클래스를 찾습니다.

```bash
docker run --rm --pid=container:shadowfit-backend --user 10001:10001 --cap-drop ALL --network none \
  eclipse-temurin:21-jdk jcmd 1 GC.class_histogram | head -40
```

**힙이 모자라 다시 떴을 때**: 덤프가 `backend_dump` 볼륨에 있습니다.

```bash
ls -la /var/lib/docker/volumes/*_backend_dump/_data
```

서버 안에서 요약합니다. 메모리를 쥔 경로가 클래스와 필드 이름으로만 나오고 회원 정보는 나오지 않습니다. 1~3분 걸리고 디스크를 500MB쯤 잠깐 씁니다. `free -m`의 `available`이 700MB보다 적으면 서버가 한가할 때 합니다.

```bash
DIAG=$(ls -dt /opt/shadowfit/releases/*/infra/host/diag | head -1)
DUMP=$(ls -d /var/lib/docker/volumes/*_backend_dump/_data)
docker run --rm --network none --cap-drop ALL --user 10001:10001 --memory 700m -v "$DUMP:/d:ro" -v "$DIAG:/s:ro" \
  eclipse-temurin:21-jdk java -Xmx300m /s/HeapOwners.java /d/backend.hprof.gz
```

- 덤프에는 회원 정보와 비밀값이 들어 있을 수 있습니다. 메신저, 이슈, 백업 버킷에 올리지 않습니다. 서버 밖으로 꺼내지 않고 위 방법으로 봅니다.
- 처음 것 하나만 남습니다. 다 봤으면 바로 지웁니다. 지워야 다음 덤프가 남습니다. 두면 7일 뒤 지워집니다.

## 오류와 느려짐

### http-5xx

백엔드가 서버 오류를 여러 번 돌려줬습니다.

1. `docker logs --since 10m shadowfit-backend`에서 ERROR를 찾습니다.
2. 로그의 `cid`를 Logs Insights의 저장 쿼리에 넣어 요청 하나를 끝까지 따라갑니다.
3. 배포 직후라면 롤백을 먼저 생각합니다.

### slow-response

평균 응답이 1초를 넘는 주소가 2분째 있습니다. 서버 오류가 하나도 없어도 울립니다.

1. `journalctl -u shadowfit-outbox-metric --since -10min | grep SlowestUriMs`에서 어느 주소인지 봅니다.
2. `/sessions` 아래의 주소면 AI 서버를 의심합니다. `docker stats --no-stream`으로 CPU를 보고, `ai-circuit-open`이 함께 왔으면 그 절을 봅니다.
3. 여러 주소가 함께 느리면 DB나 서버 전체를 봅니다. `free -m`과 `docker exec -it shadowfit-mysql mysql -u shadowfit -p shadowfit`의 `SHOW FULL PROCESSLIST`를 확인합니다.

AI 응답이 3초씩 늦어지면 종료 처리가 밀려, 실험에서는 약 12분 뒤부터 새 운동 시작이 막혔습니다. 사용자가 적어 1분에 5번 이상 불린 주소가 없으면 이 알람은 울리지 않습니다.

### ai-circuit-open

AI 호출이 계속 실패해 백엔드가 호출을 끊었습니다. 새로 시작한 운동은 분석되지 않습니다.

1. `docker ps`에서 `shadowfit-ai`가 떠 있는지, `docker logs --tail 100 shadowfit-ai`에 오류가 있는지 봅니다.
2. AI가 떠 있는데 계속 열려 있으면 느린 것일 수 있습니다. 호출이 5초를 넘으면 실패로 셉니다. `docker stats --no-stream`을 봅니다.
3. 방금 배포했으면 롤백을 먼저 생각합니다.

서킷은 다음 AI 호출이 성공해야 닫힙니다. 고친 뒤에도 알람이 남아 있으면 운동을 한 번 시작해 봅니다.

### log-errors

ERROR 로그가 갑자기 늘었습니다. CloudWatch Logs Insights의 저장 쿼리 `shadowfit-prod/최근 ERROR`에서 어느 컨테이너의 어떤 오류인지 봅니다. 사용자에게 영향이 없는 같은 줄이 반복된다면 로그 수준이나 기준값을 고칩니다.

### cpu-high

CPU가 오래 높습니다. 앱이 느려질 수 있습니다.

1. `docker stats --no-stream`으로 어느 컨테이너인지 봅니다.
2. AI 서버라면 동시에 운동하는 사람이 많은 것일 수 있습니다. 관리자 웹 «운동 세션»에서 확인합니다.
3. MySQL이라면 `docker exec -it shadowfit-mysql mysql -u shadowfit -p shadowfit`에서 `SHOW FULL PROCESSLIST`를 봅니다.

### cpu-credit-borrowing

서버가 기본으로 쓸 수 있는 양보다 CPU를 계속 더 쓰고 있습니다. 바로 느려지지는 않지만 계속되면 요금이 붙습니다. `cpu-high`와 같은 순서로 원인을 봅니다.

### cpu-credit-charged

CPU 추가 요금이 붙었습니다. 일시적이면 그냥 둡니다. 계속되면 `c7i.large`로 바꾸는 편이 쌀 수 있습니다([측정 결과](../loadtest/results/pose-frames-capacity-burstable-2026-12-17/)).

## 디스크

### disk-root

이미지, 로그, 서버 안 백업이 있는 디스크가 85%를 넘었습니다.

1. `docker system df`와 `du -sh /var/backups/shadowfit /var/lib/docker`로 무엇이 큰지 봅니다.
2. 우리 이미지가 많으면 `docker images`로 태그를 보고 옛것을 `docker rmi <이미지:태그>`로 지웁니다. 배포가 성공할 때마다 이미지별로 최근 5개만 남기므로, 그보다 많으면 배포 로그에서 «옛 이미지 정리 실패»를 찾습니다. `docker image prune`은 태그 없는 이미지만 지웁니다. 직전 버전까지 지우면 롤백할 때 다시 내려받습니다.
3. 백업을 지우기 전에 같은 파일이 S3에 있는지 확인합니다.

**`docker volume prune`과 `docker system prune --volumes`는 쓰지 않습니다.**

### disk-data

MySQL과 업로드 파일이 있는 디스크가 85%를 넘었습니다. 꽉 차면 DB에 쓸 수 없습니다.

1. `du -sh /mnt/shadowfit/*`로 무엇이 큰지 봅니다.
2. Terraform의 `data_volume_gb`를 늘려 적용하고, 서버에서 파일 시스템을 늘립니다.

**MySQL 폴더의 파일을 직접 지우지 않습니다.** binlog도 마찬가지입니다.

## 백업

백업 알람이 와도 서비스는 정상입니다. 다만 그 사이에 서버를 잃으면 데이터를 더 많이 잃습니다. 자세한 내용은 [백업·복구](./21-backup-and-restore.md)에 있습니다.

### backup-missing

26시간 동안 MySQL 백업이 성공하지 않았습니다.

1. `journalctl -u shadowfit-backup -n 50`에서 실패한 이유를 봅니다.
2. 고친 뒤 `sudo systemctl start shadowfit-backup.service`로 지금 백업합니다.
3. S3에 오늘 날짜의 덤프가 있는지 봅니다.

### binlog-ship-missing

30분 동안 변경 기록(binlog)이 S3로 가지 않았습니다. `journalctl -u shadowfit-binlog-ship -n 50`을 보고, 고친 뒤 `sudo systemctl start shadowfit-binlog-ship.service`를 실행합니다.

### files-backup-missing

30분 동안 사진과 영상이 S3로 가지 않았습니다. `journalctl -u shadowfit-files-backup -n 50`을 보고, 고친 뒤 `sudo systemctl start shadowfit-files-backup.service`를 실행합니다.

### snapshot-missing

30시간 동안 데이터 디스크 스냅숏이 만들어지지 않았습니다. 이 설정을 처음 적용한 날에도 한 번 울리고, 다음 날 새벽 첫 스냅숏이 끝나면 풀립니다.

1. AWS 콘솔의 EC2 «Lifecycle Manager»에서 정책이 켜져 있는지와 최근 오류를 봅니다.
2. 데이터 디스크의 `Name` 태그가 정책의 대상 태그와 같은지 봅니다.
3. 덤프와 binlog 백업이 정상인지 확인합니다. 정상이면 급하지 않습니다.

### restore-verify-stale

8일 동안 백업을 실제로 되살려 보는 확인이 성공하지 않았습니다. 백업 파일이 있어도 못 쓰는 것일 수 있습니다.

1. `journalctl -u shadowfit-restore-verify -n 50`을 봅니다.
2. `sudo systemctl start shadowfit-restore-verify.service`로 다시 확인합니다.
3. 또 실패하면 새로 백업하고 그 파일로 확인합니다.

## 데이터

### outbox-failed-new

다른 서버에 알리는 일이 재시도를 모두 쓰고 실패했습니다. 탈퇴 회원의 데이터 삭제가 포함될 수 있어 그냥 두면 안 됩니다.

1. 관리자 웹 «전송 실패»에서 실패 원인을 봅니다.
2. AI 서버가 잠깐 멈췄던 것이라면 회복된 뒤 다시 보냅니다.
3. 다시 보내도 실패하면 백엔드 로그에서 같은 시각의 오류를 봅니다.

### outbox-metric-missing

서버가 지표를 15분째 올리지 못합니다. 이 동안 신고, 문의, 5xx, 전송 실패 알람도 울리지 않습니다.

1. `systemctl list-timers 'shadowfit-*'`에 `shadowfit-outbox-metric.timer`가 있는지 봅니다.
2. `journalctl -u shadowfit-outbox-metric -n 50`을 봅니다.
3. 백엔드가 떠 있는지 봅니다. 지표를 백엔드에서 읽습니다.

### data-rule-violations

있으면 안 되는 데이터가 있습니다. 하루 한 번 검사하므로 고쳐도 다음 검사까지 알람이 남습니다.

1. 백엔드 로그에서 «데이터 규칙 위반»을 찾아 어떤 규칙인지 봅니다.
2. 탈퇴 회원 삭제가 늦어진 것이면 먼저 처리합니다.
3. **DB를 직접 고치기 전에 백업합니다.**

### orphan-files

DB가 가리키지 않는 사진이나 영상이 생겼습니다. 탈퇴한 회원의 사진일 수 있습니다. 백엔드 로그에서 «파일과 DB 가 어긋난다»와 «삭제 실패»를 찾습니다. 사용자 파일이라 자동으로 지우지 않습니다. 목록을 확인한 뒤 사람이 지웁니다.

### reference-unfinished

운동 기준 영상 처리가 실패했거나 1시간 넘게 멈췄습니다. 관리자 웹 «운동 종목»의 상세 화면에서 실패 사유를 보고 영상을 다시 올립니다.

## 관리자가 답할 것

### moderation-pending

새 신고가 왔습니다. 관리자 웹 «신고 검수»에서 복구하거나 삭제합니다. 24시간 안에 처리하기로 했습니다.

### moderation-overdue

신고 하나가 12시간 넘게 기다리고 있습니다. 관리자 웹 «신고 검수»에서 가장 오래된 것부터 처리합니다.

### inquiry-pending

새 문의가 왔습니다. 관리자 웹 «문의»에서 답합니다.

### inquiry-overdue

문의 하나가 24시간 넘게 답을 받지 못했습니다. 관리자 웹 «문의»에서 가장 오래된 것부터 답합니다.

## 알림 자체의 문제

### alert-forwarder-errors

알람을 Discord로 보내는 Lambda가 실패했습니다. **다른 알람도 오지 않고 있을 수 있어** 이 알람만 이메일로 옵니다.

1. AWS 콘솔의 CloudWatch에서 지금 울리고 있는 알람을 직접 봅니다.
2. `aws logs tail /aws/lambda/shadowfit-prod-alert-forwarder --since 1h`에서 오류를 봅니다.
3. `ParameterNotFound`면 웹훅 주소가 등록되지 않은 것이고, HTTP 404면 Discord에서 웹훅이 지워진 것입니다. [등록 방법](../infra/README.md#알람-outbox-failed)을 봅니다.
