#!/usr/bin/env bash
# PC 에서 몬다. main.sh <함수 파일(r·prv 를 정의)>. 판마다 앞단을 새로 만든다(m128 = 운영 그대로, m512 = 한도만 바꿈)
. "$1"; L=/root/lab/ops-lab/e28-conn-limits
edge(){ r T28 ". /root/lab/stack/stack.sh; EXTRA=$([ $1 = m512 ] && echo $L/edge512.yml) dc up -d --force-recreate --no-deps edge >/dev/null 2>&1; ready"; }
lad(){ local n=$1 q= a; shift; for a in "$@"; do q="$q '$a'"; done; r L28 "bash $L/ladder.sh $(prv T28) /root/e28/conns.jsonl $n $q"; echo "끝 $n"; }
for k in 1 2 3; do edge m128; lad edge128-$k 'api hold 1000' 'api hold 1250' 'api hold 1500' 'api hold 1750' 'api burst 1500'; done
i=0; for a in m128 m512 m512 m128 m128 m512 m512 m128 m128 m512; do i=$((i+1)); edge $a; lad ab-$a-$i 'api hold 2000' 'ai burst 2000'; done
for k in 1 2 3; do edge m512; lad next-$k 'api hold 4000' 'api hold 8000' 'api hold 16000' 'api burst 4000' 'api burst 8000' 'ai burst 4000' 'ai burst 8000'; done
edge m128; for k in 1 2 3; do sleep 60; lad rate-$k 'ai rate 60' 'ai rate 120' 'ai rate 240' 'ai rate 480'; done; echo ALLDONE
