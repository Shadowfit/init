#!/usr/bin/env bash
# ai-nginx 접속 로그가 «볼 줄만» 남기는지 실제 nginx 로 확인한다. Docker 가 필요하다.   bash nginx-ai/log-check/run.sh
# 이미지는 운영 compose 에 적힌 것을 그대로 쓴다. 가짜 AI 는 경로에 따라 200·404·500·느린 200 을 돌려준다.
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "$0")" && (pwd -W 2>/dev/null || pwd))"
IMAGE="$(sed -n 's/^ *image: \(nginx:[^ ]*\).*/\1/p' "$HERE/../../docker-compose.prod.yml" | tr -d '\r' | head -1)"
N="nginx-log-check-$$"
cleanup() { docker rm -f "$N-ai" "$N" >/dev/null 2>&1 || true; docker network rm "$N" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker network create "$N" >/dev/null
docker run -d --name "$N-ai" --network "$N" --network-alias shadowfit-ai -v "$HERE/fake-ai.conf:/etc/nginx/conf.d/default.conf:ro" "$IMAGE" >/dev/null
docker run -d --name "$N" --network "$N" -v "$HERE/../default.conf:/etc/nginx/conf.d/default.conf:ro" "$IMAGE" >/dev/null
docker exec "$N" nginx -t 2>&1 | tail -1
for _ in $(seq 1 20); do docker exec "$N" curl -s -o /dev/null http://127.0.0.1:8000/ready && break; sleep 0.5; done

docker exec "$N" sh -c '
  g() { curl -s -o /dev/null -w "%{http_code} " "$@"; }
  for i in 1 2 3 4 5; do g -H "X-AI-Worker: 0" http://127.0.0.1:8000/ok; done
  g http://127.0.0.1:8000/missing; g http://127.0.0.1:8000/broken; g http://127.0.0.1:8000/slow
  # 공인 주소로 보이게 해서 요청 한도(120r/s + burst 200)를 넘긴다
  seq 1 2000 | sed "s#.*#url = \"http://127.0.0.1:8000/flood\"\noutput = /dev/null#" > /tmp/u
  curl -s --parallel --parallel-max 10 -H "X-Forwarded-For: 203.0.113.7" -K /tmp/u -w "%{http_code}\n" | sort | uniq -c | tr -s " \n" " "'
echo; sleep 1
out="$(docker logs "$N" 2>/dev/null)"; err="$(docker logs "$N" 2>&1 >/dev/null)"
echo "--- 남은 접속 로그"; echo "$out" | grep ' rt=' || true
fail=0
want() { local n; n="$(grep -cE "$2" <<< "$3" || true)"; if [ "$4" = 0 ] && [ "$n" = 0 ] || { [ "$4" = + ] && [ "$n" -gt 0 ]; }; then echo "  ✓ $1 ($n줄)"; else echo "  ✗ $1 ($n줄)"; fail=1; fi; }
want "빠른 200 은 안 남는다" '"GET /(ok|ready|flood) [^"]*" 200 ' "$out" 0
want "404 는 남는다" '"GET /missing [^"]*" 404 ' "$out" +
want "500 은 남는다" '"GET /broken [^"]*" 500 ' "$out" +
want "느린 200 은 처리 시간과 함께 남는다" '"GET /slow [^"]*" 200 .* rt=[1-9]' "$out" +
want "429 는 접속 로그에 안 남는다" '" 429 ' "$out" 0
want "429 는 error 로그에 남는다" 'limiting requests' "$err" +
exit "$fail"
