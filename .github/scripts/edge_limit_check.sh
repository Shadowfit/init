#!/usr/bin/env bash
# 운영 앞단(infra/edge/nginx)에서도 AI 요청 제한이 걸리는지 본다 (자동화 후보 §3-4). full_stack_check.sh 가 부른다.
#
#   edge_limit_check.sh <AI 컨테이너> <파이썬이 든 이미지>
#
# 지키려는 것: 제한은 사설 주소를 뺀다. 그래서 손님이 보낸 X-Forwarded-For 를 믿게 되면 «10.0.0.9» 한 줄로 제한이 통째로 꺼진다.
#
# 호스트에서 치면 도커 게이트웨이(사설 주소)로 보여 늘 면제된다. 그래서 문서용 공인 대역(203.0.113.0/24)으로 도커 네트워크를
# 만들고 그 안의 컨테이너에서 친다. 8000 으로 친다 — ai.<도메인> 의 443 과 같은 서버 블록이라 제한이 같고, 인증서가 필요 없다.
set -euo pipefail
cd "$(dirname "$0")/../.."
export MSYS_NO_PATHCONV=1   # Windows Git Bash 에서 컨테이너 안 경로가 바뀌지 않게

AI="$1"; PY_IMAGE="$2"
NAME="edge-limit-$$"
here="$(pwd -W 2>/dev/null || pwd)"
# 운영과 같은 이미지·권한을 쓴다.
NGINX="$(sed -n 's/^ *image: *\(nginx:[^ ]*\).*/\1/p' docker-compose.prod.yml | tr -d '\r' | head -1)"
[ -n "$NGINX" ] || { echo "FAIL docker-compose.prod.yml 에서 nginx 이미지를 못 찾았다"; exit 1; }
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; docker network rm "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker network create --subnet 203.0.113.0/24 "$NAME" >/dev/null
# ACME_URI: 아무도 없는 주소 — 시험이 Let's Encrypt 를 부르지 않게 한다.
docker create --name "$NAME" --network "$NAME" --ip 203.0.113.2 -e SITE_DOMAIN=check.internal -e ACME_URI=https://127.0.0.1:1/dir \
  --read-only --cap-drop ALL --cap-add CHOWN --cap-add DAC_READ_SEARCH --cap-add SETGID --cap-add SETUID \
  --tmpfs /var/cache/nginx --tmpfs /run --tmpfs /data --entrypoint /bin/sh \
  -v "$here/infra/edge/nginx:/edge:ro" -v "$here/infra/edge/site:/srv/site:ro" \
  -v "$here/nginx-ai/default.conf:/etc/nginx/conf.d/default.conf:ro" "$NGINX" /edge/start.sh >/dev/null
net="$(docker inspect -f '{{range $k, $_ := .NetworkSettings.Networks}}{{$k}} {{end}}' "$AI" | cut -d' ' -f1)"
[ -n "$net" ] || { echo "FAIL AI 컨테이너의 네트워크를 찾지 못했다"; exit 1; }
docker network connect "$net" "$NAME"
docker start "$NAME" >/dev/null

if ! docker run --rm -i --network "$NAME" --ip 203.0.113.10 --entrypoint python "$PY_IMAGE" - <<'PYEOF'
import http.client, sys, threading, time
from concurrent.futures import ThreadPoolExecutor

# 연결을 다시 쓴다 — 요청마다 새로 맺으면 제한(초당 120)을 겨우 넘는다.
local = threading.local()

def hit(headers):
    try:
        if not hasattr(local, "conn"):
            local.conn = http.client.HTTPConnection("203.0.113.2", 8000, timeout=10)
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
