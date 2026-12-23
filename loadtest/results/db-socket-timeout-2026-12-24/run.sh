#!/usr/bin/env bash
# 네트워크 단절(응답 없는 DB)에서 타임아웃 값 비교. 자기가 만든 컨테이너·네트워크(dbto-*)만 지운다.
# 사용: bash run.sh <판 번호>   필요: 로컬 이미지 mysql:8.4.13 · init-shadowfit-backend(JRE 21) · postgres:18-alpine(ip 명령)
set -euo pipefail
export MSYS_NO_PATHCONV=1
R="$1"; N="dbto-$R"; HERE="$(cd "$(dirname "$0")" && (pwd -W 2>/dev/null || pwd))"
WARM=6; CUT=75; AFTER=30
cleanup(){ docker rm -f "$N-net" "$N-lock" "$N-db" >/dev/null 2>&1 || true; docker network rm "$N" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker network create "$N" >/dev/null
docker run -d --name "$N-db" --network "$N" --memory 700m -e MYSQL_ROOT_PASSWORD=probe -e MYSQL_DATABASE=t mysql:8.4.13 --innodb-buffer-pool-size=64M >/dev/null
until docker exec "$N-db" mysql -h127.0.0.1 -uroot -pprobe -e 'select 1' t >/dev/null 2>&1; do sleep 1; done
J(){ docker run -d --name "$N-$1" --network "$N" --memory 900m -v "$HERE/build:/p:ro" --entrypoint java init-shadowfit-backend -Xmx300m -cp '/p:/p/*' "${@:2}" >/dev/null; }
J lock LockProbe "$N-db"
J net NetProbe "$N-db" "$WARM" $((WARM+CUT+AFTER))
until docker logs "$N-net" 2>/dev/null | grep -q '^START'; do sleep 0.2; done
IP="$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$N-net")"
rt(){ docker run --rm --network "container:$N-db" --cap-add NET_ADMIN --entrypoint ip postgres:18-alpine route "$1" blackhole "$IP/32"; }
sleep "$WARM"; S="$(docker inspect -f '{{.State.StartedAt}}' "$N-net")"
rt add; echo "CUT_ON  $(date -u +%FT%T.%3NZ) (컨테이너 시작 $S)" | tee "$HERE/raw/r$R.events.txt"
sleep "$CUT"; rt del; echo "CUT_OFF $(date -u +%FT%T.%3NZ)" | tee -a "$HERE/raw/r$R.events.txt"
docker wait "$N-net" "$N-lock" >/dev/null
docker logs -t "$N-net" > "$HERE/raw/r$R.net.txt" 2>&1; docker logs "$N-lock" > "$HERE/raw/r$R.lock.txt" 2>&1
