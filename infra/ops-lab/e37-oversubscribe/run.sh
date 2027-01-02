#!/usr/bin/env bash
# CPU 수보다 많은 AI 워커를 띄우면 처리량이 무너지나 (#592). CI 전용.   run.sh <워커 수 순서, 예: 1 2 4 8>
# AI 컨테이너를 CPU 0 하나에 묶고 워커를 1~8개로 늘린다(CPU 의 1~8배). 나머지 컨테이너와 부하기는 CPU 1~3 을 쓴다.
# 스택 도구가 옛 앞단(Caddy·ai-nginx)용이라 c804c437 에서 돌린다.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); WORKERS=$1; source "$HERE/../ci-stack/stack.sh"; N=${SESSIONS:-42}
cat > /tmp/extra.yml <<'Y'
services:
  mysql: { cpuset: "1-3" }
  shadowfit-ai: { cpuset: "0" }
  shadowfit-backend: { cpuset: "1-3", environment: { SECURITY_RATELIMIT_IPPERWINDOW: "1000000" }, ports: !override ["127.0.0.1:18080:8080"] }
  ai-nginx: { cpuset: "1-3", ports: !override ["127.0.0.1:18000:8000"] }
Y
export CPUS=3
dc() { docker compose -p shadowfit --project-directory "$REL" --env-file "$ENV_FILE" -f "$REL/docker-compose.prod.yml" -f "$L/override.yml" -f /tmp/extra.yml "$@"; }
pip install -q httpx; lscpu | grep -E "Model name|Thread"; stack_build; stack_up
cs() { docker exec shadowfit-ai sh -c 'cat /proc/[0-9]*/task/*/status 2>/dev/null' | awk '/ctxt_switches/{n+=$2} END{print n}'; }
for w in "$@"; do
  sed -i "s/^AI_WORKER_COUNT=.*/AI_WORKER_COUNT=$w/" "$ENV_FILE"; dc up -d --force-recreate shadowfit-ai shadowfit-backend 2>&1 | tail -1; stack_wait; sleep 15
  c0=$(cs); t0=$(date +%s); rm -f $L/cap*.json; for i in 1 2 3; do taskset -c 1-3 python3 "$REL/loadtest/measure_pose_frames_capacity.py" --spring http://127.0.0.1:18080 --ai http://127.0.0.1:18000 --sessions $N --duration 60 --settle 3 --idle 1 --ai-workers $w \
    --containers shadowfit-ai,shadowfit-backend,shadowfit-mysql,shadowfit-ai-nginx --out $L/cap$i.json >/dev/null & P[$i]=$!; sleep 0.3; done
  vmstat -n 5 60 > $L/vm.txt & v=$!; for p in 1 2 3; do wait ${P[$p]}; done; kill $v 2>/dev/null || true; c1=$(cs); t1=$(date +%s)
  python3 - "$w" "$((c1 - c0))" "$((t1 - t0))" "$(docker exec shadowfit-ai cat /sys/fs/cgroup/memory.peak)" "$(awk 'NR>3{print $15}' $L/vm.txt | sort -n | head -6 | xargs)" <<'P'
import json, sys; w, sw, sec, peak, idle = sys.argv[1:]; L = [json.load(open(f"/tmp/lab/cap{i}.json"))["levels"][1] for i in (1, 2, 3)]
print("OVER", w, json.dumps({"처리 묶음/초": round(sum(x["requests_ok"] / x["wall_sec"] for x in L), 1), "wall": max(x["wall_sec"] for x in L), "p50": [x["latency_ms"]["p50"] for x in L], "p95": [x["latency_ms"]["p95"] for x in L], "오류": sum(x["errors"] for x in L),
  "건너뜀": sum(sum(x["skipped"].values()) for x in L), "반복": sum(x["reps_completed"] for x in L), "AI CPU": max(x["cpu_cores"]["shadowfit-ai"] for x in L), "문맥 전환/초": int(sw) // int(sec), "메모리 최고 MiB": int(peak) // 2**20, "남은 CPU%": idle}, ensure_ascii=False), flush=True)
P
  docker inspect -f 'OOM={{.State.OOMKilled}} 재시작={{.RestartCount}}' shadowfit-ai; sleep 5
done
