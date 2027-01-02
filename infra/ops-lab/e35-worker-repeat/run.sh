#!/usr/bin/env bash
# AI 워커 수 비교를 여러 판 되풀이하고, 워커 하나를 죽여 본다 (#1476). CI 전용.   run.sh <워커 수 순서, 예: 1 2 3>
# 그냥 돌리면 126세션으로 60초씩 좌표를 보낸다. KILL_ONLY=1 이면 운동 60개를 하는 도중(25초) 워커 0 을 죽인다.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); WORKERS=$1; source "$HERE/../ci-stack/stack.sh"
# 부하기가 가입을 많이 하므로 IP 제한만 푼다. 8080·8000 은 러너 안에서만 쓴다.
cat > /tmp/extra.yml <<'Y'
services:
  shadowfit-backend: { environment: { SECURITY_RATELIMIT_IPPERWINDOW: "1000000" }, ports: !override ["127.0.0.1:18080:8080"] }
  ai-nginx: { ports: !override ["127.0.0.1:18000:8000"] }
Y
dc() { docker compose -p shadowfit --project-directory "$REL" --env-file "$ENV_FILE" -f "$REL/docker-compose.prod.yml" -f "$L/override.yml" -f /tmp/extra.yml "$@"; }
pip install -q httpx; lscpu | grep "Model name"; stack_build; stack_up
for w in "$@"; do
  sed -i "s/^AI_WORKER_COUNT=.*/AI_WORKER_COUNT=$w/" "$ENV_FILE"; dc up -d --force-recreate shadowfit-ai shadowfit-backend 2>&1 | tail -1; stack_wait; sleep 15
  if [ -z "${KILL_ONLY:-}" ]; then   # 부하기 하나가 126세션을 맡으면 부하기가 먼저 막힌다(첫 시도가 그랬다). 셋이 42개씩 맡고, 러너의 남은 CPU 도 적는다.
    rm -f $L/cap*.json; for i in 1 2 3; do python3 "$REL/loadtest/measure_pose_frames_capacity.py" --spring http://127.0.0.1:18080 --ai http://127.0.0.1:18000 --sessions 42 --duration 60 --settle 3 --idle 1 --ai-workers $w \
      --containers shadowfit-ai,shadowfit-backend,shadowfit-mysql,shadowfit-ai-nginx --out $L/cap$i.json >/dev/null & P[$i]=$!; sleep 0.3; done
    vmstat -n 5 60 > $L/vm.txt & v=$!; for p in 1 2 3; do wait ${P[$p]}; done; kill $v 2>/dev/null || true
    for i in 1 2 3; do echo "CAP $w $(python3 -c "import json;print(json.dumps(json.load(open('$L/cap$i.json'))['levels'][1:]))") peak=$(docker exec shadowfit-ai cat /sys/fs/cgroup/memory.peak)"; done
    echo "IDLE $w $(awk 'NR>3{print $15}' $L/vm.txt | sort -n | head -12 | xargs)"; sleep 10; continue
  fi
  rm -f $L/go; python3 "$HERE/../e52-worker-count/load.py" $L/out.json $L/go "k$w" 8 & p=$!; while [ ! -e $L/go ]; do sleep 0.5; kill -0 $p; done; sleep 25
  n=$(docker exec shadowfit-ai bash -c 'n=0; for p in /proc/[0-9]*; do [ "$(cat $p/comm 2>/dev/null)" = uvicorn ] || continue; tr "\0" " " <$p/cmdline | grep -q -- "--port 8000" && kill -9 ${p#/proc/} && n=$((n+1)); done; echo $n'); [ "$n" = 1 ]; wait $p
  python3 - $w <<'P'
import json, sys; d = json.load(open("/tmp/lab/out.json")); s = [x for x in d["s"] if "id" in x]
print("KILL", sys.argv[1], json.dumps({"운동": len(s), "죽은 워커의 운동": sum(x["worker"] == 0 for x in s), "재연결": sum(bool(x["relinks"]) for x in s), "앱이 멈춤": sum(x["stopped"] for x in s), "못 보낸 묶음": sum(x["lost_batches"] for x in s), "센 반복": sum(len(set(x["seen"])) for x in s), "시작 실패": [x["error"] for x in d["s"] if "error" in x][:3]}, ensure_ascii=False), flush=True)
P
  docker inspect -f 'OOM={{.State.OOMKilled}} 재시작={{.RestartCount}}' shadowfit-ai; sleep 20
done
