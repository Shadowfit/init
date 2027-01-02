#!/usr/bin/env bash
# 운동 중에 AI 워커 수를 바꾸면 (#1559). CI 전용.   run.sh <none|deploy|ai|backend> <전> <뒤> <판 수>
# none 은 바꾸지 않음. deploy 는 배포와 같은 순서(백엔드 여벌 → 둘을 함께 교체). ai 는 AI 먼저, backend 는 백엔드 먼저. 전과 뒤가 같으면 AI 만 다시 만든다.
# 백엔드를 먼저 바꾸면 AI 차례가 1분 넘게 지나서 오므로, 그 순서는 운동을 두 배(16묶음, 80회)로 한다.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); HOW=$1; A=$2; B=$3; WORKERS=$A; LOOPS=8; [ $HOW = backend ] && LOOPS=16; export REPS=$((60*5*LOOPS)); source "$HERE/../ci-stack/stack.sh"; source "$REL/infra/host/rollout/backend-surge.sh"; stack_build; stack_up; SCHEMA_UNCHANGED=1
count() { sed -i "s/^AI_WORKER_COUNT=.*/AI_WORKER_COUNT=$1/" "$ENV_FILE"; }
ai() { dc up -d --no-deps --force-recreate shadowfit-ai 2>&1 | tail -1; stack_wait; }
backend() { backend_surge_up; dc up -d --no-deps shadowfit-backend 2>&1 | tail -1; stack_wait; backend_surge_down >/dev/null 2>&1; }
change() { count "$1"; case $HOW in none) ;; deploy) backend_surge_up; dc up -d 2>&1 | grep -iE "recreated" || true; stack_wait; backend_surge_down >/dev/null 2>&1;; ai) ai; [ "$A" = "$B" ] || backend;; backend) backend; ai;; esac; }
echo "| 순서 | 전 → 뒤 | 판 | 정식으로 끝남 | 실패 | 안 끝남 | 앱이 멈춤 | 재연결한 운동 | 워커가 바뀐 운동 | 앱이 센 반복 | 두 번 센 반복 | 저장 안 된 반복 | 기록된 횟수 합 | 사라진 회차(끊김이 없을 때 대비) |"
for k in $(seq "$4"); do
  [ $k = 1 ] || { HOW_=$HOW; HOW=deploy; change "$A"; HOW=$HOW_; sleep 5; }
  rm -f $L/go; python3 "$HERE/load.py" $L/out.json $L/go "$k" $LOOPS & p=$!; while [ ! -e $L/go ]; do sleep 0.5; kill -0 $p; done; sleep 25; t=$SECONDS; change "$B"; log "바꾸는 데 $((SECONDS-t))초"; wait $p
  ids=$(python3 -c "import json;print(','.join(str(x['id']) for x in json.load(open('$L/out.json'))['s'] if 'id' in x))")
  for _ in $(seq 60); do [ "$(sql "SELECT COUNT(*) FROM exercise_sessions WHERE id IN ($ids) AND status='IN_PROGRESS'")" = 0 ] && break; sleep 2; done; sleep 3
  sql "SELECT id,status,IFNULL(total_reps,-1) FROM exercise_sessions WHERE id IN ($ids)" > $L/st.tsv; sql "SELECT DISTINCT session_id,rep_number FROM pose_data WHERE session_id IN ($ids) AND rep_number>0" > $L/reps.tsv
  python3 - $HOW $A $B $k <<'P'
import json, os, sys; from collections import Counter
how, a, b, k = sys.argv[1:]; L = "/tmp/lab"; d = json.load(open(f"{L}/out.json")); s = [x for x in d["s"] if "id" in x]; st = [l.split() for l in open(f"{L}/st.tsv")]; db = {tuple(map(int, l.split())) for l in open(f"{L}/reps.tsv")}
seen = Counter((x["id"], int(r)) for x in s for r in x["seen"]); n = lambda v: sum(x[1] == v for x in st); total = sum(max(0, int(x[2])) for x in st)
print(f"| {how} | {a} → {b} | {k} | {n('COMPLETED')}/60 | {n('FAILED')} | {n('IN_PROGRESS')} | {sum(x['stopped'] for x in s)} | {sum(bool(x['relinks']) for x in s)} | {sum(x['worker'] != x['last_worker'] for x in s)} | {len(seen)} | {sum(v > 1 for v in seen.values())} | {len(set(seen) - db)} | {total} | {int(os.environ['REPS']) - total} |")
print("   앱 요청 결과:", dict(Counter(f"{x[0]} {x[1]}" for x in map(tuple, d["rows"]))), "· 시작 실패:", [x["error"] for x in d["s"] if "error" in x][:3], flush=True)
P
done
docker logs shadowfit-backend 2>&1 | grep -c "현재 풀" | sed 's/^/«기록된 엔드포인트가 현재 풀에 없다» 경고: /' || true
