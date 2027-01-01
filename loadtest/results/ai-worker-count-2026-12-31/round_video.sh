#!/bin/bash
# 부하기에서: round_extract.sh 와 같은 방식, 전신이 나오는 영상(u1 = 313프레임 1080x1920, u6 = 6번 이어 붙임). round_video.sh <대상 사설 IP>
set -u
TP=$1
cd "$HOME/m"; mkdir -p "$HOME/out/video"
S="ssh -o StrictHostKeyChecking=no -o LogLevel=ERROR ec2-user@$TP"
n=0
for c in none u1 u6 u6 u1 none; do
  n=$((n+1)); run=v$n-$c
  echo "=== $run $(date -u +%T)"
  $S "sg docker -c 'bash target.sh up w3' > up.log 2>&1" || { echo "UPFAIL $run"; continue; }
  timeout 900 python3 loadtest/results/rig/load.py --target "$TP" --levels 126 --duration 150 --label "$run" --out "$HOME/out/video" > "$HOME/out/video/$run.log" 2>&1 &
  LP=$!
  sleep 45
  [ "$c" = none ] || $S "sg docker -c 'bash extract.sh $c'"
  wait $LP || echo "LOADFAIL $run"
  $S "sg docker -c 'bash peak.sh $run'"
  python3 -c "import json,sys;l=json.load(open(sys.argv[1]))['levels'][0];print('LOAD',sys.argv[2],'opened',l['opened'],'err',l['errors'],'p50',l['frames_ms']['p50'],'p95',l['frames_ms']['p95'])" "$HOME/out/video/$run.json" "$run"
done
echo VIDEO-DONE
