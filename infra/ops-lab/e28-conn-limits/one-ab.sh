#!/usr/bin/env bash
# PC 에서. one-ab.sh <함수 파일> <끝낼 시각 epoch> <"이름 구조 메모리">... 판마다 프록시를 새로 띄우고 같은 단계를 흘린다
. "$1"; END=$2; shift 2; L=/root/lab/ops-lab/e28-conn-limits
for a in "$@"; do set -- $a; [ $(date +%s) -lt $END ] || { echo "시간이 없어 건너뜀 $1"; continue; }
  r T28 "bash $L/one-nginx.sh up $2 $3" || { echo "기동 실패 $1"; continue; }
  r L28 "bash $L/ladder.sh $(prv T28) /root/e28/conns.jsonl $1 'ai rate 240 30' 'api hold 2000' 'ai burst 4000' 'api hold 8000'"; echo "$(date -u +%T) 끝 $1"; done; echo ONEDONE
