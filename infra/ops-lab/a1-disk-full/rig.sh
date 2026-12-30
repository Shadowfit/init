#!/usr/bin/env bash
# A1 디스크 가득 참 (이슈 1194) — 시험용 EC2 한 대에서 root 로 돌린다. 운영과 무관한 일회용 DB 다.
#   rig.sh setup            이미지 빌드 + 빈 스키마 원본(base.img) 만들기
#   rig.sh all <팔>          본 실행 3판. 비우는 시점을 130·150·170초로 바꾼다 — MySQL 은 60초마다 재시도해서 비운 시점에 따라 회복이 달라진다
#   rig.sh run <팔> <판>     한 판. 팔: control(85→95%) free(비우기) grow(볼륨 늘리기) restart(MySQL 재시작 먼저, 그다음 비우기)
# 2GB loop 볼륨(xfs)에 MySQL 데이터만 둔다 — 호스트 루트 디스크는 차지 않는다.
# Claude 선택(사용자 미확정): 볼륨 2GB, 초당 저장 5·수정 5·조회 5, 정상 60초·복구 후 150초, 클라이언트 타임아웃 15초, 백엔드 1536MB.
#   장애 구간은 모두 120초보다 길다 — MySQL 재시도 간격 60초·앱 소켓 타임아웃 60초를 두 번 넘게 보려고.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); W=${W:-/root/a1}; REPO=${REPO:-/root/init}; OUT=${OUT:-$W/out}
NORM=${NORM:-60}; FAULT=${FAULT:-180}; REC=${REC:-150}; PW=rigonly; MNT=$W/mnt
mkdir -p "$W" "$OUT" "$MNT"
sql(){ docker exec -i a1-mysql mysql -uroot -p$PW shadowfit "$@" 2> >(grep -v 'Using a password' >&2); }
db_up(){ docker run -d --name a1-mysql --network a1 --restart unless-stopped --stop-timeout 60 \
    -e MYSQL_ROOT_PASSWORD=$PW -e MYSQL_DATABASE=shadowfit -e MYSQL_USER=app -e MYSQL_PASSWORD=$PW -e TZ=Asia/Seoul \
    -v "$MNT/mysql:/var/lib/mysql" -v "$REPO/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro" mysql:8.4.13 \
    --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=1G >/dev/null
  for _ in $(seq 180); do docker exec a1-mysql mysql -h127.0.0.1 -uroot -p$PW -e 'select 1' >/dev/null 2>&1 && return 0; sleep 1; done; return 1; }
be_up(){ docker run -d --name a1-backend --network a1 --restart unless-stopped --stop-timeout 60 --memory 1536m \
    -p 127.0.0.1:8080:8080 -p 127.0.0.1:9090:9090 -e SPRING_PROFILES_ACTIVE=prod -e TZ=Asia/Seoul -e JAVA_OPTS=-XX:MaxRAMPercentage=75.0 \
    -e DB_HOST=a1-mysql -e DB_NAME=shadowfit -e DB_USERNAME=app -e DB_PASSWORD=$PW -e INTERNAL_API_TOKEN=rig-only-token \
    -e AI_SERVER_HOST=no-ai -e JWT_SECRET="$(cat "$W/jwt")" -e CORS_ALLOWED_ORIGINS=http://localhost -e AUTH_RATE_LIMIT_ENABLED=false a1-backend:rig >/dev/null
  for _ in $(seq 240); do curl -fs -m 3 http://127.0.0.1:9090/actuator/health >/dev/null 2>&1 && return 0; sleep 1; done
  docker logs --tail 60 a1-backend; return 1; }
clean(){ docker rm -f a1-backend a1-mysql >/dev/null 2>&1 || true; if mountpoint -q "$MNT"; then umount "$MNT"; fi
  local l; for l in $(losetup -j "$W/run.img" -O NAME -n; losetup -j "$W/base.img" -O NAME -n); do losetup -d "$l"; done; }
mnt(){ LOOP=$(losetup -f --show "$1"); mount "$LOOP" "$MNT"; }

setup(){
  [ -f "$W/jwt" ] || openssl rand -base64 48 | tr -d '\n' > "$W/jwt"
  docker network inspect a1 >/dev/null 2>&1 || docker network create a1 >/dev/null
  docker pull -q mysql:8.4.13 >/dev/null & (cd "$REPO" && docker build -q -t a1-backend:rig -f backend/Dockerfile . >/dev/null); wait
  clean; truncate -s 2G "$W/base.img"; mkfs.xfs -q -f "$W/base.img"; mnt "$W/base.img"; mkdir "$MNT/mysql"
  db_up; be_up
  curl -fsS -H 'Content-Type: application/json' -d "{\"username\":\"rigadmin\",\"email\":\"rig@lab.invalid\",\"password\":\"Rig-only-1234\",\"sex\":\"MALE\",\"birthDate\":\"2000-01-01\"}" http://127.0.0.1:8080/member/signup >/dev/null
  sql -e "UPDATE users SET role='ADMIN' WHERE email='rig@lab.invalid'"
  { git -C "$REPO" rev-parse HEAD; uname -r; nproc; free -m | sed -n 2p; docker exec a1-mysql mysqld --version; df -k "$MNT" | tail -1; } > "$OUT/manifest.txt"
  sql -N -e "SHOW GLOBAL VARIABLES WHERE Variable_name IN ('sync_binlog','innodb_flush_log_at_trx_commit','binlog_error_action','max_connections','innodb_redo_log_capacity','lock_wait_timeout')" >> "$OUT/manifest.txt"
  docker stop a1-backend a1-mysql >/dev/null; clean; touch "$W/READY"; }

ev(){ echo -e "$(date +%s.%N | cut -c1-14)\t$*" | tee -a "$D/events.tsv"; }
fill_to(){ # 전체 용량 대비 사용률(%)까지 채운다
  local tot used need; read -r tot used < <(df -k --output=size,used "$MNT" | tail -1); need=$((tot*$1/100-used))
  if [ "$need" -gt 0 ]; then fallocate -l "${need}K" "$MNT/filler.$1"; fi; }
fill_full(){ sql -e 'FLUSH BINARY LOGS'; local a; a=$(df -k --output=avail "$MNT" | tail -1)
  fallocate -l "$((a-1024))K" "$MNT/filler.big" || true; dd if=/dev/zero of="$MNT/filler.small" bs=4k 2>/dev/null || true; sync -f "$MNT" || true; }
unfill(){ rm -f "$MNT"/filler.*; }
# 열: 시각, 사용 KB, 남은 KB, /health 코드(000=2초 안에 응답 없음), 컨테이너 상태:재시작 수
sampler(){ while :; do local t h; t=$(date +%s); h=$(curl -s -o /dev/null -w '%{http_code}' -m 2 http://127.0.0.1:8080/health || true)
  echo -e "$t\t$(df -k --output=used,avail "$MNT" | tail -1 | awk '{print $1"\t"$2}')\t$h\t$(docker inspect -f '{{.State.Status}}:{{.RestartCount}}' a1-mysql a1-backend | paste -sd,)" >> "$D/samples.tsv" || true; sleep 1; done; }
# 열: 시각, 응답 초, 풀 사용 중, 풀 대기, 톰캣 바쁜 스레드. 지표 자체가 5초 안에 안 오면 «무응답»
metrics(){ while :; do local t; t=$(date +%s); { curl -s -m 5 -w '\nT %{http_code} %{time_total}\n' http://127.0.0.1:9090/actuator/prometheus || true; } | awk -v t="$t" '/^hikaricp_connections_active/{a=$NF}/^hikaricp_connections_pending/{p=$NF}/^tomcat_threads_busy_threads/{b=$NF}/^T /{c=$2;s=$3}END{print t"\t"(c==200?s"\t"a"\t"p"\t"b:"무응답")}' >> "$D/metrics.tsv" || true; sleep 2; done; }
# GROUP BY 를 서버에서 하면 디스크가 찼을 때 임시 테이블을 못 만들어 1114 로 실패한다(점검 판에서 확인) → 받아서 센다
plist(){ while :; do { echo "## $(date +%s)"; timeout 4 docker exec a1-mysql mysql -uroot -p$PW -N -e "SHOW PROCESSLIST" 2>&1 | grep -v 'Using a password' | awk -F'\t' '/^[0-9]/{k=$5" | "$7;c[k]++;if($6>m[k])m[k]=$6;next}{print}END{for(k in c)print c[k]"\t최장 "m[k]"s\t"k}'; } >> "$D/processlist.txt" || true; sleep 5; done; }

run(){ local arm=$1 k=$2; D="$OUT/$arm-$k"; [ -e "$D" ] && { echo "$D 가 이미 있다"; exit 1; }; mkdir -p "$D"
  clean; cp --reflink=auto "$W/base.img" "$W/run.img"; mnt "$W/run.img"; db_up; be_up
  python3 "$HERE/probe.py" "$D/requests.tsv" "$arm$k" & local probe=$!
  sampler & local s1=$!; plist & local s2=$!; metrics & local s3=$!
  trap 'kill '"$probe $s1 $s2 $s3"' 2>/dev/null || true' EXIT
  sleep 15; ev normal; sleep "$NORM"      # 앞 15초는 예열이라 분석에서 뺀다
  if [ "$arm" = control ]; then fill_to 85; ev fill85; sleep "$FAULT"; fill_to 95; ev fill95; sleep "$REC"
  else fill_full; ev full; sleep "$FAULT"
    case $arm in
      free) unfill; ev recover free;;
      grow) truncate -s 3G "$W/run.img"; losetup -c "$LOOP"; xfs_growfs "$MNT" >/dev/null; ev recover grow;;
      restart) ev restart-begin; docker restart -t 60 a1-mysql >/dev/null || true; ev restart-returned; sleep 90; unfill; ev recover free-after-restart;;
    esac; sleep "$REC"; fi
  ev end; touch "$D/requests.tsv.stop"; wait "$probe" || true; sleep 5
  sql -N -e "SELECT title FROM notices WHERE title LIKE '$arm$k-%'" > "$D/saved.txt" || echo "대조 조회 실패" | tee "$D/VERIFY_FAILED"
  kill "$s1" "$s2" "$s3" 2>/dev/null || true; trap - EXIT
  docker logs a1-mysql > "$D/mysql.log" 2>&1; docker logs a1-backend 2>&1 | grep -E 'ERROR|WARN|Exception' | cut -c1-400 | head -3000 > "$D/backend.log" || true
  clean; rm -f "$W/run.img"; echo "판 끝 $arm-$k"; }
case ${1:?setup|run} in setup) setup;; run) run "$2" "$3";;
  all) k=0; for f in 130 150 170; do k=$((k+1)); if [ "$2" = control ]; then FAULT=90 REC=90; else FAULT=$f; fi; run "$2" $k; done; touch "$OUT/DONE";; esac
