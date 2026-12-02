#!/usr/bin/env bash
# 컨테이너 안: 가짜 서버를 띄우고 soak rig 를 짧은 값으로 돌린 뒤 서버 통계를 찍는다.
set -u
apk add -q --no-cache bash curl util-linux coreutils >/dev/null
TTL=${TTL:-25} LIMIT=${LIMIT:-20} WINDOW=${WINDOW:-10} python3 /t/fake_server.py &
sleep 1
cd /tmp
# 창 비우기 60초를 2초로 — 대기 길이만 바꾸고 로직은 그대로 둔다(사본에서만)
sed 's/^  sleep 60$/  sleep 2/; s/^sleep 60$/sleep 2/' /repo/loadtest/measure_ai_worker_load_soak.sh > soak.sh
grep -n 'sleep 2$' soak.sh | head -2
BASE=http://127.0.0.1:8099 ACCOUNTS=${ACCOUNTS:-8} PREP_SLEEP=${PREP_SLEEP:-0.6} HOLD_SEC=${HOLD_SEC:-10} \
  DURATION_SEC=${DURATION_SEC:-90} REFRESH_MARGIN=${REFRESH_MARGIN:-3} REFRESH_GAP=${REFRESH_GAP:-0.6} \
  OUT=/tmp/out bash soak.sh 2>&1 | grep -v '^$' | tail -25
echo "== 워커 마지막 줄"
tail -qn1 /tmp/out/workers/w*.log
echo "== 서버"
curl -s http://127.0.0.1:8099/__stats | python3 -c "import json,sys; d=json.load(sys.stdin); tl=d.pop('timeline'); print(d); print('open over time:', [o for t,o in tl][::3])"
