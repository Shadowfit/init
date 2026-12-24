#!/usr/bin/env bash
# A5 결과를 보내기 전에 AI 가 죽으면 (이슈 1198) — 시험용 EC2 한 대에서 root 로 돌린다. A1 의 base.img, A2 의 이미지를 쓴다.
#   rig.sh setup | run <팔> <판> | all <팔>...(팔마다 3판)
# 공통: 운동 중에 백엔드로 가는 gRPC 길이 끊기고, 사용자가 종료를 누르고, 60초 뒤 길이 돌아온다.
# 팔: m0   AI 가 안 죽는다(메모리 보관, 지금 코드) — 대조군
#     m3·m40  종료 3초·40초 뒤 AI 워커 전부 SIGKILL (컨테이너의 entrypoint 가 다시 띄운다)
#     mr   40초 뒤 docker restart (AI 배포와 같은 상황)
#     f3·f40  m3·m40 과 같고, 완료 결과를 보내기 전에 파일로 남긴다(spool_patch.py, 실험용)
# 저장분으로 완료하는 안전망(유휴 10분·기록 없는 세션 45분)은 기다리는 대신 종료 130초 뒤 시각을 뒤로 밀어 바로 돌게 한다 — 판정 코드는 그대로다.
# Claude 선택(사용자 미확정): 세션 15개(반복 있음 10·없음 5), 끊김 60초, 죽는 시점 3초·40초, 3판.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); A1=/root/a1; W=/root/a5; REPO=/root/init; OUT=${OUT:-$W/out}; PW=rigonly; MNT=$W/mnt; S="a5-mysql a5-ai a5-path a5-backend"
mkdir -p "$W/ctl" "$OUT" "$MNT"; docker network inspect a5 >/dev/null 2>&1 || docker network create a5 >/dev/null
sql(){ docker exec -i a5-mysql mysql -uroot -p$PW shadowfit "$@" 2> >(grep -v 'Using a password' >&2); }
clean(){ docker rm -f $S >/dev/null 2>&1 || true; if mountpoint -q "$MNT"; then umount "$MNT"; fi
  local l; for l in $(losetup -j "$W/run.img" -O NAME -n); do losetup -d "$l"; done; rm -f "$W/run.img"; rm -rf "$W/spool"; }
setup(){ local b=$W/build; rm -rf $b; mkdir -p $b; cat "$REPO/ai-server/app/grpc/spring_client.py" "$HERE/spool_patch.py" > $b/spring_client.py
  printf 'FROM a2-ai:rig\nCOPY spring_client.py /app/app/grpc/spring_client.py\n' | docker build -q -t a5-ai:spool -f - $b; touch "$W/READY"; }
up(){ local img=$1 c=(--network a5) sp=(); [ "$img" = a5-ai:spool ] && { mkdir -p "$W/spool"; chown 10001:10001 "$W/spool"; sp=(-v "$W/spool:/spool" -e LAB_SPOOL_DIR=/spool); }
  echo up > "$W/ctl/path"; cp --reflink=auto "$A1/base.img" "$W/run.img"; mount "$(losetup -f --show "$W/run.img")" "$MNT"
  docker run -d --name a5-mysql "${c[@]}" -e MYSQL_ROOT_PASSWORD=$PW -e TZ=Asia/Seoul -v "$MNT/mysql:/var/lib/mysql" -v "$REPO/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro" \
    mysql:8.4.13 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M >/dev/null
  docker run -d --name a5-path --network-alias shadowfit-backend-path "${c[@]}" -v "$W/ctl:/ctl:ro" -v "$HERE/path.py:/path.py:ro" --entrypoint python a2-ai:rig /path.py >/dev/null
  docker run -d --name a5-ai --network-alias shadowfit-ai "${c[@]}" --restart unless-stopped --memory 1630m -p 127.0.0.1:8000:8000 -p 127.0.0.1:8001:8001 "${sp[@]}" -e DEBUG=false -e TZ=Asia/Seoul -e LOG_FORMAT=json \
    -e MALLOC_ARENA_MAX=2 -e INTERNAL_API_TOKEN=rig-only-token -e CORS_ORIGINS='[]' -e POSE_MODEL_COMPLEXITY=1 -e AI_WORKER_COUNT=2 -e BACKEND_GRPC_ADDRESS=shadowfit-backend-path:6565 "$img" >/dev/null
  docker run -d --name a5-backend --network-alias shadowfit-backend "${c[@]}" --memory 1024m -p 127.0.0.1:8080:8080 -p 127.0.0.1:9090:9090 \
    -e SPRING_PROFILES_ACTIVE=prod -e TZ=Asia/Seoul -e JAVA_OPTS=-XX:MaxRAMPercentage=75.0 -e DB_HOST=a5-mysql -e DB_NAME=shadowfit -e DB_USERNAME=app -e DB_PASSWORD=$PW \
    -e INTERNAL_API_TOKEN=rig-only-token -e AI_SERVER_HOST=shadowfit-ai -e AI_CHANNEL_POOL_SIZE=2 -e JWT_SECRET="$(cat $A1/jwt)" -e CORS_ALLOWED_ORIGINS=http://localhost -e AUTH_RATE_LIMIT_ENABLED=false a1-backend:rig >/dev/null
  for _ in $(seq 240); do curl -fs -m 3 http://127.0.0.1:9090/actuator/health >/dev/null 2>&1 && curl -fs -m 3 http://127.0.0.1:8000/health >/dev/null 2>&1 && curl -fs -m 3 http://127.0.0.1:8001/health >/dev/null 2>&1 && return 0; sleep 1; done
  docker logs --tail 40 a5-backend; docker logs --tail 40 a5-ai; return 1; }
ev(){ echo -e "$(date +%s)\t$*" | tee -a "$D/events.tsv"; }
shot(){ sql -N -e "SELECT UNIX_TIMESTAMP(), id, status, IFNULL(total_reps,'-') FROM exercise_sessions" >> "$D/status.tsv" 2>/dev/null || true; }
until_t(){ while [ "$(date +%s)" -lt "$1" ]; do shot; sleep 1; done; }
run(){ local arm=$1 k=$2 img=a2-ai:rig t; D="$OUT/$arm-$k"; [ -e "$D" ] && { echo "$D 가 이미 있다"; exit 1; }; mkdir -p "$D"
  case $arm in m0|m3|m40|mr) ;; f3|f40) img=a5-ai:spool;; *) exit 1;; esac
  clean; up "$img"; ev load
  python3 "$HERE/load.py" "$D/sessions.json" "$W/ctl" "$REPO/infra/host/smoke/squat_fixture.json"; t=$(date +%s); ev ended
  case $arm in *3) until_t $((t+3));; *40|mr) until_t $((t+40));; esac
  case $arm in
    m3|m40|f3|f40) sql -N -e "SELECT event_type,status,COUNT(*) FROM outbox_events GROUP BY 1,2" > "$D/outbox_at_kill.txt"; ls -R "$W/spool" > "$D/spool_at_kill.txt" 2>/dev/null || true
      docker top a5-ai -eo pid,args | awk '/uvicorn/{print $1}' | xargs -r kill -9; ev killed;;
    mr) docker restart a5-ai >/dev/null; ev restarted;; esac
  until_t $((t+60)); echo up > "$W/ctl/path"; ev path-up; until_t $((t+130))
  sql -e "SELECT * FROM exercise_sessions" > "$D/before_sweep.tsv"
  # 안전망을 기다리지 않게 시각만 민다: 반복이 있던 세션은 마지막 활동을 11분 전, 없던 세션은 시작을 50분 전으로
  sql -e "UPDATE exercise_sessions SET last_active_at = last_active_at - INTERVAL 11 MINUTE WHERE status='IN_PROGRESS' AND last_active_at IS NOT NULL;
          UPDATE exercise_sessions SET start_time = start_time - INTERVAL 50 MINUTE WHERE status='IN_PROGRESS' AND last_active_at IS NULL"; ev aged
  until_t $((t+205)); ev end
  sql -e "SELECT * FROM exercise_sessions" > "$D/after_sweep.tsv"; sql -e "SELECT * FROM outbox_events" > "$D/outbox.tsv"
  sql -e "SELECT session_id, COUNT(DISTINCT rep_number) reps FROM pose_data GROUP BY session_id" > "$D/pose_reps.tsv"
  docker logs a5-ai 2>&1 | gzip > "$D/ai.log.gz"; docker logs a5-backend 2>&1 | gzip > "$D/backend.log.gz"
  clean; echo "판 끝 $arm-$k"; }
case ${1:?} in setup) setup;; run) run "$2" "$3";; all) shift; for x in "$@"; do for k in 1 2 3; do run "$x" $k; done; done; touch "$OUT/DONE";; esac
