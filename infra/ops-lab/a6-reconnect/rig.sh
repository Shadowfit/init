#!/usr/bin/env bash
# A6 중단 뒤 한꺼번에 재접속 (이슈 1199) — 시험용 EC2 두 대. A1 의 base.img, a1-backend:rig 를 쓴다.
#   대상:   rig.sh target <T0> <팔>...        부하기: rig.sh load <대상 사설 IP> <T0> <팔>...
# 두 서버는 서로 명령을 주고받지 않고 시각표로 맞춘다: 판 i 는 T0 + i*SLOT 에 시작한다(팔마다 3판, 팔을 한 바퀴씩 돈다).
#   +0 띄우기 → +130 부하 시작 → +170 백엔드 강제 종료 → +230 다시 켜기 → +390 부하 끝 → +440 다음 판
# Claude 선택(사용자 미확정): 초당 8명(조회 40건), 중단 60초(기동 시간 별도), 재시도 네 방식, 3판. 실제 사용자 수에서 끌어낸 값이 아니다.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); A1=/root/a1; W=/root/a6; REPO=/root/init; OUT=${OUT:-$W/out}; PW=rigonly; MNT=$W/mnt; S="a6-mysql a6-backend"; SLOT=440
mkdir -p "$OUT" "$MNT"
at(){ local s=$(( $1 - $(date +%s) )); if [ $s -gt 0 ]; then sleep $s; fi; }
clean(){ docker rm -f $S >/dev/null 2>&1 || true; if mountpoint -q "$MNT"; then umount "$MNT"; fi
  local l; for l in $(losetup -j "$W/run.img" -O NAME -n); do losetup -d "$l"; done; rm -f "$W/run.img"; }
up(){ docker network inspect a6 >/dev/null 2>&1 || docker network create a6 >/dev/null
  cp --reflink=auto "$A1/base.img" "$W/run.img"; mount "$(losetup -f --show "$W/run.img")" "$MNT"
  docker run -d --name a6-mysql --network a6 -e MYSQL_ROOT_PASSWORD=$PW -e TZ=Asia/Seoul -v "$MNT/mysql:/var/lib/mysql" -v "$REPO/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro" \
    mysql:8.4.13 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M >/dev/null
  docker run -d --name a6-backend --network a6 --memory 1024m -p 8080:8080 -p 127.0.0.1:9090:9090 \
    -e SPRING_PROFILES_ACTIVE=prod -e TZ=Asia/Seoul -e JAVA_OPTS=-XX:MaxRAMPercentage=75.0 -e DB_HOST=a6-mysql -e DB_NAME=shadowfit -e DB_USERNAME=app -e DB_PASSWORD=$PW \
    -e INTERNAL_API_TOKEN=rig-only-token -e AI_SERVER_HOST=shadowfit-ai -e AI_CHANNEL_POOL_SIZE=2 -e JWT_SECRET="$(cat $A1/jwt)" -e CORS_ALLOWED_ORIGINS=http://localhost -e AUTH_RATE_LIMIT_ENABLED=false a1-backend:rig >/dev/null; }
# 열: 시각, CPU 사용 %, 로드, 풀 active, 풀 pending, 톰캣 busy, 재시작 수
sampler(){ local a b u0=0 i0=0; while :; do read -r a b < <(awk '/^cpu /{print $2+$3+$4+$7+$8+$9, $5+$6}' /proc/stat)
  local m; m=$(curl -s -m 2 http://127.0.0.1:9090/actuator/prometheus | awk '/^hikaricp_connections_active/{x=$2}/^hikaricp_connections_pending/{y=$2}/^tomcat_threads_busy/{z=$2}END{print x"\t"y"\t"z}' || true)
  echo -e "$(date +%s)\t$(( (a-u0)*100/((a-u0)+(b-i0)+1) ))\t$(cut -d' ' -f1 /proc/loadavg)\t$m\t$(docker inspect -f '{{.RestartCount}}' a6-backend 2>/dev/null)" >> "$D/samples.tsv" || true; u0=$a; i0=$b; sleep 1; done; }
MODE=$1; shift; if [ "$MODE" = load ]; then IP=$1; shift; fi; T0=$1; shift; n=0
for k in ${ROUNDS:-1 2 3}; do for arm in "$@"; do t=$((T0 + n*SLOT)); n=$((n+1)); D="$OUT/$arm-$k"; mkdir -p "$D"
  if [ "$MODE" = target ]; then
    clean; at $t; up; at $((t+130)); sampler & s=$!; ev(){ echo -e "$(date +%s.%N | cut -c1-14)\t$*" >> "$D/events.tsv"; }
    ev normal; at $((t+170)); docker kill a6-backend >/dev/null; ev killed; at $((t+230)); docker start a6-backend >/dev/null; ev started
    for _ in $(seq 600); do curl -fs -m 2 http://127.0.0.1:8080/health >/dev/null 2>&1 && { ev healthy; break; }; sleep 0.2; done; grep -q healthy "$D/events.tsv" || echo "$arm-$k 는 돌아오지 못했다 — 분석에서 뺀다"
    at $((t+390)); ev end; kill $s 2>/dev/null || true; docker logs a6-backend 2>&1 | gzip > "$D/backend.log.gz"
  else at $((t+20)); python3 "$HERE/load.py" "http://$IP:8080" "$arm" "$D/requests.tsv" $((t+130)) $((t+390)) > "$D/load.log" 2>&1 || echo "$arm-$k 부하기 실패"; fi
  echo "판 끝 $arm-$k"; done; done
[ "$MODE" = load ] || clean; touch "$OUT/DONE"
