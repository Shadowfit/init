#!/usr/bin/env bash
# A8 기준 영상 추출과 운동 분석이 겹치면 (이슈 1201) — 시험용 EC2(t3.medium) 한 대에서 root 로 돌린다. A1 의 base.img 를 쓴다.
#   rig.sh setup | run <팔> <판> | all <판> <팔>...
# 팔: y<N>  지금 설정(추출이 nice 10 으로 양보), 운동 중인 사용자 N명 (0 이면 추출만)
#     n<N>  추출이 양보하지 않게(nice 0) 바꾼 이미지
# 한 판: 운동만 40초 → 관리자가 영상을 올림(추출이 끝날 때까지) → 운동만 40초 → 한 번 더 올림 → 운동만 40초
# Claude 선택(사용자 미확정): 사용자 수, 40초, 판마다 추출 2번, 영상(스톡 스쿼트 Pexels 7786192, 1080x1920 15초·4회를 VIDEO_REPEAT 번 이어 붙임. /root/squat.mp4 에 둔다).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); A1=/root/a1; W=/root/a8; REPO=/root/init; OUT=${OUT:-$W/out}; PW=rigonly; MNT=$W/mnt; REST=${REST:-40}; S="a8-mysql a8-ai a8-backend"
mkdir -p "$OUT" "$MNT" "$W/video"; chown 10001:10001 "$W/video"; docker network inspect a8 >/dev/null 2>&1 || docker network create a8 >/dev/null
clean(){ docker rm -f $S >/dev/null 2>&1 || true; if mountpoint -q "$MNT"; then umount "$MNT"; fi
  local l; for l in $(losetup -j "$W/run.img" -O NAME -n); do losetup -d "$l"; done; rm -f "$W/run.img"; find "$W/video" -type f -delete; }
setup(){ (cd $REPO && docker build -q -t a2-ai:rig -f ai-server/Dockerfile . >/dev/null)
  local b=$W/build; mkdir -p $b; sed 's/PRIO_PROCESS, pid, 10)/PRIO_PROCESS, pid, 0)/' $REPO/ai-server/app/grpc/reference_process.py > $b/reference_process.py
  grep -q 'pid, 0)' $b/reference_process.py; printf 'FROM a2-ai:rig\nCOPY reference_process.py /app/app/grpc/reference_process.py\n' | docker build -q -t a8-ai:nice0 -f - $b
  docker run --rm --user 0 -v "$W:/w" -v "${VIDEO:-/root/squat.mp4}:/in.mp4:ro" --entrypoint python a2-ai:rig -c "
import cv2
R=${VIDEO_REPEAT:-3}; n=0
for k in range(R):  # 한 장씩 읽고 쓴다 — 다 올리면 1080x1920 에서 4GB 서버의 메모리가 모자란다
    c=cv2.VideoCapture('/in.mp4')
    if not k: fps=c.get(5); size=(int(c.get(3)),int(c.get(4))); o=cv2.VideoWriter('/w/long.mp4',cv2.VideoWriter_fourcc(*'mp4v'),fps,size)
    while True:
        ok,x=c.read()
        if not ok: break
        o.write(x); n+=1
o.release(); print('영상',size,'fps',fps,'프레임',n,'길이',n/fps)" 2>/dev/null | tee "$OUT/video.txt"; [ -s "$W/long.mp4" ] && [ "$(stat -c %s "$W/long.mp4")" -lt 50000000 ] || { echo "영상이 없거나 업로드 한도(50MB)를 넘는다"; exit 1; }
  { git -C $REPO rev-parse HEAD; nproc; uname -r; free -m | sed -n 2p; ls -l $W/long.mp4; } > "$OUT/manifest.txt"; touch "$W/READY"; }
up(){ local img=$1 c=(--network a8)
  cp --reflink=auto "$A1/base.img" "$W/run.img"; mount "$(losetup -f --show "$W/run.img")" "$MNT"
  docker run -d --name a8-mysql "${c[@]}" -e MYSQL_ROOT_PASSWORD=$PW -e TZ=Asia/Seoul -v "$MNT/mysql:/var/lib/mysql" -v "$REPO/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro" \
    mysql:8.4.13 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M >/dev/null
  docker run -d --name a8-ai --network-alias shadowfit-ai "${c[@]}" --memory 1630m -p 127.0.0.1:8000:8000 -p 127.0.0.1:8001:8001 -v "$W/video:/data/reference-videos:ro" -e DEBUG=false -e TZ=Asia/Seoul \
    -e LOG_FORMAT=json -e MALLOC_ARENA_MAX=2 -e INTERNAL_API_TOKEN=rig-only-token -e CORS_ORIGINS='[]' -e POSE_MODEL_COMPLEXITY=1 -e AI_WORKER_COUNT=2 -e BACKEND_GRPC_ADDRESS=shadowfit-backend:6565 "$img" >/dev/null
  docker run -d --name a8-backend --network-alias shadowfit-backend "${c[@]}" --memory 1024m -p 127.0.0.1:8080:8080 -p 127.0.0.1:9090:9090 -v "$W/video:/data/reference-videos" -e REFERENCE_VIDEO_DIR=/data/reference-videos \
    -e SPRING_PROFILES_ACTIVE=prod -e TZ=Asia/Seoul -e JAVA_OPTS=-XX:MaxRAMPercentage=75.0 -e DB_HOST=a8-mysql -e DB_NAME=shadowfit -e DB_USERNAME=app -e DB_PASSWORD=$PW -e INTERNAL_API_TOKEN=rig-only-token \
    -e AI_SERVER_HOST=shadowfit-ai -e AI_CHANNEL_POOL_SIZE=2 -e JWT_SECRET="$(cat $A1/jwt)" -e CORS_ALLOWED_ORIGINS=http://localhost -e AUTH_RATE_LIMIT_ENABLED=false a1-backend:rig >/dev/null
  for _ in $(seq 240); do curl -fs -m 3 http://127.0.0.1:9090/actuator/health >/dev/null 2>&1 && curl -fs -m 3 http://127.0.0.1:8000/health >/dev/null 2>&1 && curl -fs -m 3 http://127.0.0.1:8001/health >/dev/null 2>&1 && return 0; sleep 1; done
  docker logs --tail 40 a8-backend; docker logs --tail 40 a8-ai; return 1; }
ev(){ echo -e "$(date +%s.%N | cut -c1-14)\t$*" | tee -a "$D/events.tsv"; }
json(){ python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }
# 열: 시각, 추출 프로세스 수와 nice, AI 메모리 MB, /proc/stat 의 cpu 줄(user nice system idle iowait irq softirq steal)
sampler(){ local id; id=$(docker inspect -f '{{.Id}}' a8-ai); while :; do echo -e "$(date +%s)\t$(ps -eo ni,args | awk '/python.*app.core.reference_extraction/&&!/awk/{n++;v=$1}END{print n+0"\t"v}')\t$(($(cat /sys/fs/cgroup/system.slice/docker-$id.scope/memory.current)/1048576))\t$(head -1 /proc/stat | cut -d' ' -f3-10)" >> "$D/samples.tsv" || true; sleep 1; done; }
extract(){ local st; ev "upload $1"; curl -fsS -o /dev/null -H "Authorization: Bearer $TOK" -F "file=@$W/long.mp4;type=video/mp4" "http://127.0.0.1:8080/admin/exercises/$EX/reference-video"; ev "accepted $1"
  for _ in $(seq 600); do st=$(curl -fs -H "Authorization: Bearer $TOK" "http://127.0.0.1:8080/admin/exercises/$EX/reference" | json "d['extractionStatus'],d.get('extractionError')"); case $st in *EXTRACTING*) sleep 1;; *) break;; esac; done; ev "finished $1 $st"; [[ $st == *READY* ]]; }
run(){ local arm=$1 k=$2 n=${1:1} img=a2-ai:rig l=""; D="$OUT/$arm-$k"; [ -e "$D" ] && { echo "$D 가 이미 있다"; exit 1; }; mkdir -p "$D"
  case $arm in y*) ;; n*) img=a8-ai:nice0;; *) exit 1;; esac
  clean; up "$img"
  TOK=$(curl -fsS -H 'Content-Type: application/json' -d '{"email":"rig@lab.invalid","password":"Rig-only-1234"}' http://127.0.0.1:8080/member/login | json "d['accessToken']")
  EX=$(curl -fsS -H "Authorization: Bearer $TOK" http://127.0.0.1:8080/exercises | json "next(e['id'] for e in d if e.get('analysisSupported') and 'squat' in (e.get('code') or '').lower())")
  sleep 15
  if [ "$n" -gt 0 ]; then python3 "$HERE/load.py" "$D/requests.tsv" "$n" "$REPO/infra/host/smoke/squat_fixture.json" > "$D/load.log" 2>&1 & l=$!
    for _ in $(seq 200); do [ -e "$D/requests.tsv.ready" ] && break; kill -0 $l || { cat "$D/load.log"; exit 1; }; sleep 1; done; [ -e "$D/requests.tsv.ready" ]; fi
  sampler & local s=$!; trap "kill $s $l 2>/dev/null || true" EXIT
  sleep 10; ev rest 0; sleep "$REST"; extract 1; sleep 3; ev rest 1; sleep "$REST"; extract 2; sleep 3; ev rest 2; sleep "$REST"; ev end
  touch "$D/requests.tsv.stop"; [ -z "$l" ] || wait $l || true; kill $s 2>/dev/null || true; trap - EXIT
  docker logs a8-ai 2>&1 | gzip > "$D/ai.log.gz"; docker logs a8-backend 2>&1 | gzip > "$D/backend.log.gz"; docker inspect -f '{{.Name}} {{.RestartCount}} {{.State.OOMKilled}}' $S > "$D/final.txt"
  clean; touch "$D/DONE"; echo "판 끝 $arm-$k"; }
case ${1:?} in setup) setup;; run) run "$2" "$3";; all) k=$2; shift 2; for x in "$@"; do run "$x" "$k"; done;; esac
