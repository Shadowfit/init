#!/usr/bin/env bash
# PC 에서: 재기동 없이 5분 데운 뒤 perf 3판. JIT 컴파일이 가라앉은 상태를 본다. warm.sh <함수 파일>
. "$1"; R=/root/lab/ops-lab/e27-cpu-profile/rig.sh; r T27 "bash $R boot prep"; load27 warmup 40 300
for k in 1 2 3; do load27 w$k 40 75 & r T27 "bash $R window w$k perf 40"; wait; done; echo WARMDONE
