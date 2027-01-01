#!/bin/bash
# 부하기에서: 126세션 부하 중에 기준 영상 추출을 돌려 AI 컨테이너 메모리 최고값을 잰다. round_extract.sh <대상 사설 IP>
# 판마다 스택을 새로 띄워 memory.peak 를 0 에서 시작한다. 두 번째 바퀴는 순서를 뒤집는다.
set -u
TP=$1
cd "$HOME/m"; mkdir -p "$HOME/out/ex"
S="ssh -o StrictHostKeyChecking=no -o LogLevel=ERROR ec2-user@$TP"
n=0
for c in none x1 x6 x18 x6hd x6hd x18 x6 x1 none; do
  n=$((n+1)); run=$n-$c
  echo "=== $run $(date -u +%T)"
  $S "sg docker -c 'bash target.sh up w3' > up.log 2>&1" || { echo "UPFAIL $run"; continue; }
  timeout 900 python3 loadtest/results/rig/load.py --target "$TP" --levels 126 --duration 150 --label "$run" --out "$HOME/out/ex" > "$HOME/out/ex/$run.log" 2>&1 &
  LP=$!
  sleep 45
  [ "$c" = none ] || $S "sg docker -c 'bash extract.sh $c'"
  wait $LP || echo "LOADFAIL $run"
  $S "sg docker -c 'bash peak.sh $run'"
  python3 -c "import json,sys;l=json.load(open(sys.argv[1]))['levels'][0];print('LOAD',sys.argv[2],'opened',l['opened'],'err',l['errors'],'p50',l['frames_ms']['p50'],'p95',l['frames_ms']['p95'])" "$HOME/out/ex/$run.json" "$run"
done
echo EXTRACT-DONE
