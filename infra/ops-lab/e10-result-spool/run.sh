#!/usr/bin/env bash
# 결과를 보내기 전에 AI 가 죽어도 남나 (#1358, A5 다시). CI 전용.   run.sh <팔> <판 수>
# 운동 중에 AI → 백엔드 길을 끊고(10초째), 운동을 끝내고, 팔에 따라 AI 를 죽이고, 종료 60초 뒤 길을 잇는다. 그 뒤 모두 끝날 때까지 본다(최대 4분 — 10분 안전망 전).
#   m0 안 죽음 · m3·m40 종료 3초·40초 뒤 워커 전부 SIGKILL · mr 40초 뒤 컨테이너 재시작 · mid 운동 중(길을 5초에 끊고 8초에 SIGKILL)
# SPOOL_OFF=1 이면 결과 보관을 끈 대조군.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); ARM=$1; GRPC_VIA=lab-path; source "$HERE/../ci-stack/stack.sh"
kill_ai() { docker top shadowfit-ai -eo pid,args | awk '/uvicorn/{print $1}' | xargs -r sudo kill -9; log "AI 워커를 모두 죽였다"; }
at() { while [ "$(date +%s)" -lt "$1" ]; do sleep 0.5; done; }
stack_build; stack_up
docker run -d --name lab-path --network shadowfit_internal-ai -v $L/ctl:/ctl:ro -v "$REL/infra/ops-lab/a5-result-loss/path.py:/path.py:ro" --entrypoint python lab/ai:v1 /path.py >/dev/null; sleep 3
echo "| 팔 | 보관 | 판 | 정식 결과로 끝남 | 안 끝남 | 실패 처리 | 저장된 반복(고유) | 기록된 횟수 합 | 앱이 센 반복 | 앱이 셌는데 저장 안 된 반복 | 겹친 좌표 행 | 길을 이은 뒤 모두 끝나기까지 |"
for k in $(seq "$2"); do
  rm -f $PATH_DOWN.cut; cut=10; [ "$ARM" = mid ] && cut=5
  python3 "$HERE/load.py" "$L/s.json" "$PATH_DOWN" "$ARM$k" $cut & load=$!
  if [ "$ARM" = mid ]; then while [ ! -e $PATH_DOWN.cut ]; do sleep 0.2; done; sleep 3; kill_ai; fi
  wait $load; t=$(date +%s)
  case $ARM in m3) at $((t+3)); kill_ai;; m40) at $((t+40)); kill_ai;; mr) at $((t+40)); docker restart shadowfit-ai >/dev/null; log "컨테이너를 다시 시작했다";; esac
  at $((t+60)); echo up > $PATH_DOWN; u=$(date +%s); ids=$(python3 -c "import json;print(','.join(str(x['id']) for x in json.load(open('$L/s.json'))))")
  while [ "$(sql "SELECT COUNT(*) FROM exercise_sessions WHERE id IN ($ids) AND status='IN_PROGRESS'")" != 0 ] && [ $(($(date +%s)-u)) -lt 240 ]; do sleep 2; done; took=$(($(date +%s)-u)); sleep 5
  sql "SELECT id,status,IFNULL(total_reps,-1) FROM exercise_sessions WHERE id IN ($ids)" > $L/st.tsv; sql "SELECT DISTINCT session_id,rep_number FROM pose_data WHERE session_id IN ($ids) AND rep_number>0" > $L/reps.tsv
  dup=$(sql "SELECT COUNT(*) - COUNT(DISTINCT session_id, rep_number, timestamp_sec) FROM pose_data WHERE session_id IN ($ids)")
  python3 - "$ARM" "${SPOOL_OFF:+끔}" "$k" "$dup" "$took" <<'P'
import json, sys
arm, off, k, dup, took = sys.argv[1:]; L = "/tmp/lab"; s = json.load(open(f"{L}/s.json")); st = [l.split() for l in open(f"{L}/st.tsv")]; db = {tuple(map(int, l.split())) for l in open(f"{L}/reps.tsv")}
seen = {(x["id"], int(r)) for x in s for r in x["seen"]}; n = lambda v: sum(x[1] == v for x in st)
print(f"| {arm} | {off or '켬'} | {k} | {n('COMPLETED')}/15 | {n('IN_PROGRESS')} | {n('FAILED')} | {len(db)} | {sum(max(0, int(x[2])) for x in st)} | {len(seen)} | {len(seen - db)} | {dup} | {took}초 |", flush=True)
P
done
if [ "$ARM" = m0 ]; then echo "좌표 173KB 한 건을 파일로 저장하는 시간 (500건)"; for busy in 0 8; do pids=(); for _ in $(seq $busy); do timeout 60 sh -c 'while :; do :; done' & pids+=($!); done
  docker exec -i shadowfit-ai python - $busy <<'P'
import sys, time, statistics; from pathlib import Path; sys.path[:0] = ["/app"]
import exercise_pb2 as pb; from app.grpc.result_spool import ResultSpool
d = Path("/var/spool/shadowfit-ai/lab"); (d / "0").mkdir(parents=True, exist_ok=True); s = ResultSpool(d); q = pb.PoseDataBatchRequest(session_id=1, pose_data=[pb.PoseDataRequest(rep_number=1, timestamp_sec=1.0, joint_coordinates="x" * 173000)]); t = []
for _ in range(500): a = time.perf_counter(); p = s.save_pose(1, q, "lab"); t.append((time.perf_counter() - a) * 1000); assert p; s.remove(p); time.sleep(0.01)
c = statistics.quantiles(t, n=100); print(f"| CPU 를 쓰는 다른 프로세스 {sys.argv[1]}개 | 중앙값 {c[49]:.2f}ms | p99 {c[98]:.2f}ms | 최대 {max(t):.2f}ms |")
P
  kill "${pids[@]}" 2>/dev/null || true; done; fi
echo "AI 로그의 보관 관련 줄:"; docker logs shadowfit-ai 2>&1 | grep -oE '\[보관\][^"(]{0,60}' | sort | uniq -c | sort -rn | head -8 || true
