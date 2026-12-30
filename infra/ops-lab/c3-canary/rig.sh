#!/usr/bin/env bash
# C3 새 버전에 트래픽 일부만 보내고 오류가 늘면 되돌리기 (이슈 1211) — 시험용 EC2(t3.medium) 한 대에서 root 로. rig.sh setup(이미지·컨테이너를 띄워 둔다)
# 판은 probe.py 가 돈다. 앞단은 운영과 같은 caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 이미지에 가중치 분배만 얹었다. 운영 설정은 관리 API 를 끄지만(admin off) 여기서는 무중단 재적용에 필요해 켰다.
set -euo pipefail; HERE=$(cd "$(dirname "$0")" && pwd); W=/root/c3; OUT=$W/out; REPO=/root/init; PW=rigonly; mkdir -p $OUT $W/edge $W/stable $W/canary
IMG=caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
bash $HERE/../a1-disk-full/rig.sh setup; rm -rf $W/src; cp -r $REPO $W/src; python3 $HERE/patch.py $W/src
(cd $W/src && docker build -t c3-backend:rig -f backend/Dockerfile . > $W/build.log 2>&1) || { grep -E 'error|ERROR' $W/build.log | head -20; exit 1; }
docker network create c3 >/dev/null; echo 0 > $W/stable/rate; echo 0 > $W/canary/rate; chmod -R a+rX $W/stable $W/canary
docker run -d --name c3-mysql --network c3 -e MYSQL_ROOT_PASSWORD=$PW -e MYSQL_DATABASE=shadowfit -e TZ=Asia/Seoul -v "$REPO/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro" mysql:8.4.13 \
  --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M >/dev/null
for _ in $(seq 180); do docker exec c3-mysql mysql -h127.0.0.1 -uroot -p$PW -e 'select 1' >/dev/null 2>&1 && break; sleep 1; done
i=1; for n in stable canary; do docker run -d --name c3-$n --network c3 --memory 1024m -p 127.0.0.1:909$i:9090 -v $W/$n:/lab:ro -e SPRING_PROFILES_ACTIVE=prod -e TZ=Asia/Seoul -e JAVA_OPTS=-XX:MaxRAMPercentage=75.0 \
    -e DB_HOST=c3-mysql -e DB_NAME=shadowfit -e DB_USERNAME=root -e DB_PASSWORD=$PW -e INTERNAL_API_TOKEN=rig-only-token -e AI_SERVER_HOST=no-ai -e JWT_SECRET="$(cat /root/a1/jwt)" \
    -e CORS_ALLOWED_ORIGINS=http://localhost -e AUTH_RATE_LIMIT_ENABLED=false c3-backend:rig >/dev/null
  for _ in $(seq 240); do curl -fs -m 3 http://127.0.0.1:909$i/actuator/health >/dev/null 2>&1 && break; sleep 1; done; curl -fsS -m 3 http://127.0.0.1:909$i/actuator/health; i=$((i+1)); done
python3 $HERE/probe.py config stable
docker run -d --name c3-edge --network c3 -p 127.0.0.1:8080:80 -v $W/edge:/etc/caddy:ro $IMG >/dev/null; sleep 3
curl -fsS -H 'Content-Type: application/json' -d '{"username":"rigadmin","email":"rig@lab.invalid","password":"Rig-only-1234","sex":"MALE","birthDate":"2000-01-01"}' http://127.0.0.1:8080/member/signup >/dev/null
{ git -C $REPO rev-parse HEAD; docker exec c3-edge caddy version; free -m | sed -n 2p; } > $OUT/manifest.txt
