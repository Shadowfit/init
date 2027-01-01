#!/bin/sh
# 인증서의 한살이와 배포 교체를 시험한다: PEBBLE_DIR=<폴더> life.sh <결과 폴더> [단계...](기본 1~6). 2·3 은 1 이 만든 망을 쓴다. 검사 망(edge-full-life)은 끝나면 지운다
cd "$(dirname "$0")/../../../edge/admin-check" || exit 1
export MSYS_NO_PATHCONV=1 COMPOSE_PATH_SEPARATOR="|" COMPOSE_FILE="compose.yml|../../ops-lab/e28-conn-limits/one-nginx-full/full.yml" SUPPORT_EMAIL=help@example.com
[ "$FRONT" = caddy ] && export COMPOSE_FILE=compose.yml   # 3단계를 지금 구조(Caddy)로 재 비교할 때
P=edge-full-life; O=$1; shift; ST=" ${*:-1 2 3 4 5 6} "; L=../../ops-lab/e28-conn-limits/one-nginx-full
d() { docker compose -p $P "$@"; }
poll() { d exec -T exposure python3 - "$@" < $L/poll.py; }
note() { echo "## $(date +%H:%M:%S) $*"; }
has() { case "$ST" in *" $1 "*) ;; *) return 1 ;; esac; }
# 폴링이 첫 줄을 찍은 뒤에 일을 벌인다 — exec 가 느린 PC 에서 일이 먼저 끝나 버리면 못 본다
during() { poll "$1" > "$O/poll.tmp" & until [ -s "$O/poll.tmp" ]; do sleep 1; done; sleep 3; $2; wait; cat "$O/poll.tmp"; }
new() { d down -v >/dev/null 2>&1; sh $L/pebble.sh "$PEBBLE_DIR" "$1"; }   # $1 = 인증서 유효 초
{
if has 1; then
note "1 처음 발급: 빈 상태에서 시작"; new 7776000; d up -d --scale edge=0 >/dev/null 2>&1
( sleep 3; note "앞단 시작"; d up -d edge >/dev/null 2>&1; note "앞단 시작 명령 끝" ) & poll 45; wait
fi
if has 2; then
note "2 다시 시작: 저장해 둔 인증서를 그대로 쓰나"; restart() { note "재시작"; docker restart $P-edge-1 >/dev/null; note "재시작 끝"; }; during 60 restart
echo "발급 횟수 $(d logs pebble 2>/dev/null | grep -c 'Issued certificate')"
fi
if has 3; then
note "3 배포 교체: 여벌을 같은 이름으로 띄우고 본체를 내렸다 올린다"; d up -d >/dev/null 2>&1
docker run -d --name $P-surge --network ${P}_back --network-alias shadowfit-backend -v "$(pwd -W 2>/dev/null || pwd)/backend.Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2.11.9-alpine >/dev/null
surge() { sleep 5; note "본체 정지"; docker stop $P-shadowfit-backend-1 >/dev/null; note "본체 멈춤"; sleep 8; docker start $P-shadowfit-backend-1 >/dev/null; note "본체 다시 시작"; sleep 8; docker rm -f $P-surge >/dev/null; note "여벌 삭제"; }; during 150 surge
fi
if has 4; then
note "4 갱신: 2분짜리 인증서"; new 120; d up -d >/dev/null 2>&1; poll 200
echo "발급 횟수 $(d logs pebble 2>/dev/null | grep -c 'Issued certificate')"
fi
if has 5; then
note "5 인증 기관이 멈춘 동안"; docker pause $P-pebble-1 >/dev/null; poll 150; note "인증 기관 복구"; docker unpause $P-pebble-1 >/dev/null; poll 150
d logs -t edge 2>/dev/null | grep -iE 'acme|emerg|error' | tail -40
fi
if has 6; then
note "6 인증 기관이 죽은 채 처음 시작"; new 7776000; d up -d >/dev/null 2>&1; docker pause $P-pebble-1 >/dev/null; d rm -sf edge >/dev/null 2>&1; docker volume rm ${P}_acme_data >/dev/null 2>&1; d up -d edge >/dev/null 2>&1
d exec -T client wget -q -S -O /dev/null http://api.check.internal/x 2>&1 | head -2; poll 40; note "인증 기관 복구"; docker unpause $P-pebble-1 >/dev/null; poll 120
d logs edge 2>/dev/null | grep -iE 'acme|emerg|error' | tail -15
fi
} > "$O/life.txt" 2>&1
d down -v >/dev/null 2>&1; docker rm -f $P-surge >/dev/null 2>&1; echo 끝
