#!/usr/bin/env bash
# C1 서버가 2대면 모임 실시간 알림이 빠지나 (이슈 1209) — 시험용 EC2(t3.medium) 한 대에서 root 로. rig.sh setup | rig.sh <팔> <판>
#   one        백엔드 1대(지금 구조) — 대조군
#   two        백엔드 2대, 서버 사이 전달 없음
#   redis      백엔드 2대 + Redis 로 전달(patch.py 의 시험용 구현)
#   redisdown  redis 와 같은데 20~35초에 Redis 를 죽였다 살린다
# 모임 10개 × 4명. 모임마다 두 명은 A, 두 명은 B 서버에 붙는다(one 은 모두 A). 60초 동안 초당 10건, 보내는 사람은 돌아가며 바뀐다.
# Claude 선택(사용자 미확정): 모임·사람 수, 발행 속도, 5판, Redis 중단 15초. k8s-lab 대신 같은 이미지의 컨테이너 두 개로 했다 — 연결이 서버별로 갈리는 조건은 같다.
set -euo pipefail; HERE=$(cd "$(dirname "$0")" && pwd); W=/root/c1; OUT=$W/out; REPO=/root/init; PW=rigonly; S="c1-a c1-b c1-mysql c1-redis"; mkdir -p $OUT
sql(){ docker exec -i c1-mysql mysql -h127.0.0.1 -uroot -p$PW -N shadowfit "$@" 2> >(grep -v 'Using a password' >&2); }
be(){ docker run -d --name c1-$1 --network ops-lab-c1 --memory 1024m -p 127.0.0.1:$2:8080 -p 127.0.0.1:$3:9090 -e SPRING_PROFILES_ACTIVE=prod -e TZ=Asia/Seoul -e JAVA_OPTS=-XX:MaxRAMPercentage=75.0 \
    -e DB_HOST=c1-mysql -e DB_NAME=shadowfit -e DB_USERNAME=root -e DB_PASSWORD=$PW -e INTERNAL_API_TOKEN=rig-only-token -e AI_SERVER_HOST=no-ai -e JWT_SECRET="$(cat /root/a1/jwt)" \
    -e SPRING_DATA_REDIS_HOST=c1-redis -e SPRING_DATA_REDIS_TIMEOUT=500ms -e SPRING_DATA_REDIS_CONNECT_TIMEOUT=500ms \
    -e CORS_ALLOWED_ORIGINS=http://localhost -e AUTH_RATE_LIMIT_ENABLED=false $4 >/dev/null; }
ok(){ for _ in $(seq 240); do curl -fs -m 3 http://127.0.0.1:$1/actuator/health >/dev/null 2>&1 && return 0; sleep 1; done; docker logs --tail 40 $2; return 1; }
if [ $1 = setup ]; then bash $HERE/../a1-disk-full/rig.sh setup; rm -rf $W/src; cp -r $REPO $W/src; python3 $HERE/patch.py $W/src
  (cd $W/src && docker build -t c1-redis-backend:rig -f backend/Dockerfile . > $W/build.log 2>&1) || { grep -E 'error|ERROR' $W/build.log | head -20; exit 1; }
  docker pull -q redis:8-alpine; { git -C $REPO rev-parse HEAD; docker run --rm redis:8-alpine redis-server --version; free -m | sed -n 2p; } > $OUT/manifest.txt; exit; fi
arm=$1; D=$OUT/$arm-$2; mkdir $D; docker rm -f $S >/dev/null 2>&1 || true; docker network inspect ops-lab-c1 >/dev/null 2>&1 || docker network create ops-lab-c1 >/dev/null
docker run -d --name c1-mysql --network ops-lab-c1 -e MYSQL_ROOT_PASSWORD=$PW -e MYSQL_DATABASE=shadowfit -e TZ=Asia/Seoul -v "$REPO/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro" mysql:8.4.13 \
  --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M >/dev/null
for _ in $(seq 180); do echo 'select 1' | sql >/dev/null 2>&1 && break; sleep 1; done
img=a1-backend:rig; [[ $arm = redis* ]] && { img=c1-redis-backend:rig; docker run -d --name c1-redis --network ops-lab-c1 redis:8-alpine >/dev/null; }
be a 8081 9091 $img; ok 9091 c1-a; [ $arm = one ] || { be b 8082 9092 $img; ok 9092 c1-b; }
curl -fsS -H 'Content-Type: application/json' -d '{"username":"rigadmin","email":"m0@lab.invalid","password":"Rig-only-1234","sex":"MALE","birthDate":"2000-01-01"}' http://127.0.0.1:8081/member/signup >/dev/null
for i in $(seq 40); do curl -fsS -H 'Content-Type: application/json' -d "{\"username\":\"member$i\",\"email\":\"m$i@lab.invalid\",\"password\":\"Rig-only-1234\",\"sex\":\"MALE\",\"birthDate\":\"2000-01-01\"}" http://127.0.0.1:8081/member/signup >/dev/null; done
sql -e "UPDATE users SET role='ADMIN' WHERE email='m0@lab.invalid'; INSERT INTO workout_groups (id,name,invite_code,created_by) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<10) SELECT i, CONCAT('g',i), CONCAT('LAB',i), (SELECT id FROM users WHERE email='m0@lab.invalid') FROM n;
  INSERT INTO group_members (group_id,member_id,role,status) SELECT 1+(SUBSTRING_INDEX(SUBSTRING(email,2),'@',1)-1) DIV 4, id, 'MEMBER','ACTIVE' FROM users WHERE email LIKE 'm%@lab.invalid' AND email<>'m0@lab.invalid'"
sql -e "SELECT id FROM users WHERE email='m4@lab.invalid'" > $D/suspend-id.txt
python3 $HERE/probe.py $D $arm
sql -e "SELECT group_id,seq,payload FROM group_events ORDER BY group_id,seq" > $D/saved.tsv
for c in c1-a c1-b; do docker logs $c 2>&1 | grep -E 'WARN|ERROR' | cut -c1-300 | head -400 > $D/$c.log || true; done
docker rm -f $S >/dev/null 2>&1 || true; touch $D/DONE; echo "판 끝 $arm-$2 $(tr '\n' ' ' < $D/end.json)"
