#!/usr/bin/env bash
# E3 누수를 덤프만으로 찾기 (이슈 1221) — 개발 PC 의 Docker 에서 돌린다. 운영과 무관한 일회용 구성이다.
#   rig.sh up <차선> | run <차선> <판>... | down <차선>      차선마다 MySQL·네트워크가 따로다(2개까지 동시에)
# 판 이름이 d 로 시작하면 HikariCP 누수 감지(60초)를 켠다. 어떤 누수인지는 blind.py 가 정하고 여기서는 화면에 찍지 않는다.
# 백엔드 옵션과 한도는 운영과 같다: 1024m · CPU 2 · docker-compose.prod.yml 의 JAVA_OPTS.
# Claude 선택(사용자 미확정): 정상 120초, 누수 뒤 최대 270초, 초당 40건, 200KB/요청, 커넥션은 100건마다 1개, 감지 60초.
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../../.." && pwd); OUT=${OUT:?결과 폴더}; PW=rigonly
w(){ if command -v cygpath >/dev/null; then cygpath -w "$1"; else echo "$1"; fi; }
P=e3-$2; N=$P-net
JAVA_OPTS=$(sed -n 's/^ *JAVA_OPTS: \${BACKEND_JAVA_OPTS:-\(.*\)}\r*$/\1/p' "$REPO/docker-compose.prod.yml")${EXTRA_OPTS:+ $EXTRA_OPTS}
JDK=(docker run --rm --network none --cap-drop ALL --user 10001:10001)
sql(){ docker exec "$P-mysql" mysql -uroot -p$PW -t -e "$1" 2>/dev/null; }

up(){ docker network create "$N" >/dev/null
  docker run -d --name "$P-mysql" --network "$N" --memory 1200m --tmpfs /var/lib/mysql:size=1500m -e MYSQL_ROOT_PASSWORD=$PW -e MYSQL_DATABASE=shadowfit \
    -e MYSQL_USER=app -e MYSQL_PASSWORD=$PW -e TZ=Asia/Seoul mysql:8.4.13 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M --skip-log-bin >/dev/null
  docker run -d --name "$P-hung" --network "$N" --network-alias hung python:3.12-slim python -c '
import socket
s, keep = socket.create_server(("", 7)), []
while True: keep.append(s.accept())' >/dev/null
  for _ in $(seq 90); do docker exec "$P-mysql" mysql -uapp -p$PW -h127.0.0.1 shadowfit -e 'select 1' >/dev/null 2>&1 && return; sleep 2; done; return 1; }

boot(){ local r=$1 D=$OUT/$1 b=$P-be env=(); mkdir "$D"; mkdir "$D/lab"; : > "$D/lab/site"
  [[ $r == d* ]] && env=(-e SPRING_DATASOURCE_HIKARI_LEAK_DETECTION_THRESHOLD=60000)
  docker run -d --name "$b" --network "$N" --restart unless-stopped --memory 1024m --memory-swap 1024m --cpus 2 --read-only --cap-drop ALL --security-opt no-new-privileges \
    --tmpfs /tmp:exec,size=128m,mode=1777 -v "$P-dump:/var/dump/shadowfit" -v "$(w "$D/lab"):/lab:ro" "${env[@]}" -e JAVA_OPTS="$JAVA_OPTS" -e SPRING_PROFILES_ACTIVE=prod -e TZ=Asia/Seoul \
    -e DB_HOST="$P-mysql" -e DB_NAME=shadowfit -e DB_USERNAME=app -e DB_PASSWORD=$PW -e INTERNAL_API_TOKEN=rig-only-token -e AI_SERVER_HOST=shadowfit-ai -e AI_CHANNEL_POOL_SIZE=2 \
    -e JWT_SECRET="$(head -c 48 /dev/urandom | base64 -w0)" -e CORS_ALLOWED_ORIGINS=http://localhost -e AUTH_RATE_LIMIT_ENABLED=false e3-backend:rig >/dev/null
  for _ in $(seq 200); do docker logs "$b" 2>&1 | grep -q 'Started .* in ' && break; sleep 2; done
  docker run -d --rm --name "$P-load" --network "$N" -v "$(w "$HERE"):/s:ro" -v "$(w "$D"):/o" python:3.12-slim python /s/load.py "$b" /o >/dev/null
  for _ in $(seq 30); do [ -e "$D/started" ] && break; sleep 1; done; [ -e "$D/started" ] || { docker logs "$P-load" 2>&1 | tail -5; echo "$r 부하기가 뜨지 않았다"; return 1; }; }

leak(){ local r=$1 D=$OUT/$1 b=$P-be t0
  docker run -d --name "$P-mem" --cgroupns=host --network none -v /sys/fs/cgroup:/h:ro -v "$(w "$D"):/o" python:3.12-slim python -c '
import pathlib, sys, time
g = next(pathlib.Path("/h").rglob("*" + sys.argv[1] + "*"))
with open("/o/mem.tsv", "w") as f:
    while True:
        try:
            m = dict(l.split() for l in (g / "memory.stat").read_text().splitlines()); e = dict(l.split() for l in (g / "memory.events").read_text().splitlines())
            c = int((g / "memory.current").read_text())
        except (FileNotFoundError, OSError): time.sleep(.5); continue
        print(f"{time.time():.1f}", c >> 20, *(int(m[k]) >> 20 for k in ("anon", "file", "file_dirty", "file_writeback", "shmem", "kernel")), e["oom_kill"], sep="\t", file=f, flush=True); time.sleep(.5)' \
    "$(docker inspect -f '{{.Id}}' "$b")" >/dev/null
  sleep 120
  look "$D" before
  local a; a=$(python "$(w "$HERE/blind.py")" arm "$(w "$OUT")" "$r" | tr -d '\r'); [ "${a%% *}" = none ] || printf '%s' "$a" > "$D/lab/site"
  t0=$(date +%s); echo "$t0" > "$D/leak_at"
  sleep 60; look "$D" plus60
  while [ $(($(date +%s) - t0)) -lt 170 ]; do sleep 1; done; look "$D" plus170
  while [ $(($(date +%s) - t0)) -lt 270 ]; do [ "$(docker inspect -f '{{.RestartCount}}' "$b")" -gt 0 ] && { date +%s > "$D/restarted_at"; break; }; sleep 1; done
  touch "$D/stop"; docker wait "$P-load" >/dev/null 2>&1 || true
  docker logs "$b" > "$D/backend.log" 2>&1
  docker inspect -f 'exit={{.State.ExitCode}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' "$b" > "$D/container.txt"
  docker rm -f "$P-mem" >/dev/null; docker stop -t 3 "$b" >/dev/null
  "${JDK[@]}" --memory 700m -v "$P-dump:/d:ro" -v "$(w "$REPO/infra/host/diag"):/s:ro" eclipse-temurin:21-jdk sh -c 'cd /tmp; ls -l /d; F=$(ls /d/backend.hprof* 2>/dev/null) || exit 0; S=$(date +%s); java -Xmx300m /s/HeapOwners.java $F; echo "걸린 시간 $(($(date +%s)-S))초"' > "$D/owners.txt" 2>&1 || true
  docker rm -f "$b" >/dev/null; docker volume rm "$P-dump" >/dev/null; rm -rf "$D/lab" "$D/stop" "$D/started"; echo "판 끝 $r"; }

# 진단 재료 — 어느 판이든 똑같이 모은다
look(){ local D=$1 k=$2 b=$P-be
  "${JDK[@]}" --pid="container:$b" eclipse-temurin:21-jdk jcmd 1 GC.class_histogram 2>&1 | head -25 > "$D/histogram-$k.txt" || true
  docker exec "$b" sh -c "kill -3 1" || true   # docker kill 로 보내면 자동 재시작이 꺼진다
  sql "SELECT p.PROCESSLIST_ID id, p.PROCESSLIST_COMMAND cmd, p.PROCESSLIST_TIME sec, (SELECT COUNT(*) FROM information_schema.innodb_trx t WHERE t.trx_mysql_thread_id=p.PROCESSLIST_ID) trx,
       LEFT(s.SQL_TEXT,90) last_sql FROM performance_schema.threads p JOIN performance_schema.events_statements_current s USING(THREAD_ID)
       WHERE p.PROCESSLIST_USER='app' ORDER BY sec DESC" > "$D/db-$k.txt" || true; }

case ${1:?} in up) up;; run) shift 2; for r in "$@"; do boot "$r"; leak "$r"; done;; leak) leak "$3";; down) docker rm -f -v "$P-be" "$P-load" "$P-mem" "$P-hung" "$P-mysql" >/dev/null 2>&1 || true; docker volume rm "$P-dump" >/dev/null 2>&1 || true; docker network rm "$N" >/dev/null;; esac
