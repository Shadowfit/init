#!/bin/bash
# 시작 시각(한국 시각)을 진짜 시각과의 차이로 적는다. 이미 있으면 그대로 둔다 — 다시 띄워도 시각이 뒤로 가지 않는다.
set -e
if [ ! -s /clock/offset ]; then
  echo "+$(( $(date -d "$START" +%s) - $(date +%s) ))" > /clock/offset
  chmod 666 /clock/offset
fi
cat /clock/offset
