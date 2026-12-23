#!/bin/bash
# 소스 박스(db1) — MySQL 소스를 한 번 띄우고, 쓰기·하트비트 프로시저를 만들어 둔다.
# 지휘는 리플리카 박스(db2)의 rig.sh 가 한다. 이 박스는 S3 의 DONE 표시를 보면 내려간다.
# 대문자 자리표시자(골뱅이 두 쌍)는 launch.sh 가 채운다.
set -uo pipefail
RUN_ID=@@RUN_ID@@
CAP_MIN=@@CAP_MIN@@
PW=@@PW@@
S3=s3://shadowfit-measure-055447613012/shadowfit/$RUN_ID
LOG=/root/round.log
exec > >(tee -a "$LOG") 2>&1
up() { aws s3 cp "$LOG" "$S3/db1.round.log" --only-show-errors || true; }
finish() { echo "== finish: $1 ($(date -Is))"; up; shutdown -h now; }
echo "== start $(date -Is) RUN_ID=$RUN_ID CAP_MIN=$CAP_MIN"
( sleep $((CAP_MIN * 60)); echo "상한 ${CAP_MIN}분 도달 — 끈다"; finish CAP ) &
( while sleep 30; do aws s3 ls "$S3/DONE" >/dev/null 2>&1 && finish DONE_MARK; done ) &

dnf -y -q install docker >/dev/null || finish PKG_FAIL
systemctl enable --now docker || finish DOCKER_FAIL
docker pull -q mysql:8.0 || finish PULL_FAIL

# 관리 포트(33062)를 따로 연다 — 지휘·감시 연결은 이 포트로 붙어서, 3306 만 끊는 단절에 영향받지 않는다.
# «Claude 선택(사용자 미확정)»: 감시 경로를 복제 경로와 분리한 것. 실제 운영에서 감시 서버가
#   소스에 닿을 수 있다는 가정이다(소스·리플리카 사이 경로만 끊긴 장애).
# admin-address 는 와일드카드(0.0.0.0)를 받지 않는다(MY-013291, 1차 시도가 이것으로 죽음) → 사설 IP 를 넣는다
TOK=$(curl -s -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')
MYIP=$(curl -s -H "X-aws-ec2-metadata-token: $TOK" http://169.254.169.254/latest/meta-data/local-ipv4)
[ -n "$MYIP" ] || finish NO_IP
docker run -d --name mdb --network host -e MYSQL_ROOT_PASSWORD="$PW" -v mvol:/var/lib/mysql mysql:8.0 \
  --server-id=1 --log-bin=binlog --binlog-format=ROW --gtid-mode=ON --enforce-gtid-consistency=ON \
  --innodb-flush-log-at-trx-commit=1 --sync-binlog=1 --innodb-buffer-pool-size=1G \
  --admin-address="$MYIP" --admin-port=33062 >/dev/null || finish RUN_FAIL
q() { docker exec -i -e MYSQL_PWD="$PW" mdb mysql -uroot -h127.0.0.1 -P3306 -N -s; }
for _ in $(seq 1 120); do [ "$(echo 'SELECT 1;' | q 2>/dev/null)" = 1 ] && break; sleep 2; done
[ "$(echo 'SELECT 1;' | q 2>/dev/null)" = 1 ] || finish MYSQL_NOT_UP

q <<'SQL' || finish SETUP_FAIL
CREATE USER 'repl'@'%' IDENTIFIED BY 'replpw';
GRANT REPLICATION SLAVE ON *.* TO 'repl'@'%';
CREATE DATABASE probe;
CREATE TABLE probe.t  (id BIGINT AUTO_INCREMENT PRIMARY KEY, pad VARCHAR(100) NOT NULL, at DATETIME(6) NOT NULL);
CREATE TABLE probe.hb (id TINYINT PRIMARY KEY, ts DATETIME(6) NOT NULL);
CREATE TABLE probe.ctl (id TINYINT PRIMARY KEY, run TINYINT NOT NULL);
INSERT INTO probe.ctl VALUES (1, 0);
DELIMITER //
-- 쓰기: 20행짜리 INSERT 를 10ms 쉬며 반복 (사례 2의 «초당 약 2,000행» 에 맞추려는 값)
-- «Claude 선택(사용자 미확정)»: 20행·10ms. 실제 초당 행 수는 결과에 따로 적는다.
-- 프로시저 안의 NOW() 는 호출 시각에 고정되므로 SYSDATE(6) 를 쓴다.
CREATE PROCEDURE probe.writer()
BEGIN
  WHILE (SELECT run FROM probe.ctl WHERE id = 1) = 1 DO
    INSERT INTO probe.t (pad, at) VALUES
      (REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),
      (REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),
      (REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),
      (REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),
      (REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6)),(REPEAT('x',100),SYSDATE(6));
    DO SLEEP(0.01);
  END WHILE;
END//
-- 하트비트: 소스가 0.5초마다 자기 시각을 써 넣는다. 리플리카에 반영된 값과 소스 현재 시각의 차가 지연이다.
-- «Claude 선택(사용자 미확정)»: 0.5초 간격.
CREATE PROCEDURE probe.beat()
BEGIN
  WHILE (SELECT run FROM probe.ctl WHERE id = 1) = 1 DO
    REPLACE INTO probe.hb VALUES (1, SYSDATE(6));
    DO SLEEP(0.5);
  END WHILE;
END//
DELIMITER ;
REPLACE INTO probe.hb VALUES (1, SYSDATE(6));
SQL

{ echo "instance_type=$(curl -s -H "X-aws-ec2-metadata-token: $(curl -s -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')" http://169.254.169.254/latest/meta-data/instance-type)";
  nproc; free -m; uname -r; docker --version; echo 'SELECT @@version;' | q; } > /root/box.txt
aws s3 cp /root/box.txt "$S3/db1.box.txt" --only-show-errors
aws s3 cp - "$S3/READY.db1" <<< "$(date -Is)"
echo "== ready $(date -Is)"
up
wait
