#!/usr/bin/env bash
# 한 와이파이(공인 주소 하나) 뒤에서 40명이 함께 운동해도 요청이 막히지 않고, 한 주소가 쏟아부으면 막히는지 실제 nginx 로 본다.
# Docker 가 필요하다. 약 30초.   bash nginx-ai/rate-check/run.sh
# 가짜 AI 는 log-check 의 것을 쓴다. 다른 설정과 견주려면 CONF=<파일 전체 경로>.
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "$0")" && (pwd -W 2>/dev/null || pwd))"
CONF="${CONF:-$HERE/../default.conf}"
IMAGE="$(sed -n 's/^ *image: \(nginx:[^ ]*\).*/\1/p' "$HERE/../../docker-compose.prod.yml" | tr -d '\r' | head -1)"
N="nginx-rate-check-$$"
cleanup() { docker rm -f "$N-ai" "$N" >/dev/null 2>&1 || true; docker network rm "$N" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker network create "$N" >/dev/null
docker run -d --name "$N-ai" --network "$N" --network-alias shadowfit-ai -v "$HERE/../log-check/fake-ai.conf:/etc/nginx/conf.d/default.conf:ro" "$IMAGE" >/dev/null
docker run -d --name "$N" --network "$N" -v "$CONF:/etc/nginx/conf.d/default.conf:ro" "$IMAGE" >/dev/null
for _ in $(seq 1 20); do docker exec "$N" curl -s -o /dev/null http://127.0.0.1:8000/ready && break; sleep 0.5; done

# 출발지를 X-Forwarded-For 로 바꿔 가며 본다(default.conf 의 real_ip). 203.0.113.0/24 는 문서용 공인 대역이고, 시험마다 다른 주소를 쓴다.
# phones 주소 사람수 경로 한사람의요청수 → «200 개수 429 개수». 한 사람은 앱처럼 초당 3번, 한 번에 하나씩 보낸다.
phones() {
  docker exec "$N" sh -c '
    for p in $(seq 1 '"$2"'); do
      seq 1 '"$4"' | sed "s#.*#url = \"http://127.0.0.1:8000'"$3"'\"\noutput = /dev/null#" \
        | curl -s --rate 3/s -H "X-Forwarded-For: '"$1"'" -K - -w "%{http_code}\n" &
    done; wait' | count
}
flood() { # 주소 총요청수 동시연결
  docker exec "$N" sh -c '
    seq 1 '"$2"' | sed "s#.*#url = \"http://127.0.0.1:8000/ok\"\noutput = /dev/null#" \
      | curl -s --parallel --parallel-max '"$3"' -H "X-Forwarded-For: '"$1"'" -K - -w "%{http_code}\n"' | count
}
count() { awk '$1 == 200 { a++ } $1 == 429 { b++ } END { print a + 0, b + 0 }'; }
fail=0
check() { if [ "$2" = 1 ]; then echo "  ✓ $1"; else echo "  ✗ $1"; fail=1; fi; }

read -r ok no < <(phones 203.0.113.1 40 /ok 30)
check "한 주소 뒤 40명이 10초 동안 운동 — 통과 $ok, 막힘 $no" "$([ "$ok" = 1200 ] && echo 1)"
read -r ok no < <(phones 203.0.113.2 40 /slow 1)
check "AI 가 느려 40명의 요청이 한꺼번에 걸려 있어도 — 통과 $ok, 막힘 $no" "$([ "$ok" = 40 ] && echo 1)"
read -r ok no < <(flood 203.0.113.3 2000 10)
check "한 주소가 2,000번 쏟아부으면 — 통과 $ok, 막힘 $no" "$([ "$ok" -ge 200 ] && [ "$no" -gt 0 ] && echo 1)"
read -r ok no < <(phones 203.0.113.4 100 /slow 1)
check "한 주소가 연결 100개를 붙잡으면 — 통과 $ok, 막힘 $no" "$([ "$no" -gt 0 ] && echo 1)"
read -r ok no < <(flood 10.0.0.9 2000 10)
check "사설 주소는 제한하지 않는다 — 통과 $ok, 막힘 $no" "$([ "$ok" = 2000 ] && echo 1)"
exit "$fail"
