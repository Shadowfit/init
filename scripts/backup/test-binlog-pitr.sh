#!/usr/bin/env bash
# binlog 반출(infra/host/db/ship-binlogs.sh) + 시각 지정 복구(mysql-restore.sh --binlogs --until) 왕복 시험.
#   bash scripts/backup/test-binlog-pitr.sh      필요한 것: docker(mysql:8.4.13)·repo.mysql.com 연결. 다른 버전은 TEST_MYSQL_IMAGE=mysql:8.0.46. 끝나면 컨테이너·임시 폴더를 지운다.
#
# 시나리오: 행 3개 → 덤프 → 행 2개 더 → [시각 T] → 실수로 전부 DELETE → 1개 INSERT → 반출.
#   --until T 로 되살리면 5행(덤프 뒤 변경까지 살고 사고 직전), --until 없이면 사고 뒤 끝까지(1행).
# 반출은 가짜 aws(로컬 폴더로 복사)로, 데이터 디렉터리는 컨테이너에서 복사해 와 호스트 마운트를 흉내 낸다.
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SHIP="$ROOT/infra/host/db/ship-binlogs.sh"
C="pitr-test-$$"
WORK="$(mktemp -d)"
PASS=0; FAIL=0
cleanup() { docker rm -f "$C" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
ok()  { PASS=$((PASS + 1)); printf '  ✓ %s\n' "$1"; }
bad() { FAIL=$((FAIL + 1)); printf '  ✗ %s\n' "$1"; }
q() { docker exec -i "$C" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B "$@"' sh "$@"; }

mkdir -p "$WORK/bin" "$WORK/data" "$WORK/s3" "$WORK/state" "$WORK/bk"
cat > "$WORK/bin/aws" <<'EOT'
#!/usr/bin/env bash
# aws s3 cp <로컬> s3://버킷/경로 → $FAKE_S3/버킷/경로
[ "$1 $2" = "s3 cp" ] || exit 2
[ -f "$FAKE_DIR/aws_fail" ] && exit 1
dst="$FAKE_S3/${4#s3://}"; mkdir -p "$(dirname "$dst")"; cp "$3" "$dst"
echo "$4" >> "$FAKE_DIR/aws.log"
EOT
chmod +x "$WORK/bin/aws"
# docker 는 진짜를 부르되, FLUSH 뒤에는 데이터 디렉터리 사본을 다시 맞춘다 — 운영은 호스트에 마운트돼 늘 최신이다.
REAL_DOCKER="$(command -v docker)"
cat > "$WORK/bin/docker" <<EOT
#!/usr/bin/env bash
"$REAL_DOCKER" "\$@"; rc=\$?
case "\$*" in *"FLUSH BINARY LOGS"*) PATH="${PATH}" bash "$WORK/sync.sh";; esac
exit \$rc
EOT
chmod +x "$WORK/bin/docker"
# 호스트에 마운트된 데이터 디렉터리를 흉내 — binlog·index·auto.cnf 를 복사해 온다
cat > "$WORK/sync.sh" <<EOT
rm -rf "$WORK/data"; mkdir -p "$WORK/data"
for f in \$(docker exec "$C" sh -c 'cd /var/lib/mysql && ls binlog.* auto.cnf'); do docker cp "$C:/var/lib/mysql/\$f" "$WORK/data/\$f" >/dev/null; done
EOT
sync_data() { bash "$WORK/sync.sh"; }
ship() {
  sync_data
  : > "$WORK/aws.log"
  FAKE_DIR="$WORK" FAKE_S3="$WORK/s3" PATH="$WORK/bin:$PATH" BACKUP_S3_URI=s3://bk/mysql MYSQL_DATA_DIR="$WORK/data" \
    MYSQL_CONTAINER="$C" STATE_DIR="$WORK/state" bash "$SHIP" > "$WORK/ship.out" 2>&1
}

echo "일회용 MySQL 기동..."
# 운영 compose 처럼 KST 로 띄운다 — UTC 로만 시험해서 --until 이 9시간 어긋나는 것을 놓쳤다(2026-12-25)
docker run -d --name "$C" -e TZ=Asia/Seoul -e MYSQL_ROOT_PASSWORD=testpw -e MYSQL_DATABASE=shadowfit "${TEST_MYSQL_IMAGE:-mysql:8.4.13}" >/dev/null
for _ in $(seq 1 90); do docker logs "$C" 2>&1 | grep -q "port: 3306  MySQL Community Server" && break; sleep 2; done
for _ in $(seq 1 30); do q -e "select 1" >/dev/null 2>&1 && break; sleep 1; done

q shadowfit -e "CREATE TABLE t (id INT PRIMARY KEY, note VARCHAR(20)); INSERT INTO t VALUES (1,'가'),(2,'나'),(3,'다')"
MYSQL_CONTAINER="$C" BACKUP_DIR="$WORK/bk" BACKUP_MIN_BYTES=100 bash "$HERE/mysql-backup.sh" > "$WORK/bk.out" 2>&1
DUMP="$(ls "$WORK"/bk/shadowfit-*.sql.gz)"
gzip -dc "$DUMP" > "$WORK/dump.sql"
# mysqldump 는 서버·버전에 따라 «CHANGE MASTER TO MASTER_LOG_FILE» 또는 «CHANGE REPLICATION SOURCE TO SOURCE_LOG_FILE» 로 쓴다
POS_RE="^-- CHANGE (MASTER|REPLICATION SOURCE) TO (MASTER|SOURCE)_LOG_FILE='binlog"
grep -q -E "$POS_RE" "$WORK/dump.sql" \
  && ok "덤프 머리말에 binlog 위치가 있다: $(grep -m1 -E "$POS_RE" "$WORK/dump.sql" | cut -c4-90)" \
  || bad "덤프에 위치가 없다: $(grep -i -m2 'change' "$WORK/dump.sql")"

echo "1. 반출 — 처음"
ship || bad "반출 실패: $(cat "$WORK/ship.out")"
uuid="$(sed -n 's/^server-uuid=//p' "$WORK/data/auto.cnf")"
n1="$(ls "$WORK/s3/bk/mysql/binlog/$uuid" | wc -l | tr -d ' ')"
[ "$n1" -ge 1 ] && ok "닫힌 binlog ${n1}개를 서버 uuid 폴더에 올렸다" || bad "올린 것이 없다: $(cat "$WORK/ship.out")"
active_log() { { q -e "SHOW BINARY LOG STATUS" 2>/dev/null || q -e "SHOW MASTER STATUS"; } | awk '{print $1}'; }
active="$(active_log)"
[ ! -f "$WORK/s3/bk/mysql/binlog/$uuid/$active" ] && ok "지금 쓰는 파일($active)은 올리지 않는다" || bad "열린 파일을 올렸다"

echo "2. 쓰기 없이 다시 — 닫지도 올리지도 않는다"
ship || bad "반출 실패"
[ "$(active_log)" = "$active" ] && ok "빈 파일을 만들지 않는다" || bad "쓰기가 없는데 FLUSH 했다"
[ ! -s "$WORK/aws.log" ] && ok "다시 올리지 않는다" || bad "이미 올린 것을 또 올렸다: $(cat "$WORK/aws.log")"

echo "3. 덤프 뒤 변경 → 사고 → 반출"
q shadowfit -e "INSERT INTO t VALUES (4,'라'),(5,'마')"
ship || bad "반출 실패: $(cat "$WORK/ship.out")"   # 덤프와 사고 사이에 파일이 하나 더 생긴다(번호 빠짐 시험용)
sleep 2; T="$(docker exec "$C" date '+%Y-%m-%d %H:%M:%S')"; sleep 2
q shadowfit -e "DELETE FROM t; INSERT INTO t VALUES (99,'사고 뒤')"
ship || bad "반출 실패: $(cat "$WORK/ship.out")"
grep -q "올림 1개" "$WORK/ship.out" && ok "자란 파일을 닫아 1개 올렸다" || bad "$(cat "$WORK/ship.out")"
mkdir -p "$WORK/dl"; cp "$WORK/s3/bk/mysql/binlog/$uuid"/* "$WORK/dl/"

echo "4. 시각 지정 복구 (--until $T)"
if MYSQL_CONTAINER="$C" bash "$HERE/mysql-restore.sh" "$DUMP" --into r1 --binlogs "$WORK/dl" --until "$T" > "$WORK/r1.out" 2>&1; then
  got="$(q -e "SELECT GROUP_CONCAT(id ORDER BY id) FROM r1.t")"
  [ "$got" = "1,2,3,4,5" ] && ok "사고 직전 상태(1~5)" || bad "r1.t = $got"
else bad "복구 실패: $(tail -3 "$WORK/r1.out")"; fi
[ "$(q -e "SELECT GROUP_CONCAT(id) FROM shadowfit.t")" = "99" ] && ok "원본 DB 는 그대로(다른 DB 로 재생)" || bad "원본 DB 가 바뀌었다"

echo "4-1. 위치 지정 복구 (--until-pos)"
# docs/21 «실수로 데이터를 지웠을 때» 의 명령과 같다: 표를 지운 이벤트가 든 트랜잭션의 시작 위치.
find_delete() { # <binlog 파일> <db.표>
  q -e "SHOW BINLOG EVENTS IN '$1'" | awk -F'\t' -v t="($2)" '
    $3 ~ /[Gg]tid/ { start = $2 }
    $3 == "Table_map" && index($6, t) { hit = 1 }
    $3 == "Delete_rows" && hit { print $1 ":" start; exit }
    $3 == "Xid" { hit = 0 }'
}
P=""; for f in $(ls "$WORK/dl" | sort); do P="$(find_delete "$f" shadowfit.t)"; [ -z "$P" ] || break; done
[ -n "$P" ] && ok "지운 트랜잭션의 위치를 찾는다($P)" || bad "DELETE 위치를 찾지 못했다"
if MYSQL_CONTAINER="$C" bash "$HERE/mysql-restore.sh" "$DUMP" --into p1 --binlogs "$WORK/dl" --until-pos "$P" > "$WORK/p1.out" 2>&1; then
  got="$(q -e "SELECT GROUP_CONCAT(id ORDER BY id) FROM p1.t")"
  [ "$got" = "1,2,3,4,5" ] && ok "삭제 바로 앞까지(1~5)" || bad "p1.t = $got"
else bad "복구 실패: $(tail -3 "$WORK/p1.out")"; fi
refuse() { # <설명> <기대 문구> <인자...>
  local what="$1" want="$2"; shift 2
  if MYSQL_CONTAINER="$C" bash "$HERE/mysql-restore.sh" "$DUMP" --into p2 "$@" > "$WORK/p2.out" 2>&1; then bad "$what: 받아들였다"
  elif grep -q -- "$want" "$WORK/p2.out"; then ok "$what → 거절"
  else bad "$what: 다른 이유로 실패 $(tail -2 "$WORK/p2.out")"; fi
}
refuse "형식이 틀린 위치" "형식" --binlogs "$WORK/dl" --until-pos 123
refuse "받아 두지 않은 파일" "범위" --binlogs "$WORK/dl" --until-pos binlog.999999:200
refuse "덤프보다 앞선 위치" "덤프 시점" --binlogs "$WORK/dl" --until-pos "$(gzip -dc "$DUMP" | sed -n -E "s/^-- CHANGE .*_LOG_FILE='([^']+)'.*/\1/p"):4"
refuse "파일보다 큰 위치" "크기" --binlogs "$WORK/dl" --until-pos "${P%%:*}:999999999"
refuse "시각과 위치를 함께" "하나만" --binlogs "$WORK/dl" --until "$T" --until-pos "$P"

echo "5. 끝까지 재생 (--until 없음)"
MYSQL_CONTAINER="$C" bash "$HERE/mysql-restore.sh" "$DUMP" --into r2 --binlogs "$WORK/dl" > "$WORK/r2.out" 2>&1 || bad "복구 실패: $(tail -3 "$WORK/r2.out")"
[ "$(q -e "SELECT GROUP_CONCAT(id) FROM r2.t")" = "99" ] && ok "마지막 반출까지(99)" || bad "r2.t = $(q -e "SELECT GROUP_CONCAT(id) FROM r2.t")"

echo "5-1. 서버의 max_allowed_packet 보다 큰 삭제를 재생"
q -e "SET GLOBAL max_allowed_packet = 1048576"   # 1MB 로 줄여, 2MB 삭제로 운영의 64MB 초과를 흉내 낸다
q shadowfit -e "CREATE TABLE big (id INT PRIMARY KEY, a LONGTEXT); INSERT INTO big VALUES (1,REPEAT('a',400000)),(2,REPEAT('a',400000)),(3,REPEAT('a',400000)),(4,REPEAT('a',400000)),(5,REPEAT('a',400000)); DELETE FROM big"
ship || bad "반출 실패: $(cat "$WORK/ship.out")"
mkdir -p "$WORK/dl2"; cp "$WORK/s3/bk/mysql/binlog/$uuid"/* "$WORK/dl2/"
if MYSQL_CONTAINER="$C" bash "$HERE/mysql-restore.sh" "$DUMP" --into r6 --binlogs "$WORK/dl2" > "$WORK/r6.out" 2>&1; then
  [ "$(q -e "SELECT COUNT(*) FROM r6.big")" = "0" ] && ok "큰 삭제도 재생한다" || bad "r6.big 에 행이 남았다"
else bad "복구 실패: $(tail -3 "$WORK/r6.out")"; fi
[ "$(q -e "SELECT @@GLOBAL.max_allowed_packet")" = "1048576" ] && ok "올렸던 서버 한도를 되돌린다" || bad "max_allowed_packet 이 그대로 올라가 있다"

echo "6. 실패해야 하는 경우"
start="$(sed -n -E "s/^-- CHANGE (MASTER|REPLICATION SOURCE) TO (MASTER|SOURCE)_LOG_FILE='([^']+)'.*/\3/p" "$WORK/dump.sql")"
next="$(ls "$WORK/dl" | sort | awk -v s="$start" '!n && $0 > s { print; n = 1 }')"
last="$(ls "$WORK/dl" | sort | tail -1)"
if [ -n "$next" ] && [ "$next" != "$last" ]; then  # 시작 파일 바로 다음을 빼 본다
  mkdir -p "$WORK/gap"; cp "$WORK/dl"/* "$WORK/gap/"; rm "$WORK/gap/$next"
  if MYSQL_CONTAINER="$C" bash "$HERE/mysql-restore.sh" "$DUMP" --into r3 --binlogs "$WORK/gap" > "$WORK/r3.out" 2>&1; then bad "번호가 빠졌는데 재생했다"
  elif grep -q "번호가 비었다" "$WORK/r3.out"; then ok "번호가 빠지면 재생하지 않는다"
  else bad "다른 이유로 실패: $(tail -2 "$WORK/r3.out")"; fi
else bad "빼 볼 중간 파일이 없다(시작 $start, 파일: $(ls "$WORK/dl" | tr '\n' ' '))"; fi
gzip -dc "$DUMP" | grep -v -E "^-- CHANGE (MASTER|REPLICATION SOURCE) TO" | gzip -c > "$WORK/old.sql.gz"
MYSQL_CONTAINER="$C" bash "$HERE/mysql-restore.sh" "$WORK/old.sql.gz" --into r4 --binlogs "$WORK/dl" > "$WORK/r4.out" 2>&1 \
  && bad "위치 없는 덤프로 재생했다" || { grep -q "binlog 위치가 없다" "$WORK/r4.out" && ok "위치 없는 덤프는 거절" || bad "$(tail -2 "$WORK/r4.out")"; }
MYSQL_CONTAINER="$C" bash "$HERE/mysql-restore.sh" "$DUMP" --into r5 --binlogs "$WORK/dl" --until "어제" > "$WORK/r5.out" 2>&1 \
  && bad "잘못된 시각을 받았다" || ok "--until 형식 검사"

echo "7. 업로드 실패 → 종료 코드 1, 기록에 안 남는다"
q shadowfit -e "INSERT INTO t VALUES (100,'x')"
touch "$WORK/aws_fail"
if ship; then bad "업로드 실패인데 성공"; else ok "업로드 실패면 종료 코드 1(성공 지표를 안 올린다)"; fi
rm -f "$WORK/aws_fail"
# 실패한 실행에서 닫힌 파일 = 끝에서 두 번째(마지막은 지금 쓰는 파일)
failed="$(ls "$WORK/data" | grep -E '^binlog\.[0-9]{6}$' | sort | tail -2 | head -1)"
[ ! -f "$WORK/s3/bk/mysql/binlog/$uuid/$failed" ] && ok "실패한 파일($failed)은 올라가지 않았다" || bad "실패했는데 $failed 이 있다"
ship && [ -f "$WORK/s3/bk/mysql/binlog/$uuid/$failed" ] && ok "다음 실행에서 마저 올린다" || bad "재시도: $(cat "$WORK/ship.out")"

echo; echo "통과 $PASS, 실패 $FAIL"; [ "$FAIL" -eq 0 ]
