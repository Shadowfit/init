#!/bin/sh
# 결과 읽는 법 (attack-surface-review-2026-12-09 §1):
#   A 앞단 경유 2000건           → 429 가 섞여야 한다(120r/s + burst 200). 전부 200 이면 제한이 꺼져 있다
#   B 앞단 경유 + XFF 위조(10.x) → A 와 같아야 한다. 200 만 나오면 위조로 면제를 얻은 것이다
#   C 호스트 직접, XFF 없음      → 전부 200(사설 대역 면제 유지 — 부하 rig·스모크)
#   D 가짜 AI 가 받은 X-Real-IP  → 203.0.113.10(클라 주소). 172.30.x 면 Caddy 주소를 보고 있다
set -e
cd "$(dirname "$0")"
P=realip-check
docker compose -p $P down -v >/dev/null 2>&1 || true
docker compose -p $P up -d >/dev/null
sleep 4
burst() {  # 2000건을 동시 20개씩 보내고 상태 코드만 센다
  docker compose -p $P exec -T client sh -c '
    for i in $(seq 1 2000); do printf "url = \"https://ai.localhost/x%s\"\noutput = \"/dev/null\"\n" $i; done > /tmp/u
    curl -sk --resolve ai.localhost:443:203.0.113.2 --parallel --parallel-max 20 '"$1"' -K /tmp/u -w "%{http_code}\n"' \
    | sort | uniq -c | tr -s ' \n' ' '; echo
}
echo "A 앞단 경유 2000건:         $(burst '')"; sleep 3
echo "B 앞단 경유 + XFF 위조:     $(burst "-H 'X-Forwarded-For: 10.0.0.1'")"; sleep 3
for i in $(seq 1 2000); do printf 'url = "http://127.0.0.1:18000/y%s"\noutput = "/dev/null"\n' $i; done > .urls
echo "C 호스트 직접(XFF 없음):    $(curl -s --parallel --parallel-max 20 -K .urls -w '%{http_code}\n' | sort | uniq -c | tr -s ' \n' ' ')"
rm -f .urls
printf 'D 가짜 AI 가 받은 헤더:     '
docker compose -p $P exec -T client curl -sk --resolve ai.localhost:443:203.0.113.2 -H 'X-Forwarded-For: 10.0.0.1' https://ai.localhost/z
docker compose -p $P down -v >/dev/null
