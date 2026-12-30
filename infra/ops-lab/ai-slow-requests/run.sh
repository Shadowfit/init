#!/usr/bin/env bash
# AI 가 늦게 답할 때 운영 스크립트가 올리는 값을 받는다(#1661). 시험용 Linux 서버에서 돈다.   bash run.sh <AI 이미지> <결과 폴더>
# 앱 한 대가 운동하는 것처럼 보내고, 운영 스크립트(publish-outbox-failed.sh)와 운영 nginx 설정을 고치지 않고 쓴다. aws 만 대역이라 받은 인자를 적는다.
# 세 벌을 20초씩 어긋나게 함께 돌린다. 정상 3분 → AI 3초 지연 4분 → 정상 3분 → AI 컨테이너 다시 띄움(배포) 3분.
# 알람이 우는지는 여기서 얻은 값을 PC 에서 replay.sh 로 실제 CloudWatch 에 같은 간격으로 넣어 본다(서버에 AWS 권한을 주지 않으려고 나눴다).
set -euo pipefail
IMAGE=$1; HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"; [ ! -e "$2" ] || { echo "결과 폴더가 이미 있다: $2" >&2; exit 1; }; mkdir -p "$2"; OUT="$(cd "$2" && pwd)"
NGINX="$(sed -n 's/^ *image: \(nginx:[^ ]*\).*/\1/p' "$ROOT/docker-compose.prod.yml" | head -1)"; PY=python:3.13-alpine; P=lab1661
mkdir -p "$OUT/bin" "$OUT/www/actuator"; echo 'shadowfit_outbox_failed 0.0' > "$OUT/www/actuator/prometheus"
printf '#!/bin/sh\nexit 0\n' > "$OUT/bin/aws"; chmod +x "$OUT/bin/aws"; printf 'server { listen 9090; root /www; }\n' > "$OUT/backend.conf"
trap 'touch "$OUT/STOP"; docker rm -f $(docker ps -aq --filter "name=^$P-") >/dev/null 2>&1 || true; docker network rm $P-1 $P-2 $P-3 >/dev/null 2>&1 || true' EXIT
for k in 1 2 3; do docker network create $P-$k >/dev/null; done
ai() { docker rm -f $P-ai >/dev/null 2>&1 || true
  docker run -d --name $P-ai --network $P-1 -e DEBUG=false -e INTERNAL_API_TOKEN=lab-only-token -e CORS_ORIGINS='[]' -e AI_WORKER_COUNT=1 "$IMAGE" >/dev/null
  docker network connect $P-2 $P-ai; docker network connect $P-3 $P-ai; }
ai
docker run -d --name $P-backend -v "$OUT/www:/www:ro" -v "$OUT/backend.conf:/etc/nginx/conf.d/default.conf:ro" "$NGINX" >/dev/null
ready=; for _ in $(seq 60); do docker exec $P-ai python -c 'import urllib.request as u; u.urlopen("http://localhost:8000/health", timeout=3)' 2>/dev/null && { ready=1; break; }; sleep 2; done
[ -n "$ready" ] || { echo "AI 가 준비되지 않았다" >&2; exit 1; }

one() { # 벌 번호
  local k=$1 d="$OUT/$1"; mkdir -p "$d/ctl" "$d/state"; echo 0 > "$d/ctl/delay"; : > "$d/events.tsv"
  ev() { printf '%s\t%s\n' "$(date +%s)" "$1" >> "$d/events.tsv"; }
  docker run -d --name $P-proxy$k --network $P-$k --network-alias shadowfit-ai -e AI=$P-ai -v "$d/ctl:/ctl:ro" -v "$HERE/proxy.py:/p.py:ro" $PY python /p.py >/dev/null
  docker run -d --name $P-nginx$k --network $P-$k -v "$ROOT/nginx-ai/default.conf:/etc/nginx/conf.d/default.conf:ro" "$NGINX" >/dev/null
  sleep 3; docker run -d --name $P-phone$k --network $P-$k -e NGINX=$P-nginx$k -v "$HERE/phone.py:/p.py:ro" $PY python /p.py >/dev/null
  ( n=0; t0=$(date +%s)   # systemd 타이머 대신 1분마다
    while [ ! -e "$OUT/STOP" ]; do
      line="$(PATH="$OUT/bin:$PATH" STATE_FILE="$d/state/outbox-failed.last" BACKEND_CONTAINER=$P-backend AI_CONTAINER=$P-ai AI_NGINX_CONTAINER=$P-nginx$k \
        bash "$ROOT/infra/host/alarm/publish-outbox-failed.sh" 2>&1 | grep -o 'AiSlowRequests=[0-9]*' || echo '없음')"
      printf '%s\t%s\n' "$(date +%s)" "${line#*=}" >> "$d/values.tsv"
      n=$((n + 1)); sleep "$(( t0 + 60 * n - $(date +%s) ))"
    done ) &
  ev normal; sleep "${NORMAL:-180}"; echo 3 > "$d/ctl/delay"; ev slow; sleep "${SLOW:-240}"; echo 0 > "$d/ctl/delay"; ev recover; sleep "${RECOVER:-180}"; ev deploy
}
one 1 & a=$!; sleep 20; one 2 & b=$!; sleep 20; one 3 & c=$!
wait $a; wait $b; wait $c
ai; sleep "${DEPLOY:-180}"
for k in 1 2 3; do
  printf '%s\tend\n' "$(date +%s)" >> "$OUT/$k/events.tsv"
  docker logs $P-phone$k > "$OUT/$k/phone.tsv" 2>&1; docker logs $P-nginx$k 2>/dev/null | grep ' rt=' > "$OUT/$k/nginx.log" || true
done
echo "끝"
