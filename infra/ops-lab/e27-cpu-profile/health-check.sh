#!/usr/bin/env bash
# 시험 서버에서 root 로(rig.sh boot health 뒤). 새 헬스체크가 예전 것과 같은 판정을 내는지 본다: 정상 · 워커 하나가 멈춤 · 워커 하나가 없음 · 503.
set -uo pipefail
C=shadowfit-ai
mapfile -t NEW < <(docker inspect -f '{{range .Config.Healthcheck.Test}}{{println .}}{{end}}' $C | sed '/^$/d')
OLD="import os,urllib.request; [urllib.request.urlopen(f'http://localhost:{8000+i}/health', timeout=2) for i in range(int(os.environ.get('AI_WORKER_COUNT', 3)))]"
both(){ local a b; docker exec $C "${NEW[@]:1}" >/dev/null 2>&1; a=$?; docker exec $C python -c "$OLD" >/dev/null 2>&1; b=$?
  echo "$1: 새 것 $a, 예전 것 $b (0 정상, 그 밖 실패)"; }
both "정상"
P=$(docker top $C -eo pid,args | awk '/uvicorn/ && /8001/ {print $1; exit}'); [ -n "$P" ] || { echo '워커 1 을 못 찾았다'; exit 1; }   # 컨테이너에 kill 이 없어 호스트에서 멈춘다
kill -STOP "$P"; both "워커 하나가 멈춤"; kill -CONT "$P"; sleep 1; both "되살림"
docker exec -e AI_WORKER_COUNT=3 $C "${NEW[@]:1}" >/dev/null 2>&1; a=$?; docker exec -e AI_WORKER_COUNT=3 $C python -c "$OLD" >/dev/null 2>&1; echo "워커 하나가 없음: 새 것 $a, 예전 것 $?"
docker exec -d $C python -c "
import http.server
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s): s.send_response(503); s.send_header('Content-Length','0'); s.end_headers()
http.server.HTTPServer(('127.0.0.1',8002),H).handle_request() or http.server.HTTPServer(('127.0.0.1',8002),H).handle_request()"
sleep 2; docker exec -e AI_WORKER_COUNT=3 $C "${NEW[@]:1}" >/dev/null 2>&1; a=$?; sleep 1; docker exec -e AI_WORKER_COUNT=3 $C python -c "$OLD" >/dev/null 2>&1; echo "503: 새 것 $a, 예전 것 $?"
