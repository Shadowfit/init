#!/bin/bash
# 부하기에서 실행. round.sh <대상 사설 IP>
# A=HTTP, B=WebSocket 맨판, D=WebSocket 에 검사·지표. d0 은 버림판. 순서 ABD BDA DAB, 168~420 세션 90초씩.
set -u
TP=$1
cd "$HOME/m"
S="ssh -o StrictHostKeyChecking=no -o LogLevel=ERROR ec2-user@$TP"
for run in d0-D a1-A a1-B a1-D a2-B a2-D a2-A a3-D a3-A a3-B; do
  arm=${run#*-}
  case $arm in
    A) OPT="--transport http --batch-count 5 --batch-age-ms 330" ;;
    B) OPT="--transport ws --batch-count 5 --batch-age-ms 330" ;;
    D) OPT="--transport ws --ws-path /api/v1/pose/stream-full --batch-count 5 --batch-age-ms 330" ;;
    C) OPT="--transport http --batch-count 10 --batch-age-ms 660" ;;
  esac
  LEVELS=168,252,336,420; [ $run = d0-D ] && LEVELS=84
  echo "=== $run up $(date -u +%T)"
  $S "sg docker -c 'bash target.sh up base' > up.log 2>&1" || { echo "UPFAIL $run"; $S 'tail -30 up.log'; continue; }
  timeout 400 python3 loadtest/results/rig/load.py --target "$TP" --levels 42 --duration 30 $OPT --label "warm-$run" --out "$HOME/out/warm" > /dev/null 2>&1 || echo "WARMFAIL $run"
  timeout 2400 python3 loadtest/results/rig/load.py --target "$TP" --levels $LEVELS $OPT --label "$run" --out "$HOME/out" > "$HOME/out/$run.log" 2>&1 || { echo "LOADFAIL $run rc=$?"; [ $run = d0-D ] && { tail -3 "$HOME/out/$run.log"; echo "ABORT ROUND-DONE"; exit 1; }; }
  # d0 은 WebSocket 이 실제로 통하는지 확인하는 판이기도 하다 — 오류가 있으면 거기서 멈춘다
  if [ $run = d0-D ] && ! python3 -c "import json,sys;l=json.load(open('$HOME/out/d0-D.json'))['levels'][0];sys.exit(0 if l['errors']==0 and l['frames_ms']['n'] else 1)"; then
    tail -3 "$HOME/out/$run.log"; echo "ABORT ROUND-DONE"; exit 1
  fi
  $S "echo $run backend-errors \$(docker logs shadowfit-backend 2>&1 | grep -c ERROR) ai-errors \$(docker logs shadowfit-ai 2>&1 | grep -cE 'ERROR|Traceback')
      docker logs shadowfit-ai 2>&1 | grep -E 'ERROR|Traceback' | head -3 | cut -c1-400" | tee -a "$HOME/out/errors.txt"
done
echo ROUND-DONE
