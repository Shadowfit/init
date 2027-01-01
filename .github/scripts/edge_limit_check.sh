#!/usr/bin/env bash
# 실제 앞단(infra/edge/Caddyfile)을 거쳐도 AI 요청 제한이 걸리는지 본다 (자동화 후보 §3-4). full_stack_check.sh 가 부른다.
#
#   edge_limit_check.sh <ai-nginx 컨테이너> <파이썬이 든 이미지>
#
# 지키려는 것: ai-nginx 는 사설 주소를 제한에서 뺀다. 그래서 앞단이 손님의 주소(X-Forwarded-For)를 안 넘기거나, 손님이 보낸
# 값을 그대로 넘기면 제한이 통째로 꺼진다. ai-nginx 에 머리글을 직접 넣어 보는 시험은 앞단 설정이 바뀐 것을 못 잡는다.
#
# 호스트에서 치면 Caddy 에게는 도커 게이트웨이(사설 주소)로 보여 늘 면제된다. 그래서 문서용 공인 대역(203.0.113.0/24)으로
# 도커 네트워크를 만들고 그 안의 컨테이너에서 친다. 도메인은 localhost — Caddy 가 인증서를 스스로 만든다.
set -euo pipefail
cd "$(dirname "$0")/../.."
export MSYS_NO_PATHCONV=1   # Windows Git Bash 에서 컨테이너 안 경로가 바뀌지 않게

NGINX="$1"; PY_IMAGE="$2"
NAME="edge-limit-$$"
here="$(pwd -W 2>/dev/null || pwd)"
# 운영과 같은 Caddy 이미지를 쓴다.
CADDY="$(sed -n 's/^ *image: *\(caddy:[^ ]*\).*/\1/p' docker-compose.prod.yml | head -1)"
[ -n "$CADDY" ] || { echo "FAIL docker-compose.prod.yml 에서 caddy 이미지를 못 찾았다"; exit 1; }
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; docker network rm "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker network create --subnet 203.0.113.0/24 "$NAME" >/dev/null
docker create --name "$NAME" --network "$NAME" --ip 203.0.113.2 -e SITE_DOMAIN=localhost \
  -v "$here/infra/edge/Caddyfile:/etc/caddy/Caddyfile:ro" "$CADDY" >/dev/null
# ai-nginx 가 붙은 네트워크 가운데 이름으로 찾을 수 있는 곳에 앞단도 붙인다. 여러 개면 바깥과 통하는(internal 아닌) 쪽 — 운영의 front.
net=""
for n in $(docker inspect -f '{{range $k, $_ := .NetworkSettings.Networks}}{{$k}} {{end}}' "$NGINX"); do
  [ "$(docker network inspect -f '{{.Internal}}' "$n")" = false ] && net="$n"
done
[ -n "$net" ] || { echo "FAIL ai-nginx 의 네트워크를 찾지 못했다"; exit 1; }
docker network connect "$net" "$NAME"
docker start "$NAME" >/dev/null

if ! docker run --rm -i --network "$NAME" --ip 203.0.113.10 --add-host ai.localhost:203.0.113.2 --entrypoint python "$PY_IMAGE" - <<'PYEOF'
import http.client, ssl, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
ctx = ssl._create_unverified_context()   # Caddy 가 스스로 만든 인증서다

# 연결을 다시 쓴다 — 요청마다 TLS 를 새로 맺으면 초당 130번쯤이라 제한(초당 120)을 겨우 넘는다.
local = threading.local()

def hit(headers):
    try:
        if not hasattr(local, "conn"):
            local.conn = http.client.HTTPSConnection("ai.localhost", timeout=10, context=ctx)
        local.conn.request("GET", "/health", headers=headers)
        response = local.conn.getresponse()
        response.read()
        return response.status
    except (OSError, http.client.HTTPException) as e:
        del local.conn
        raise OSError(str(e)) from e

for _ in range(30):
    try:
        if hit({}) == 200:
            break
    except OSError:
        pass
    time.sleep(1)
else:
    sys.exit("FAIL 앞단을 거쳐 AI 에 닿지 않는다")

failed = False
for label, headers in (("그냥 보낸 요청", {}), ("사설 주소인 척한 요청(X-Forwarded-For: 10.0.0.9)", {"X-Forwarded-For": "10.0.0.9"})):
    time.sleep(4)   # 앞의 요청으로 찬 burst 200 이 비기를 기다린다(초당 120)
    with ThreadPoolExecutor(15) as pool:
        codes = list(pool.map(hit, [headers] * 2000))
    ok, limited = codes.count(200), codes.count(429)
    good = ok >= 200 and limited > 0
    failed |= not good
    print("OK  " if good else "FAIL", f"앞단 경유, {label} 2000번 — 통과 {ok}, 429 {limited}")
sys.exit(failed)
PYEOF
then
  docker logs --tail 15 "$NAME" 2>&1 | cut -c1-300
  exit 1
fi
