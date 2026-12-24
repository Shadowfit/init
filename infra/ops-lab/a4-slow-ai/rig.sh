#!/usr/bin/env bash
# A4 느려진 AI (이슈 1197) — 시험용 EC2 한 대에서 root 로 돌린다. A1 의 base.img, A2 의 이미지(a1-backend:rig·a2-ai:rig)를 그대로 쓴다.
#   rig.sh run <팔> <판> | all <팔>...(팔마다 3판)
# 팔: d0·d1·d3·d6  AI 응답 지연 0·1·3·6초(호출 제한 시간 5초), 서킷은 운영 설정 그대로(느린 호출 기준 없음)
#     s3·s6        같은 지연 + 느린 호출 기준(2초 넘는 호출이 50% 이상이면 연다)
# Claude 선택(사용자 미확정): 부하(2초마다 운동 1건, 10초 뒤 종료), 느린 호출 기준 2초·50%, 정상 30초 → 느림 90초 → 회복 90초.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); A1=/root/a1; W=/root/a4; REPO=/root/init; OUT=${OUT:-$W/out}; PW=rigonly; MNT=$W/mnt; S="a4-mysql a4-ai a4-slow a4-backend"
NORM=${NORM:-30}; SLOW=${SLOW:-90}; REC=${REC:-90}
mkdir -p "$W/ctl" "$OUT" "$MNT"; docker network inspect a4 >/dev/null 2>&1 || docker network create a4 >/dev/null
sql(){ docker exec -i a4-mysql mysql -uroot -p$PW shadowfit "$@" 2> >(grep -v 'Using a password' >&2); }
clean(){ docker rm -f $S >/dev/null 2>&1 || true; if mountpoint -q "$MNT"; then umount "$MNT"; fi
  local l; for l in $(losetup -j "$W/run.img" -O NAME -n); do losetup -d "$l"; done; rm -f "$W/run.img"; }
up(){ local json=$1 c=(--network a4)
  echo 0 > "$W/ctl/delay"; cp --reflink=auto "$A1/base.img" "$W/run.img"; mount "$(losetup -f --show "$W/run.img")" "$MNT"
  docker run -d --name a4-mysql "${c[@]}" -e MYSQL_ROOT_PASSWORD=$PW -e TZ=Asia/Seoul -v "$MNT/mysql:/var/lib/mysql" -v "$REPO/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro" \
    mysql:8.4.13 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M >/dev/null
  docker run -d --name a4-ai --network-alias shadowfit-ai "${c[@]}" --memory 1630m -p 127.0.0.1:8000:8000 -e DEBUG=false -e TZ=Asia/Seoul -e LOG_FORMAT=json -e MALLOC_ARENA_MAX=2 \
    -e INTERNAL_API_TOKEN=rig-only-token -e CORS_ORIGINS='[]' -e POSE_MODEL_COMPLEXITY=1 -e AI_WORKER_COUNT=2 a2-ai:rig >/dev/null
  docker run -d --name a4-slow --network-alias shadowfit-ai-slow "${c[@]}" -v "$W/ctl:/ctl:ro" -v "$HERE/proxy.py:/proxy.py:ro" --entrypoint python a2-ai:rig /proxy.py >/dev/null
  docker run -d --name a4-backend --network-alias shadowfit-backend "${c[@]}" --memory 1024m -p 127.0.0.1:8080:8080 -p 127.0.0.1:9090:9090 -e SPRING_APPLICATION_JSON="$json" \
    -e SPRING_PROFILES_ACTIVE=prod -e TZ=Asia/Seoul -e JAVA_OPTS=-XX:MaxRAMPercentage=75.0 -e DB_HOST=a4-mysql -e DB_NAME=shadowfit -e DB_USERNAME=app -e DB_PASSWORD=$PW \
    -e INTERNAL_API_TOKEN=rig-only-token -e AI_SERVER_HOST=shadowfit-ai-slow -e AI_CHANNEL_POOL_SIZE=2 -e JWT_SECRET="$(cat $A1/jwt)" -e CORS_ALLOWED_ORIGINS=http://localhost -e AUTH_RATE_LIMIT_ENABLED=false a1-backend:rig >/dev/null
  for _ in $(seq 240); do curl -fs -m 3 http://127.0.0.1:9090/actuator/health >/dev/null 2>&1 && curl -fs -m 3 http://127.0.0.1:8000/health >/dev/null 2>&1 && return 0; sleep 1; done
  docker logs --tail 40 a4-backend; docker logs --tail 40 a4-ai; return 1; }
ev(){ echo -e "$(date +%s)\t$*" | tee -a "$D/events.tsv"; }
sampler(){ while :; do local t; t=$(date +%s)
  curl -s -m 2 http://127.0.0.1:9090/actuator/prometheus | grep -E '^(hikaricp_connections_(active|pending)|tomcat_threads_busy|executor_(active|queued)|shadowfit_async_caller|resilience4j_circuitbreaker_state\{.*aiServer.*(open|closed)"\}|.*ai_call.*(count|sum))' | sed "s/^/$t /" >> "$D/prom.txt" || true
  sql -N -e "SELECT $t, status, COUNT(*), TIMESTAMPDIFF(SECOND, MIN(created_at), NOW()) FROM outbox_events WHERE status IN ('PENDING','PROCESSING') GROUP BY status" >> "$D/outbox.tsv" 2>/dev/null || true; sleep 1; done; }
run(){ local arm=$1 k=$2 json='{}'; D="$OUT/$arm-$k"; [ -e "$D" ] && { echo "$D 가 이미 있다"; exit 1; }; mkdir -p "$D"
  case $arm in d[0136]) ;; s[36]) json='{"resilience4j":{"circuitbreaker":{"configs":{"default":{"slowCallDurationThreshold":"2s","slowCallRateThreshold":50}}}}}';; *) exit 1;; esac
  clean; up "$json"
  python3 "$HERE/load.py" "$D/requests.tsv" > "$D/load.log" 2>&1 & local l=$!
  for _ in $(seq 120); do [ -e "$D/requests.tsv.ready" ] && break; kill -0 $l || { cat "$D/load.log"; exit 1; }; sleep 1; done
  [ -e "$D/requests.tsv.ready" ] || { kill $l; echo "부하기 준비가 끝나지 않았다"; exit 1; }
  sampler & local s=$!; trap "kill $s $l 2>/dev/null || true" EXIT
  sleep 12; ev normal; sleep "$NORM"; echo "${arm:1}" > "$W/ctl/delay"; ev "slow ${arm:1}"; sleep "$SLOW"; echo 0 > "$W/ctl/delay"; ev recover; sleep "$REC"; ev end
  touch "$D/requests.tsv.stop"; wait $l || true
  for _ in $(seq 60); do [ "$(sql -N -e "SELECT COUNT(*) FROM outbox_events WHERE status IN ('PENDING','PROCESSING')")" = 0 ] && break; sleep 1; done; sleep 3  # 마지막 종료 처리가 끝난 뒤에 덤프한다
  kill $s 2>/dev/null || true; trap - EXIT
  sql -e "SELECT * FROM outbox_events" > "$D/outbox_rows.tsv"; sql -e "SELECT * FROM exercise_sessions" > "$D/sessions.tsv"
  docker logs a4-backend 2>&1 | gzip > "$D/backend.log.gz"; docker logs a4-ai 2>&1 | gzip > "$D/ai.log.gz"; docker logs a4-slow > "$D/proxy.log" 2>&1
  clean; echo "판 끝 $arm-$k"; }
case ${1:?} in run) run "$2" "$3";; all) shift; for x in "$@"; do for k in 1 2 3; do run "$x" $k; done; done; touch "$OUT/DONE";; esac
