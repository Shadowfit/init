#!/usr/bin/env bash
# 8.0.46 데이터 볼륨을 8.4.13 으로 그대로 올려 본다(운영 compose 와 같은 command 플래그).
set -u
V=sf-mysql84-test-vol; C=sf-mysql84-test
OLD=mysql:8.0.46@sha256:7dcddc01f13bab2f15cde676d44d01f61fc9f99fe7785e86196dfc07d358ae2b
NEW=mysql:8.4.13@sha256:32e5836cf9530d670b55a27114f647c7d6bca27efacb87b47f83b41e7362c378
FLAGS="--character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M"  # 1차는 --skip-character-set-client-handshake 도 있었다
cleanup(){ docker rm -f $C >/dev/null 2>&1; docker volume rm $V >/dev/null 2>&1; }
cleanup
wait_ready(){ for i in $(seq 1 120); do docker exec $C mysql -h127.0.0.1 -uroot -ptestpw -N -e "SELECT 1" >/dev/null 2>&1 && return 0; docker ps -q -f name=$C | grep -q . || return 1; sleep 3; done; return 1; }
echo "== 1) 8.0.46 기동"
docker run -d --name $C -v $V:/var/lib/mysql -e MYSQL_ROOT_PASSWORD=testpw -e MYSQL_DATABASE=shadowfit -e MYSQL_USER=app -e MYSQL_PASSWORD=apppw $OLD $FLAGS >/dev/null
wait_ready || { echo "8.0 기동 실패"; docker logs $C 2>&1 | tail -20; cleanup; exit 1; }
docker exec $C mysql -uapp -papppw shadowfit -e "CREATE TABLE t(id BIGINT PRIMARY KEY, name VARCHAR(20)) ; INSERT INTO t VALUES (1,'한글😀'); SELECT user,plugin FROM mysql.user WHERE user='app';" 2>/dev/null || docker exec $C mysql -uroot -ptestpw -e "SELECT user,plugin FROM mysql.user" 2>&1 | tail -5
docker exec $C mysql -uroot -ptestpw -N -e "SELECT user,plugin FROM mysql.user WHERE user IN ('app','root')" 2>/dev/null
echo "== 2) 정상 종료 후 8.4.13 으로 같은 볼륨"
docker stop -t 60 $C >/dev/null && docker rm $C >/dev/null
docker run -d --name $C -v $V:/var/lib/mysql -e MYSQL_ROOT_PASSWORD=testpw $NEW $FLAGS >/dev/null
if wait_ready; then
  echo "8.4 기동 OK"
  docker exec $C mysql -uroot -ptestpw -N -e "SELECT VERSION(); SELECT @@log_bin, @@binlog_format, @@character_set_server, @@collation_server;" 2>/dev/null
  echo "-- 앱 계정으로 접속·데이터"
  docker exec $C mysql -uapp -papppw shadowfit -N -e "SELECT * FROM t; SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED; INSERT INTO t VALUES (2,'rc');" 2>&1 | grep -v Warning
else
  echo "8.4 기동 실패"
fi
echo "-- 로그(경고·오류·업그레이드)"
docker logs $C 2>&1 | grep -iE "warning|error|upgrad|deprecat|handshake" | grep -v "root@localhost is created with an empty" | head -25
cleanup
