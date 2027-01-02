#!/usr/bin/env bash
# 운동 중에 백엔드를 새 이미지로 바꾸면 (#1357). CI 전용.   run.sh <surge|direct> <판 수>
# surge 는 여벌을 겹쳐 띄우는 지금 방식, direct 는 여벌 없이 바로 바꾸는 방식. 교체 순서는 deploy.sh 의 rollout 과 같다(backend-surge.sh 를 그대로 쓴다).
# 4GB=1 이면 컨테이너 전부를 CPU 2개·메모리 3,400MB 안에 가두고 백엔드 상한을 1024MB 로 둔다(t3.medium 흉내).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); WAY=$1; if [ "${SMALL:-}" = 1 ]; then export BACKEND_MEM=1024m CPUS=2; fi
source "$HERE/../ci-stack/stack.sh"; source "$REL/infra/host/rollout/backend-surge.sh"
stack_build
if [ "${SMALL:-}" = 1 ]; then printf '[Slice]\nMemoryMax=3400M\nMemorySwapMax=0\nCPUQuota=200%%\n' | sudo tee /etc/systemd/system/lab.slice >/dev/null; sudo systemctl daemon-reload; sudo systemctl start lab.slice
  eval "$(declare -f stack_override | sed 's/stack_override/plain_override/')"; stack_override() { plain_override "$1"; sed -i 's/^    logging: .*/&\n    cgroup_parent: lab.slice/' $L/override.yml; }; fi
stack_up; docker update --cpus 4 shadowfit-mysql >/dev/null 2>&1 || true
used() { local t=0 c p; for c in $(docker ps -q); do p=$(docker inspect -f '{{.State.Pid}}' $c 2>/dev/null || echo 0); [ "$p" != 0 ] && [ -r /proc/$p/cgroup ] || continue; t=$((t + $(sudo awk '$1=="anon"||$1=="kernel"||$1=="shmem"{s+=$2} END{printf "%d", s/1048576}' "/sys/fs/cgroup$(cut -d: -f3 /proc/$p/cgroup)/memory.stat"))); done; echo $t; }
python3 "$HERE/load.py" "$L/warm.json" "$L/warmstop" & p=$!; while [ ! -e $L/warm.json.ready ]; do sleep 1; kill -0 $p; done; sleep 30; touch $L/warmstop; wait $p; sql "UPDATE users SET email=CONCAT('old-',email), username=CONCAT('o',username)" >/dev/null
echo "| 방식 | 판 | 구간 | 조회 실패 | 조회 p95 | 시작·종료 실패 | 좌표 실패 | 좌표 p95 | 좌표 p99 |"; to=v1
for k in $(seq "$2"); do
  rm -f $L/out.json* $L/stop; python3 "$HERE/load.py" "$L/out.json" "$L/stop" & p=$!; while [ ! -e $L/out.json.ready ]; do sleep 1; kill -0 $p; done; sleep 40
  before=$(used); echo 0 > $L/peak; ( while :; do u=$(used 2>/dev/null || echo 0); [ "$u" -gt "$(cat $L/peak)" ] && echo "$u" > $L/peak; sleep 2; done ) & m=$!
  [ $to = v1 ] && to=v2 || to=v1; stack_override $to; SCHEMA_UNCHANGED=1; [ "$WAY" = surge ] || SCHEMA_UNCHANGED=""
  a=$(date +%s.%N); backend_surge_up; dc up -d 2>&1 | grep -iE "recreate|started" | head -6 || true; stack_wait; backend_surge_down >/dev/null 2>&1; b=$(date +%s.%N); kill $m; [ "$(docker inspect -f '{{.Config.Image}}' shadowfit-backend)" = lab/backend:$to ]
  sleep 30; touch $L/stop; wait $p
  ids=$(python3 -c "import json;print(','.join(str(x['id']) for x in json.load(open('$L/out.json'))['done']))")
  for _ in $(seq 60); do [ "$(sql "SELECT COUNT(*) FROM exercise_sessions WHERE id IN ($ids) AND status='IN_PROGRESS'")" = 0 ] && break; sleep 2; done; sleep 3
  sql "SELECT id,status,IFNULL(total_reps,-1) FROM exercise_sessions WHERE id IN ($ids)" > $L/st.tsv; sql "SELECT DISTINCT session_id,rep_number FROM pose_data WHERE session_id IN ($ids) AND rep_number>0" > $L/reps.tsv
  python3 - "$WAY${SMALL:+ (CPU 2개·3.4GB)}" $k $a $b $before "$(cat $L/peak)" <<'P'
import json, sys, statistics as S
way, k, a, b, mem0, mem1 = sys.argv[1:]; a, b = float(a), float(b); L = "/tmp/lab"; d = json.load(open(f"{L}/out.json"))
BAD = lambda s: s != 409 and not 200 <= s < 300   # 시작 409 는 앞 운동이 아직 정리 중이라는 답이다 — 교체 전에도 나오고 앱이 다시 부르면 풀린다
def p(x, q): return f"{sorted(x)[min(len(x) - 1, int(len(x) * q))] * 1000:.0f}ms" if x else "-"
for name, ok in (("교체 전", lambda t: t < a), ("교체 중", lambda t: a <= t <= b), ("교체 뒤", lambda t: t > b)):
    r = [x for x in d["rows"] if ok(x[0] - x[3])]; g = lambda *ks: [x for x in r if x[1] in ks]; f = lambda x: f"{sum(BAD(y[2]) for y in x)}/{len(x)}"
    print(f"| {way} | {k} | {name} | {f(g('조회'))} | {p([x[3] for x in g('조회') if x[2] == 200], .95)} | {f(g('시작', '종료', '목록'))} | {f(g('좌표'))} | {p([x[3] for x in g('좌표') if x[2] == 200], .95)} | {p([x[3] for x in g('좌표') if x[2] == 200], .99)} |")
e = sorted(x[0] - x[3] for x in d["rows"] if x[1] in ("조회", "시작", "종료", "목록") and BAD(x[2])); codes = {}
for x in d["rows"]:
    if not 200 <= x[2] < 300: codes[f"{x[1]} {x[2]}"] = codes.get(f"{x[1]} {x[2]}", 0) + 1
st = [l.split() for l in open(f"{L}/st.tsv")]; db = {tuple(map(int, l.split())) for l in open(f"{L}/reps.tsv")}; seen = {(x["id"], int(r)) for x in d["done"] for r in x["seen"]}
print(f"  교체 {b - a:.0f}초 · 실패가 이어진 시간 {e[-1] - e[0] if e else 0:.1f}초 · 실패 종류 {codes or '없음'} · 메모리 {mem0} → 최대 {mem1}MB")
print(f"  운동 {len(st)}개: 완료 {sum(x[1] == 'COMPLETED' for x in st)}, 실패 {sum(x[1] == 'FAILED' for x in st)}, 안 끝남 {sum(x[1] == 'IN_PROGRESS' for x in st)} · 앱이 센 반복 {len(seen)}, 저장 안 된 반복 {len(seen - db)} · 포기한 운동 {len(d['bad'])} {d['bad'][:2]}", flush=True)
P
  sql "UPDATE users SET email=CONCAT('k$k-',email), username=CONCAT('k$k',username) WHERE email LIKE 'w%'" >/dev/null
done
docker ps -a --format '{{.Names}} {{.Status}}'; sudo journalctl -k --no-pager | grep -i "out of memory" | tail -3 || true
