#!/usr/bin/env bash
# B5 DB 계정 나누기 (이슈 1206) — 시험용 EC2 한 대에서 root 로 돌린다.
#   rig.sh flow  <팔> <판>        실제 백엔드·AI 이미지로 새 DB 에서 기동 → 사용 흐름 점검 → 새벽 파티션 작업·감시 작업을 불러 본다
#   rig.sh tests <팔> <판> mysql|all  저장소의 백엔드 시험을 그 계정 구성으로 돌린다(실 MySQL 시험만 / 전부)
# 팔은 grants.sh. Claude 선택(사용자 미확정): 팔 구성, 3판, 파티션 작업을 기동 4분 뒤로 당긴 것.
set -euo pipefail; HERE=$(cd "$(dirname "$0")" && pwd); W=/root/b5; OUT=$W/out; REPO=/root/init; PW=rigonly; S="b5-mysql b5-ai b5-nginx b5-backend"; mkdir -p $OUT
source "$HERE/grants.sh"
root(){ docker exec -i b5-mysql mysql -h127.0.0.1 -uroot -p$PW -N "$@" 2> >(grep -v 'Using a password' >&2); }
parts(){ echo "SELECT GROUP_CONCAT(partition_name ORDER BY partition_ordinal_position) FROM information_schema.partitions WHERE table_schema='shadowfit' AND table_name='pose_data'" | root; }

flow(){ local arm=$1 D=$OUT/flow-$1-$2 m1 m2 n; mkdir $D; docker rm -f $S >/dev/null 2>&1 || true; docker network inspect b5 >/dev/null 2>&1 || docker network create b5 >/dev/null
  local c=(--network b5 --restart unless-stopped --stop-timeout 60)
  docker run -d --name b5-mysql "${c[@]}" -e MYSQL_ROOT_PASSWORD=$PW -e MYSQL_DATABASE=shadowfit -e MYSQL_USER=app -e MYSQL_PASSWORD=$PW -e TZ=Asia/Seoul \
    -v "$REPO/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro" mysql:8.4.13 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M >/dev/null
  for _ in $(seq 180); do echo 'select 1' | root >/dev/null 2>&1 && break; sleep 1; done
  { echo "CREATE USER 'migrator'@'%' IDENTIFIED BY '$PW'; GRANT ALL ON shadowfit.* TO 'migrator'@'%';"; grants $arm shadowfit; echo "SET GLOBAL log_output='TABLE'; SET GLOBAL general_log=ON;"; } | root
  echo "SHOW GRANTS FOR 'app'@'%'" | root > $D/grants.txt
  m1=$(( ($(date +%s)/60 + 4) % 60 )); m2=$(( (m1 + 1) % 60 ))
  docker run -d --name b5-ai --network-alias shadowfit-ai "${c[@]}" --memory 1630m -e DEBUG=false -e TZ=Asia/Seoul -e LOG_FORMAT=json -e MALLOC_ARENA_MAX=2 \
    -e INTERNAL_API_TOKEN=rig-only-token -e CORS_ORIGINS='[]' -e POSE_MODEL_COMPLEXITY=1 -e AI_WORKER_COUNT=2 a2-ai:rig >/dev/null
  docker run -d --name b5-nginx "${c[@]}" -p 127.0.0.1:8000:8000 -v "$REPO/nginx-ai/default.conf:/etc/nginx/conf.d/default.conf:ro" nginx:1.31.0-alpine >/dev/null
  docker run -d --name b5-backend --network-alias shadowfit-backend "${c[@]}" --memory 1024m -p 127.0.0.1:8080:8080 -p 127.0.0.1:9090:9090 \
    -e SPRING_PROFILES_ACTIVE=prod -e TZ=Asia/Seoul -e JAVA_OPTS=-XX:MaxRAMPercentage=75.0 -e DB_HOST=b5-mysql -e DB_NAME=shadowfit -e DB_USERNAME=app -e DB_PASSWORD=$PW \
    $([ $arm = one ] || echo "-e SPRING_FLYWAY_USER=migrator -e SPRING_FLYWAY_PASSWORD=$PW") \
    -e SPRING_APPLICATION_JSON="{\"pose-data.partition.check-cron\":\"0 $m1 * * * *\",\"data-rule-monitor.cron\":\"0 $m2 * * * *\"}" \
    -e INTERNAL_API_TOKEN=rig-only-token -e AI_SERVER_HOST=shadowfit-ai -e AI_CHANNEL_POOL_SIZE=2 -e JWT_SECRET="$(cat /root/a1/jwt)" -e CORS_ALLOWED_ORIGINS=http://localhost -e AUTH_RATE_LIMIT_ENABLED=false a1-backend:rig >/dev/null
  for _ in $(seq 200); do curl -fs -m 3 http://127.0.0.1:9090/actuator/health >/dev/null 2>&1 && curl -fs -m 3 http://127.0.0.1:8000/health >/dev/null 2>&1 && break; sleep 1; done
  curl -s -m 3 http://127.0.0.1:9090/actuator/health > $D/health.json || true
  parts > $D/parts-before.txt
  (python3 "$REPO/infra/host/smoke/smoke_user_flow.py" --spring http://127.0.0.1:8080 --ai http://127.0.0.1:8000 && echo 통과 || echo 실패) > $D/flow.txt 2>&1
  while [ "$(date +%-M)" != $m2 ]; do sleep 2; done; sleep 20
  parts > $D/parts-after.txt
  curl -s -m 5 http://127.0.0.1:9090/actuator/prometheus | grep '^shadowfit_data_rule_violations' > $D/rules.txt || true
  echo "SELECT DISTINCT LEFT(REPLACE(REPLACE(argument,'\n',' '),'\t',' '),400) FROM mysql.general_log WHERE user_host LIKE 'app%' AND command_type IN ('Query','Execute')" | root > $D/statements.txt
  echo "SELECT DISTINCT LEFT(REPLACE(argument,'\n',' '),80) FROM mysql.general_log WHERE user_host LIKE 'migrator%' AND command_type IN ('Query','Execute')" | root > $D/migrator.txt
  docker logs b5-backend 2>&1 | grep -iE 'denied|파티션|partition|ERROR' | cut -c1-500 > $D/backend.log || true
  docker rm -f $S >/dev/null; touch $D/DONE; echo "판 끝 flow-$arm-$2 $(tail -1 $D/flow.txt) $(cat $D/parts-after.txt)"; }

tests(){ local arm=$1 D=$OUT/tests-$4-$1-$2 T=(); mkdir $D
  [ -d $W/src ] || { cp -r $REPO $W/src; python3 "$HERE/patch.py" $W/src; }
  [ $4 = all ] || for f in $(grep -rlE 'extends MySqlContainerSupport' $W/src/backend/src/test); do T+=(--tests "*.$(basename $f .java)"); done
  local t=$SECONDS rc=0; (cd $W/src && LAB_ARM=$arm JAVA_HOME=$(ls -d /usr/lib/jvm/java-21*corretto* | head -1) bash gradlew :backend:test --no-daemon --rerun-tasks --continue "${T[@]}" > $D/gradle.log 2>&1) || rc=$?
  cp -r $W/src/backend/build/test-results/test $D/xml; tail -c 200000 $D/gradle.log > $D/g && mv $D/g $D/gradle.log; echo "$rc $((SECONDS-t))초" > $D/rc.txt; touch $D/DONE; echo "판 끝 tests-$4-$arm-$2 종료 코드 $rc $((SECONDS-t))초"; }
case $1 in flow) flow $2 $3;; tests) tests $2 $3 x $4;; *) exit 1;; esac
