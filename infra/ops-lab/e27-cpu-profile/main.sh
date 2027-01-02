#!/usr/bin/env bash
# PC 에서 두 서버를 ssh 로 몬다. 판마다 백엔드·AI 를 다시 띄워 JIT 상태를 맞춘다. main.sh <함수 파일(r·load27 을 정의)> <"이름 방식 세션">...
. "$1"; shift
for a in "$@"; do set -- $a; b=$2; [ $b = plain ] || [ $b = health ] || b=prep; R=/root/lab/ops-lab/e27-cpu-profile/rig.sh
  r T27 "bash $R boot $b" || { echo "기동 실패 $1"; continue; }
  if [ "$3" -gt 0 ]; then load27 $1 $3 75 & fi; r T27 "bash $R window $1 $2 $3" || echo "실패 $1"; wait; done; echo ALLDONE
