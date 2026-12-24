#!/usr/bin/env bash
# A2 메모리 부족 (이슈 1195) — 시험용 EC2(t3.medium, 스왑은 swap 팔만) 한 대에서 root 로 돌린다. 운영과 무관한 일회용 구성이다.
#   rig.sh setup | run <팔> <판> | all <팔>...(팔마다 3판)
# 팔 = 구성 + 초과량(MB). 예: base300 = 남은 메모리보다 300MB 더 잡는다
#     base   운영과 같음 — MySQL 메모리 한도 없음, 스왑 없음
#     swap   base + 스왑 2GB
#     limit  base + MySQL --memory 768m
#     adj    base + MySQL --oom-score-adj -500 (커널이 나중에 고르게)
#     plain  base 와 같은 서비스, 메모리를 먹는 쪽이 보통 프로세스(나머지 팔은 커널이 못 죽이게 막아 «우리 서비스가 어떻게 되나» 를 본다)
# 서비스 한도는 운영 terraform.tfvars 와 같다: 백엔드 1024m · AI 1630m(워커 2) · 버퍼풀 256M.
# A1 의 스키마 원본(/root/a1/base.img)과 부하기(probe.py)를 그대로 쓴다.
# Claude 선택(사용자 미확정): 초과량 300·600MB, 스왑 2GB, 60초에 걸쳐 증가, 120초 유지, MySQL 한도 768m, 점수 -500.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); A1=/root/a1; W=${W:-/root/a2}; REPO=/root/init; OUT=${OUT:-$W/out}
NORM=${NORM:-45}; HOLD=${HOLD:-120}; REC=${REC:-120}; PW=rigonly; MNT=$W/mnt; S="a2-mysql a2-ai a2-nginx a2-backend"
mkdir -p "$W" "$OUT" "$MNT"
choom -n -900 -p $$ >/dev/null   # 측정 장치가 먼저 죽으면 판이 무효다 (컨테이너는 dockerd 가 띄우므로 물려받지 않는다)
sql(){ docker exec -i a2-mysql mysql -uroot -p$PW shadowfit "$@" 2> >(grep -v 'Using a password' >&2); }
clean(){ docker rm -f $S >/dev/null 2>&1 || true; if mountpoint -q "$MNT"; then umount "$MNT"; fi
  local l; for l in $(losetup -j "$W/run.img" -O NAME -n); do losetup -d "$l"; done; rm -f "$W/run.img"; }
up(){ # MySQL 추가 플래그...
  local c=(--network a2 --restart unless-stopped --stop-timeout 60)
  cp --reflink=auto "$A1/base.img" "$W/run.img"; mount "$(losetup -f --show "$W/run.img")" "$MNT"
  docker run -d --name a2-mysql "${c[@]}" "$@" -e MYSQL_ROOT_PASSWORD=$PW -e TZ=Asia/Seoul -v "$MNT/mysql:/var/lib/mysql" \
    -v "$REPO/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro" mysql:8.4.13 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M >/dev/null
  docker run -d --name a2-ai --network-alias shadowfit-ai "${c[@]}" --memory 1630m -e DEBUG=false -e TZ=Asia/Seoul -e LOG_FORMAT=json -e MALLOC_ARENA_MAX=2 \
    -e INTERNAL_API_TOKEN=rig-only-token -e CORS_ORIGINS='[]' -e POSE_MODEL_COMPLEXITY=1 -e AI_WORKER_COUNT=2 a2-ai:rig >/dev/null
  docker run -d --name a2-nginx "${c[@]}" -p 127.0.0.1:8000:8000 -v "$REPO/nginx-ai/default.conf:/etc/nginx/conf.d/default.conf:ro" nginx:1.31.0-alpine >/dev/null
  docker run -d --name a2-backend --network-alias shadowfit-backend "${c[@]}" --memory 1024m -p 127.0.0.1:8080:8080 -p 127.0.0.1:9090:9090 \
    -e SPRING_PROFILES_ACTIVE=prod -e TZ=Asia/Seoul -e JAVA_OPTS=-XX:MaxRAMPercentage=75.0 -e DB_HOST=a2-mysql -e DB_NAME=shadowfit -e DB_USERNAME=app -e DB_PASSWORD=$PW \
    -e INTERNAL_API_TOKEN=rig-only-token -e AI_SERVER_HOST=shadowfit-ai -e AI_CHANNEL_POOL_SIZE=2 -e JWT_SECRET="$(cat $A1/jwt)" -e CORS_ALLOWED_ORIGINS=http://localhost -e AUTH_RATE_LIMIT_ENABLED=false a1-backend:rig >/dev/null
  for _ in $(seq 240); do curl -fs -m 3 http://127.0.0.1:9090/actuator/health >/dev/null 2>&1 && curl -fs -m 3 http://127.0.0.1:8000/health >/dev/null 2>&1 && return 0; sleep 1; done
  docker logs --tail 40 a2-backend; docker logs --tail 40 a2-ai; return 1; }
flow(){ python3 "$REPO/infra/host/smoke/smoke_user_flow.py" --spring http://127.0.0.1:8080 --ai http://127.0.0.1:8000; }

setup(){ docker network inspect a2 >/dev/null 2>&1 || docker network create a2 >/dev/null
  docker pull -q nginx:1.31.0-alpine >/dev/null; (cd $REPO && docker build -q -t a2-ai:rig -f ai-server/Dockerfile . >/dev/null)
  clean; up; flow; { free -m; cat /proc/sys/vm/overcommit_memory; } > "$OUT/manifest.txt"; clean; touch "$W/READY"; }

ev(){ echo -e "$(date +%s.%N | cut -c1-14)\t$*" | tee -a "$D/events.tsv"; }
cg(){ local id; id=$(docker inspect -f '{{.Id}}' "$1" 2>/dev/null) && cat "/sys/fs/cgroup/system.slice/docker-$id.scope/memory.current" 2>/dev/null || echo 0; }
# 열: 시각, 남은 메모리 MB, 스왑 사용 MB, 메모리 압박 full avg10(%), MySQL·AI·백엔드 MB, /health 코드, 상태:재시작 수(S 순서)
sampler(){ while :; do local t h m; t=$(date +%s); h=$(curl -s -o /dev/null -w '%{http_code}' -m 2 http://127.0.0.1:8080/health || true)
  m=$(for x in a2-mysql a2-ai a2-backend; do echo $(($(cg $x)/1048576)); done | paste -sd'\t')
  echo -e "$t\t$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)\t$(awk '/SwapTotal/{a=$2}/SwapFree/{print int((a-$2)/1024)}' /proc/meminfo)\t$(awk '/full/{print substr($2,7)}' /proc/pressure/memory)\t$m\t$h\t$(docker inspect -f '{{.State.Status}}:{{.RestartCount}}' $S | paste -sd,)" >> "$D/samples.tsv" || true; sleep 1; done; }
scores(){ local p n; for n in $S; do for p in $(docker top "$n" -eo pid 2>/dev/null | tail -n +2); do echo -e "$n\t$(cat /proc/$p/comm)\t점수 $(cat /proc/$p/oom_score)\t조정 $(cat /proc/$p/oom_score_adj)\tRSS $(awk '/VmRSS/{print int($2/1024)}' /proc/$p/status)MB"; done; done; }

run(){ local arm=$1 k=$2 hogadj=-1000 my=() kind over; kind=${arm%%[0-9]*}; over=${arm#"$kind"}; D="$OUT/$arm-$k"; [ -e "$D" ] && { echo "$D 가 이미 있다"; exit 1; }; mkdir -p "$D"
  case $kind in limit) my=(--memory 768m --memory-swap 768m);; adj) my=(--oom-score-adj -500);; plain) hogadj=0;; base|swap) ;; *) exit 1;; esac
  swapoff -a; rm -f "$W/swap"; clean; up "${my[@]}"
  if [ "$kind" = swap ]; then dd if=/dev/zero of="$W/swap" bs=1M count=2048 status=none; chmod 600 "$W/swap"; mkswap "$W/swap" >/dev/null; swapon "$W/swap"; fi
  python3 "$HERE/../a1-disk-full/probe.py" "$D/requests.tsv" "$arm$k" & local probe=$!; sleep 1; kill -0 $probe || { echo "부하기가 뜨지 않았다"; exit 1; }
  sampler & local s1=$!; trap 'kill '"$probe $s1"' 2>/dev/null || true' EXIT
  sleep 15; ev normal; sleep "$NORM"; scores > "$D/scores.txt"
  local avail; avail=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo); ev "ramp 남은 ${avail}MB + ${over}MB"
  timeout -s KILL $((60+HOLD+30)) choom -n $hogadj -- python3 "$HERE/hog.py" $((avail+over)) "$HOLD" > "$D/hog.log" 2>&1 & local hog=$!
  sleep 60; ev hold; local rc=0; wait $hog || rc=$?; ev "recover 놓음(종료 코드 $rc)"
  if [ "$kind" = plain ]; then local left=$((60+HOLD-($(date +%s)-$(grep ramp "$D/events.tsv" | cut -d. -f1)))); if [ $left -gt 0 ]; then sleep $left; fi; fi
  sleep "$REC"; ev end; touch "$D/requests.tsv.stop"; wait "$probe" || true
  (flow > "$D/flow.txt" 2>&1 && echo 통과 || echo 실패) >> "$D/flow.txt"
  sql -N -e "SELECT title FROM notices WHERE title LIKE '$arm$k-%'" > "$D/saved.txt" || touch "$D/VERIFY_FAILED"
  kill "$s1" 2>/dev/null || true; trap - EXIT
  journalctl -k -o short-unix --since "@$(head -1 "$D/events.tsv" | cut -d. -f1)" | grep -E 'invoked oom-killer|Killed process|oom-kill:' > "$D/oom.log" || true
  docker inspect -f '{{.Name}} OOMKilled={{.State.OOMKilled}} exit={{.State.ExitCode}} 재시작={{.RestartCount}}' $S > "$D/containers.txt"
  docker logs a2-mysql > "$D/mysql.log" 2>&1; docker logs a2-ai 2>&1 | grep entrypoint > "$D/ai.log" || true
  swapoff -a; clean; echo "판 끝 $arm-$k"; }
case ${1:?} in setup) setup;; run) run "$2" "$3";; all) shift; for a in "$@"; do for k in 1 2 3; do run "$a" $k; done; done; touch "$OUT/DONE";; esac
