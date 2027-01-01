#!/bin/bash
# 부하기에서 실행 — 두 팔(base·fix)을 한 대상에서 번갈아 잰다. round.sh <대상 사설 IP>
# 판마다: 스택을 볼륨까지 새로 만들기 → 예열(42세션 30초) → 84·126·168 세션 90초씩 → 로그 ERROR 수.
# d0 은 버림판. 순서 A B B A A B B A (A=base, B=fix).
set -u
TP=$1
cd "$HOME/m"
S="ssh -o StrictHostKeyChecking=no -o LogLevel=ERROR ec2-user@$TP"
for run in d0-base a1-base b1-fix b2-fix a2-base a3-base b3-fix b4-fix a4-base; do
  arm=${run#*-}
  echo "=== $run up $(date -u +%T)"
  $S "sg docker -c 'bash target.sh up $arm' > up.log 2>&1" || { echo "UPFAIL $run"; $S 'tail -30 up.log'; continue; }
  timeout 400 python3 loadtest/results/rig/load.py --target "$TP" --levels 42 --duration 30 --label "warm-$run" --out "$HOME/out/warm" > /dev/null 2>&1 || echo "WARMFAIL $run"
  timeout 1500 python3 loadtest/results/rig/load.py --target "$TP" --levels 126,168 --label "$run" --out "$HOME/out" > "$HOME/out/$run.log" 2>&1 || { echo "LOADFAIL $run rc=$?"; [ "$run" = d0-base ] && { tail -3 "$HOME/out/$run.log"; echo "ABORT ROUND-DONE"; exit 1; }; }
  $S "echo $run backend-errors \$(docker logs shadowfit-backend 2>&1 | grep -c ERROR) ai-errors \$(docker logs shadowfit-ai 2>&1 | grep -cE 'ERROR|Traceback')
      docker logs shadowfit-backend 2>&1 | grep ERROR | head -3 | cut -c1-400; docker logs shadowfit-ai 2>&1 | grep -E 'ERROR|Traceback' | head -3 | cut -c1-400" | tee -a "$HOME/out/errors.txt"
done
echo ROUND-DONE
