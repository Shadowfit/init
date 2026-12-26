#!/usr/bin/env bash
# C2 캐시와 로그인 시도 제한을 Redis 로 옮기기 (이슈 1210) — 시험용 EC2(t3.medium) 한 대에서 root 로. rig.sh setup | rig.sh <팔> <판>
#   one         백엔드 1대, 서버 메모리(지금 구조) — 기준이 되는 값
#   two         백엔드 2대, 서버 메모리
#   redis       백엔드 2대, Redis. 도중에 Redis 를 죽였다가 살린다(연결 거부). 안 되는 동안 캐시는 DB, 횟수 제한은 서버 메모리
#   redispause  redis 와 같은데 죽이는 대신 멈춘다(응답 없음)
#   naive       Spring 기본 그대로 옮긴 것(대비 없음). Redis 를 죽였다가 살린다
# Claude 선택(사용자 미확정): 5판, 조회 부하, 기준 좌표 300프레임. k8s-lab 대신 같은 이미지의 컨테이너 두 개로 했다.
set -euo pipefail; HERE=$(cd "$(dirname "$0")" && pwd); W=/root/c2; OUT=$W/out; REPO=/root/init; PW=rigonly; S="c2-a c2-b c2-mysql c2-redis"; mkdir -p $OUT
sql(){ docker exec -i c2-mysql mysql -h127.0.0.1 -uroot -p$PW -N shadowfit "$@" 2> >(grep -v 'Using a password' >&2); }
be(){ docker run -d --name c2-$1 --network ops-lab-c2 --memory 1024m -p 127.0.0.1:$2:8080 -p 127.0.0.1:$3:9090 -e SPRING_PROFILES_ACTIVE=prod -e TZ=Asia/Seoul -e JAVA_OPTS=-XX:MaxRAMPercentage=75.0 \
    -e DB_HOST=c2-mysql -e DB_NAME=shadowfit -e DB_USERNAME=root -e DB_PASSWORD=$PW -e INTERNAL_API_TOKEN=rig-only-token -e AI_SERVER_HOST=no-ai -e JWT_SECRET="$(cat /root/a1/jwt)" \
    -e LAB_STORE=$store -e LAB_FALLBACK=$fb -e MANAGEMENT_HEALTH_REDIS_ENABLED=$health -e SPRING_DATA_REDIS_HOST=c2-redis -e SPRING_DATA_REDIS_TIMEOUT=500ms -e SPRING_DATA_REDIS_CONNECT_TIMEOUT=500ms \
    -e SECURITY_RATE_LIMIT_IP_PER_WINDOW=100000 -e CORS_ALLOWED_ORIGINS=http://localhost c2-backend:rig >/dev/null; }
ok(){ for _ in $(seq 240); do curl -fs -m 3 http://127.0.0.1:$1/actuator/health >/dev/null 2>&1 && return 0; sleep 1; done; docker logs --tail 40 $2; return 1; }
if [ $1 = setup ]; then bash $HERE/../a1-disk-full/rig.sh setup; rm -rf $W/src; cp -r $REPO $W/src; python3 $HERE/patch.py $W/src
  (cd $W/src && docker build -t c2-backend:rig -f backend/Dockerfile . > $W/build.log 2>&1) || { grep -E 'error|ERROR' $W/build.log | head -20; exit 1; }
  docker pull -q redis:8-alpine; { git -C $REPO rev-parse HEAD; docker run --rm redis:8-alpine redis-server --version; free -m | sed -n 2p; } > $OUT/manifest.txt; exit; fi
arm=$1; D=$OUT/$arm-$2; mkdir $D; docker rm -f $S >/dev/null 2>&1 || true; docker network inspect ops-lab-c2 >/dev/null 2>&1 || docker network create ops-lab-c2 >/dev/null
store=memory fb=on health=false; case $arm in redis|redispause) store=redis;; naive) store=redis fb=off health=true;; esac
docker run -d --name c2-mysql --network ops-lab-c2 -e MYSQL_ROOT_PASSWORD=$PW -e MYSQL_DATABASE=shadowfit -e TZ=Asia/Seoul -v "$REPO/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro" mysql:8.4.13 \
  --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M >/dev/null
for _ in $(seq 180); do echo 'select 1' | sql >/dev/null 2>&1 && break; sleep 1; done
[ $store = memory ] || docker run -d --name c2-redis --network ops-lab-c2 redis:8-alpine >/dev/null
be a 8081 9091; ok 9091 c2-a; [ $arm = one ] || { be b 8082 9092; ok 9092 c2-b; }
sql -e "INSERT INTO exercise_references (exercise_id,timestamp_sec,joint_coordinates) WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i<299), p(j) AS (SELECT 0 UNION ALL SELECT j+1 FROM p WHERE j<32)
  SELECT 1, i/10, (SELECT JSON_ARRAYAGG(JSON_OBJECT('index',j,'x',ROUND(0.3+j/90+i/9000,5),'y',ROUND(0.1+j/45,5),'z',-0.10234,'visibility',0.98765)) FROM p) FROM n; UPDATE exercises SET analysis_supported=1 WHERE id=1"
python3 $HERE/probe.py $D $arm
for c in c2-a c2-b; do docker logs $c 2>&1 | grep -E 'WARN|ERROR' | cut -c1-300 | head -400 > $D/$c.log || true; done
docker rm -f $S >/dev/null 2>&1 || true; touch $D/DONE; echo "판 끝 $arm-$2"
