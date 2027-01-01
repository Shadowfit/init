#!/bin/bash
# 대상에서 실행 — AI 컨테이너가 바빠지면 20초 뒤 워커 3개를 py-spy --gil 로 90초 찍는다. profile.sh <팔>
set -u
O=$HOME/prof/$1; mkdir -p "$O"
command -v py-spy >/dev/null || sudo pip3 install -q py-spy
PYSPY=$(command -v py-spy || echo /usr/local/bin/py-spy)
for _ in $(seq 1 300); do
  c=$(docker stats --no-stream --format '{{.CPUPerc}}' shadowfit-ai | tr -d '%'); c=${c%.*}
  [ "${c:-0}" -ge 100 ] && break
  sleep 2
done
sleep 20
for p in $(pgrep -f 'uvicorn app.main:app'); do sudo "$PYSPY" record --gil --nonblocking -r 100 -d 90 -f raw -p "$p" -o "$O/w$p.txt" > "$O/w$p.log" 2>&1 & done
wait
sudo chown -R ec2-user "$O"; gzip -f "$O"/w*.txt
