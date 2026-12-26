#!/usr/bin/env bash
# D1 알람이 오기까지 (이슈 1214) — 시험용 EC2 한 대에서 root 로 돌린다. A1 의 base.img, A2 의 이미지, A4 의 부하기·중계를 그대로 쓴다.
#   rig.sh run <장애> <판>
# 장애: control 없음 · disk 데이터 볼륨 가득(A1) · mem 남은 메모리보다 300MB 더 잡고 유지(A2) · noai 백엔드가 AI 에 못 닿음(A3 의 «health 는 정상인데 운동을 못 시작»)
#       slow3 AI 응답 3초 지연 · slow6 6초 지연(호출 제한 5초를 넘는다) (A4)
# 지표는 저장소의 publish-*.sh 를 고치지 않고 부른다. aws 만 대역(fake-aws.py)이라 큐 파일에 남고, PC 의 relay.py 가 올린다.
# Claude 선택(사용자 미확정): 정상 3분 → 장애 16분 → 복구 3분, 부하(2초마다 운동 1건 + 조회 초당 10건), 판마다 5분 지표의 시작 시각을 다르게.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); A1=/root/a1; W=/root/d1; REPO=/root/init; OUT=$W/out; PW=rigonly; MNT=/mnt/shadowfit; S="d1-mysql d1-ai d1-backend d1-edge"
[ ! -e /opt/shadowfit ] || { echo "운영 배포가 있는 서버다 — 멈춘다"; exit 1; }
NORM=${NORM:-180}; FAULT=${FAULT:-960}; REC=${REC:-180}; export D1_QUEUE=$W/queue.jsonl
mkdir -p "$W/ctl" "$W/bin" "$OUT" "$MNT"; install -m 0755 "$HERE/fake-aws.py" "$W/bin/aws"; docker network inspect d1 >/dev/null 2>&1 || docker network create d1 >/dev/null
choom -n -900 -p $$ >/dev/null
clean(){ docker rm -f $S d1-slow >/dev/null 2>&1 || true; if mountpoint -q "$MNT"; then umount "$MNT"; fi
  local l; for l in $(losetup -j "$W/run.img" -O NAME -n); do losetup -d "$l"; done; rm -f "$W/run.img"; }
up(){ local c=(--network d1 --restart unless-stopped)
  echo 0 > "$W/ctl/delay"; cp --reflink=auto "$A1/base.img" "$W/run.img"; mount "$(losetup -f --show "$W/run.img")" "$MNT"
  docker run -d --name d1-mysql "${c[@]}" -e MYSQL_ROOT_PASSWORD=$PW -e TZ=Asia/Seoul -v "$MNT/mysql:/var/lib/mysql" -v "$REPO/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro" \
    mysql:8.4.13 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M >/dev/null
  docker run -d --name d1-ai --network-alias shadowfit-ai "${c[@]}" --memory 1630m -p 127.0.0.1:8000:8000 -e DEBUG=false -e TZ=Asia/Seoul -e LOG_FORMAT=json -e MALLOC_ARENA_MAX=2 \
    -e INTERNAL_API_TOKEN=rig-only-token -e CORS_ORIGINS='[]' -e POSE_MODEL_COMPLEXITY=1 -e AI_WORKER_COUNT=2 a2-ai:rig >/dev/null
  docker run -d --name d1-slow --network d1 --network-alias shadowfit-ai-slow -v "$W/ctl:/ctl:ro" -v "$HERE/../a4-slow-ai/proxy.py:/proxy.py:ro" --entrypoint python a2-ai:rig /proxy.py >/dev/null
  docker run -d --name d1-backend --network-alias shadowfit-backend "${c[@]}" --memory 1024m -p 127.0.0.1:9090:9090 \
    -e SPRING_PROFILES_ACTIVE=prod -e TZ=Asia/Seoul -e JAVA_OPTS=-XX:MaxRAMPercentage=75.0 -e DB_HOST=d1-mysql -e DB_NAME=shadowfit -e DB_USERNAME=app -e DB_PASSWORD=$PW \
    -e INTERNAL_API_TOKEN=rig-only-token -e AI_SERVER_HOST=shadowfit-ai-slow -e AI_CHANNEL_POOL_SIZE=2 -e JWT_SECRET="$(cat $A1/jwt)" -e CORS_ALLOWED_ORIGINS=http://localhost -e AUTH_RATE_LIMIT_ENABLED=false a1-backend:rig >/dev/null
  docker run -d --name d1-edge "${c[@]}" -p 8080:8080 -v "$HERE/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2.11.9-alpine >/dev/null
  for _ in $(seq 240); do curl -fs -m 3 http://127.0.0.1:8080/health >/dev/null 2>&1 && curl -fs -m 3 http://127.0.0.1:8080/ai-health >/dev/null 2>&1 && return 0; sleep 1; done
  docker logs --tail 40 d1-backend; docker logs --tail 40 d1-ai; return 1; }
ev(){ echo -e "$(date +%s.%N | cut -c1-14)\t$*" | tee -a "$D/events.tsv"; }
say(){ python3 -c 'import json,sys,time; open(sys.argv[1],"a").write(json.dumps({"t":time.time(),"run":sys.argv[2],"mark":sys.argv[3]})+"\n")' "$D1_QUEUE" "$D1_RUN" "$1"; }
# systemd 타이머 대신: 앞 실행이 안 끝나면 다음을 부르지 않는 것도 같다
every(){ local gap=$1 first=$2 t; shift 2; "$@" || true; sleep "$first"; while :; do t=$(date +%s); "$@" || true; t=$((t+gap-$(date +%s))); if [ $t -gt 0 ]; then sleep $t; fi; done; }
# 열: 시각, /health 코드, 데이터 볼륨 %, 남은 메모리 MB, 상태:재시작 수(S 순서)
sampler(){ while :; do local t; t=$(date +%s); echo -e "$t\t$(curl -s -o /dev/null -w '%{http_code}' -m 2 http://127.0.0.1:8080/health || true)\t$(df --output=pcent "$MNT" | tail -1 | tr -dc 0-9)\t$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)\t$(timeout 5 docker inspect -f '{{.State.Status}}:{{.RestartCount}}' $S | paste -sd,)" >> "$D/samples.tsv" || true; sleep 1; done; }
run(){ local arm=$1 k=$2 hog= p=(); export D1_RUN="$arm-$k"; D="$OUT/$D1_RUN"; [ -e "$D" ] && { echo "$D 가 이미 있다"; exit 1; }; mkdir -p "$D"
  clean; up; export STATE_DIR=$D/state MOUNTS="/ $MNT" MYSQL_CONTAINER=d1-mysql BACKEND_CONTAINER=d1-backend STATE_FILE=$D/state/outbox-failed.last AWS_REGION=ap-northeast-2 PATH=$W/bin:$PATH; mkdir -p "$STATE_DIR"
  python3 "$HERE/../a4-slow-ai/load.py" "$D/requests.tsv" > "$D/load.log" 2>&1 & local l=$!
  trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
  for _ in $(seq 120); do [ -e "$D/requests.tsv.ready" ] && break; kill -0 $l || { cat "$D/load.log"; exit 1; }; sleep 1; done; [ -e "$D/requests.tsv.ready" ] || { echo "부하기 준비가 끝나지 않았다"; exit 1; }
  sleep "${WARM:-100}"  # 체커가 «정상» 으로 돌아설 때까지(30초 × 3번)
  say begin; local phase=$((RANDOM%240+30)); ev "phase $phase"
  every 60 60 bash "$REPO/infra/host/alarm/publish-outbox-failed.sh" > "$D/outbox-metric.log" 2>&1 & p+=($!)
  every 300 $phase bash "$REPO/infra/host/alarm/publish-host-metrics.sh" > "$D/host-metric.log" 2>&1 & p+=($!)
  python3 "$HERE/extra.py" 지표 2> "$D/extra.log" & p+=($!)
  python3 "$HERE/extra.py" 로그 2>> "$D/extra.log" & p+=($!)
  sampler & p+=($!)
  ev normal; sleep "$NORM"; ev "fault $arm"
  case $arm in control) sleep "$FAULT";;
    disk) docker exec -e MYSQL_PWD=$PW d1-mysql mysql -uroot -e 'FLUSH BINARY LOGS'; fallocate -l "$(($(df -k --output=avail "$MNT" | tail -1)-1024))K" "$MNT/filler.big" || true
      dd if=/dev/zero of="$MNT/filler.small" bs=4k 2>/dev/null || true; sync -f "$MNT" || true; ev full; sleep "$FAULT"; rm -f "$MNT"/filler.*;;
    mem) timeout -s KILL $((FAULT+90)) choom -n -1000 -- python3 "$HERE/../a2-memory/hog.py" $(($(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)+300)) $((FAULT-60)) > "$D/hog.log" 2>&1 & hog=$!; wait $hog || true;;
    noai) docker stop -t 1 d1-slow >/dev/null; sleep "$FAULT"; docker start d1-slow >/dev/null;;
    slow3|slow6) echo "${arm:4}" > "$W/ctl/delay"; sleep "$FAULT"; echo 0 > "$W/ctl/delay";;
    *) exit 1;; esac
  ev recover; sleep "$REC"; ev end; say end; touch "$D/requests.tsv.stop"
  kill "${p[@]}" 2>/dev/null || true; wait $l || true; trap - EXIT
  journalctl -k -o short-unix --since "@$(head -1 "$D/events.tsv" | cut -d. -f1)" | grep -E 'Killed process' > "$D/oom.log" || true
  docker logs d1-mysql > "$D/mysql.log" 2>&1; docker logs d1-backend 2>&1 | grep -E 'ERROR|WARN' | cut -c1-400 | head -2000 > "$D/backend.log" || true
  clean; touch "$D/DONE"; echo "판 끝 $D1_RUN"; }
case ${1:?} in run) run "$2" "$3";; esac
