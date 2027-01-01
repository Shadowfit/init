#!/usr/bin/env bash
# 떠 있는 compose 스택(mysql·backend·ai·ai-nginx)에서 «실제 컨테이너로만 보이는 것» 을 확인한다.
# 자동화 후보 §3-4(워커 재기동·요청 제한), §6-2(풀스택). full-stack-daily.yml 이 부른다.
#
#   1. 사용 흐름: 가입 → 세션 → 실촬영 좌표 → 반복 판정 → 리포트 → 탈퇴 (infra/host/smoke/smoke_user_flow.py)
#   2. AI 워커 하나를 SIGKILL → 컨테이너는 그대로(RestartCount 불변) 그 워커만 되살아난다 (entrypoint.sh, D5)
#   3. 한 출발지(공인 주소)에서 몰아치면 429, 사설 주소는 면제 (nginx-ai/default.conf)
#      운영 앞단(infra/edge/nginx)에서도 같은지는 edge_limit_check.sh 가 본다
#   4. 1 을 다시 — 죽였다 살린 뒤에도 운동을 할 수 있다
#
# 환경: SPRING_URL·AI_URL, compose 는 COMPOSE_FILE·COMPOSE_PROJECT_NAME 을 그대로 따른다.
# WORKER_PORT(기본 8001) · RECOVER_LIMIT(기본 60초 — ⚠️ Claude 선택, 사용자 미확정, 2026-12-24: 모델 적재까지 넉넉히)
set -euo pipefail
cd "$(dirname "$0")/../.."

SPRING_URL="${SPRING_URL:-http://127.0.0.1:8080}"
AI_URL="${AI_URL:-http://127.0.0.1:8000}"
WORKER_PORT="${WORKER_PORT:-8001}"
RECOVER_LIMIT="${RECOVER_LIMIT:-60}"
PY="${PYTHON:-python3}"
FAIL=0
ok()  { echo "OK   $*"; }
bad() { echo "FAIL $*"; FAIL=1; }

flow() {
  if "$PY" infra/host/smoke/smoke_user_flow.py --spring "$SPRING_URL" --ai "$AI_URL"; then ok "사용 흐름 — $1"; else bad "사용 흐름 — $1"; fi
}
ai() { docker compose exec -T shadowfit-ai python - "$@"; }
worker_pid() {
  ai "$WORKER_PORT" <<'PYEOF'
import os, sys
for pid in filter(str.isdigit, os.listdir("/proc")):
    try:
        args = open(f"/proc/{pid}/cmdline", "rb").read().decode(errors="ignore").split("\0")
    except OSError:
        continue
    if any("uvicorn" in a for a in args) and sys.argv[1] in args:
        print(pid)
        break
PYEOF
}
restarts() { docker inspect -f '{{.RestartCount}} {{.State.StartedAt}}' "$(docker compose ps -q shadowfit-ai)"; }

flow "처음"

before="$(restarts)"
old="$(worker_pid)"
if [ -z "$old" ]; then
  bad "포트 $WORKER_PORT 의 워커를 찾지 못했다"
else
  t0=$SECONDS
  ai "$old" <<'PYEOF'
import os, signal, sys
os.kill(int(sys.argv[1]), signal.SIGKILL)
PYEOF
  recovered=""
  while [ $((SECONDS - t0)) -lt "$RECOVER_LIMIT" ]; do
    new="$(worker_pid || true)"
    if [ -n "$new" ] && [ "$new" != "$old" ] && ai "$WORKER_PORT" >/dev/null 2>&1 <<'PYEOF'
import sys, urllib.request
urllib.request.urlopen(f"http://localhost:{sys.argv[1]}/health", timeout=2)
PYEOF
    then recovered=$((SECONDS - t0)); break; fi
    sleep 1
  done
  if [ -n "$recovered" ]; then ok "워커 재기동 — pid $old → $new, ${recovered}초"; else bad "워커가 ${RECOVER_LIMIT}초 안에 돌아오지 않았다"; fi
  if [ "$(restarts)" = "$before" ]; then ok "컨테이너는 그대로(다른 워커의 세션이 산다)"; else bad "컨테이너가 다시 떴다: $before → $(restarts)"; fi
fi

# 앞에 프록시가 있을 때처럼 X-Forwarded-For 를 붙여 본다. 203.0.113.0/24 는 문서용 공인 대역이다.
burst() { # 주소 → «200 개수 429 개수» (tr: Windows 파이썬의 줄 끝 CR 을 뗀다)
  "$PY" - "$AI_URL/health" "$1" <<'PYEOF' | tr -d '\r'
import http.client, sys, threading
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit
url, ip = urlsplit(sys.argv[1]), sys.argv[2]
local = threading.local()
def hit(_):   # 연결을 다시 써야 초당 120번을 넉넉히 넘긴다
    if not hasattr(local, "conn"):
        local.conn = http.client.HTTPConnection(url.hostname, url.port, timeout=10)
    local.conn.request("GET", url.path, headers={"X-Forwarded-For": ip})
    response = local.conn.getresponse()
    response.read()
    return response.status
with ThreadPoolExecutor(15) as pool:   # 동시 연결 상한(60)에는 안 걸리게 — 초당 요청 수 제한만 본다
    codes = list(pool.map(hit, range(2000)))
print(codes.count(200), codes.count(429))
PYEOF
}
read -r pass limited < <(burst 203.0.113.10)
if [ "$pass" -ge 200 ] && [ "$limited" -gt 0 ]; then ok "공인 주소 2000번 — 통과 $pass, 429 $limited"; else bad "요청 제한 — 통과 $pass, 429 $limited"; fi
read -r pass limited < <(burst 10.0.0.9)
if [ "$pass" = 2000 ]; then ok "사설 주소는 면제"; else bad "사설 주소가 막혔다 — 통과 $pass, 429 $limited"; fi

if bash .github/scripts/edge_limit_check.sh "$(docker compose ps -q shadowfit-ai)" "$(docker inspect -f '{{.Image}}' "$(docker compose ps -q shadowfit-ai)")"; then
  ok "운영 앞단에서도 요청 제한이 걸린다"; else bad "운영 앞단에서는 요청 제한이 다르게 동작한다"; fi

flow "워커를 죽였다 살린 뒤"
exit $FAIL
