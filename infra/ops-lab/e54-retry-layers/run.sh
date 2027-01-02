#!/usr/bin/env bash
# 재시도가 겹치면 호출이 몇 배가 되나 (#1558). CI 전용.   run.sh <before|after> <오류 비율> <판 수>
# 운동 20개가 이어지는 동안 AI → 백엔드 길에 2분 오류를 섞는다. 정상 30초 → 오류 120초 → 정상 90초. 배수 = 호출 ÷ 서로 다른 요청(재시도가 없을 때의 호출 수).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); GRPC_VIA=lab-fault; source "$HERE/../ci-stack/stack.sh"; stack_build; stack_up
docker run -d --name lab-fault --network shadowfit_internal-ai -v $L/ctl:/ctl -v "$HERE/fault.py:/fault.py:ro" --user 0 --entrypoint python lab/ai:v1 /fault.py >/dev/null; sleep 3
echo "| 오류 | 비율 | 판 | 구간 | 호출 | 서로 다른 요청 | 배수 | 한 요청 최대 호출 | 1초 최대 호출 |"
for k in $(seq "$3"); do
  sudo rm -f $L/ctl/fault $L/out.json* $L/stop; n0=$(sudo wc -l < $L/ctl/calls.jsonl)
  python3 "$HERE/../e9-backend-swap/load.py" $L/out.json $L/stop & p=$!; while [ ! -e $L/out.json.ready ]; do sleep 1; kill -0 $p; done; sleep 30
  a=$(date +%s.%N); echo "$1 $2" > $L/ctl/fault; sleep 120; rm $L/ctl/fault; b=$(date +%s.%N); sleep 90; touch $L/stop; wait $p; sleep 35
  ids=$(python3 -c "import json;print(','.join(str(x['id']) for x in json.load(open('$L/out.json'))['done']))")
  for _ in $(seq 100); do [ "$(sql "SELECT COUNT(*) FROM exercise_sessions WHERE id IN ($ids) AND status='IN_PROGRESS'")" = 0 ] && break; sleep 2; done; sleep 3
  sql "SELECT id,status,IFNULL(total_reps,-1) FROM exercise_sessions WHERE id IN ($ids)" > $L/st.tsv; sql "SELECT DISTINCT session_id,rep_number FROM pose_data WHERE session_id IN ($ids) AND rep_number>0" > $L/reps.tsv
  dup=$(sql "SELECT COUNT(*) - COUNT(DISTINCT session_id, rep_number, timestamp_sec) FROM pose_data WHERE session_id IN ($ids)")
  sudo tail -n +$((n0+1)) $L/ctl/calls.jsonl > $L/calls.jsonl
  python3 - "$1" "$2" $k $a $b $dup <<'P'
import json, sys; from collections import Counter, defaultdict
mode, rate, k, a, b, dup = sys.argv[1:]; a, b = float(a), float(b); L = "/tmp/lab"; c = [json.loads(l) for l in open(f"{L}/calls.jsonl")]; d = json.load(open(f"{L}/out.json")); key = lambda x: (x[1], x[2])
for name, ok in (("정상", lambda t: t < a), ("오류 2분", lambda t: a <= t < b), ("그 뒤", lambda t: t >= b)):
    r = [x for x in c if ok(x[0])]; u = Counter(map(key, r)); s = Counter(int(x[0]) for x in r)
    if r: print(f"| {mode} | {float(rate):.0%} | {k} | {name} | {len(r)} | {len(u)} | {len(r) / len(u):.2f} | {max(u.values())} | {max(s.values())} |")
u = Counter(map(key, c)); ok = {}; lastfail = {}
for x in c: ok.setdefault(key(x), x[0]) if x[3] == "OK" else None
late = [t - b for q, t in ok.items() if t > b and any(key(x) == q and a <= x[0] < b for x in c if x[3] != "OK")]; never = [q for q in u if q not in ok]; m = defaultdict(lambda: [0, set()])
for x in c: m[x[1]][0] += 1; m[x[1]][1].add(x[2])
done = Counter(x[3] in ("OK", "LAB-AFTER") and key(x) for x in c); done.pop(False, None); st = [l.split() for l in open(f"{L}/st.tsv")]; db = {tuple(map(int, l.split())) for l in open(f"{L}/reps.tsv")}; seen = {(x["id"], int(r)) for x in d["done"] for r in x["seen"]}
print(f"  전체 배수 {len(c) / len(u):.2f} · 종류별 " + ", ".join(f"{n} {v[0]}/{len(v[1])}" for n, v in m.items()) + f" · 백엔드가 두 번 이상 처리한 요청 {sum(v > 1 for v in done.values())} · 밀린 것을 다 보내기까지 {max(late) if late else 0:.0f}초 ({len(late)}건) · 끝내 못 간 요청 {len(never)}")
e = [x for x in d["rows"] if x[1] != "좌표"]; print(f"  운동 {len(st)}개 완료 {sum(x[1] == 'COMPLETED' for x in st)} 실패 {sum(x[1] == 'FAILED' for x in st)} · 앱이 센 반복 {len(seen)} 저장 안 됨 {len(seen - db)} · 겹친 좌표 행 {dup} · 앱 요청 실패 {sum(not 200 <= x[2] < 300 for x in e)}/{len(e)} · 좌표 요청 실패 {sum(x[1] == '좌표' and x[2] != 200 for x in d['rows'])}", flush=True)
P
  sql "UPDATE users SET email=CONCAT('k$k-',email), username=CONCAT('k$k',username) WHERE email LIKE 'w%'" >/dev/null
done
