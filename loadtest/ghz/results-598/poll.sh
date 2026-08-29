#!/usr/bin/env bash
# 백그라운드 폴러 — #598 in-flight 게이지를 짧은 간격으로 찍어 tsv 로 남긴다.
METHOD="$1"
OUT="$2"
: > "$OUT"
while true; do
  v=$(curl -s http://localhost:9090/actuator/prometheus 2>/dev/null \
      | grep "shadowfit_grpc_server_inflight{method=\"$METHOD\"}" \
      | awk '{print $2}')
  [ -n "$v" ] && echo -e "$(date +%s.%N)\t$v" >> "$OUT"
  sleep 0.3
done
