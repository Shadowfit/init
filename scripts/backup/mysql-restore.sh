#!/usr/bin/env bash
# mysql-backup.sh 가 만든 덤프(.sql.gz)를 되살리거나, «되살려진다» 를 확인한다.
#
# 백업은 되살려 보기 전까지 백업이 아니다 — 파일이 있다는 것과 쓸 수 있다는 것은 다르다. 그래서 기본 동작은 **확인 모드**다:
# 운영 DB 를 건드리지 않고 임시 DB 에 덤프를 부어 테이블·행 수를 보여 준 뒤 임시 DB 를 지운다. 주기적으로(예: 월 1회) 돌릴 것.
#
# 사용법:
#   mysql-restore.sh <dump.sql.gz>                     확인 모드(기본) — 임시 DB 에 부어 보고 지운다. 운영 DB 는 안 건드린다
#   mysql-restore.sh <dump.sql.gz> --keep              확인 후 임시 DB 를 지우지 않는다(내용을 직접 볼 때)
#   mysql-restore.sh <dump.sql.gz> --into <db>         실제 복구 — 지정한 DB 에 붓는다. 이미 테이블이 있으면 거절한다
#   mysql-restore.sh <dump.sql.gz> --into <db> --force 이미 있는 DB 의 테이블을 덮어쓴다(덤프에 있는 테이블은 DROP 후 재생성)
#   ... --erasures <tsv>                                부은 뒤 파기 기록(S3 의 member_erasures.tsv)을 다시 붓는다 — 아래
#   mysql-restore.sh --erasures <tsv> --into <db>      덤프 없이 파기 기록만 붓는다(덤프가 V44 전이라 표가 없었을 때, 백엔드 기동 뒤)
#   ... --health-withdrawals <tsv>                      건강정보 동의를 거둔 회원(S3 의 health_withdrawals.tsv)도 같은 방법으로 붓는다
#   ... --binlogs <dir> [--until '<YYYY-MM-DD HH:MM:SS>' | --until-pos <binlog 파일>:<위치>]
#                                                       덤프를 부은 뒤 binlog 를 재생해 덤프 뒤의 변경까지 되살린다(PITR) — 아래
#
# binlog 재생(docs/decisions/binlog-shipping.md): <dir> 에는 S3 <BACKUP_S3_URI>/binlog/<server_uuid>/ 를 통째로 받아 둔다
# (aws s3 sync). 덤프에 적힌 위치(SOURCE_LOG_FILE·POS, 2026-12-17 이후 덤프)부터 끝까지, --until 을 주면 그 시각 직전까지
# 재생한다. 시각은 **MySQL 컨테이너의 시간대**(운영은 KST)다 — 잘못 지운 시각을 넣으면 그 직전 상태가 된다.
# --until-pos 는 그 위치 앞까지 재생한다. 잘못 지운 것을 되살릴 때는 시각보다 이쪽을 쓴다 — 큰 삭제는 몇 분 걸리고 끝에 한 번에
# 확정돼서, 시각으로 자르면 그 사이 저장된 기록을 잃는다(2026-12-25 실험: 시각 1,000여 건, 위치 0건). 위치 찾는 법은 docs/21.
# 번호가 하나라도 빠졌으면 재생하지 않는다(빠진 구간 뒤를 재생하면 어긋난 DB 가 된다).
#
# 파기 기록(docs/decisions/erasure-survives-restore.md): 덤프 뒤에 탈퇴한 회원은 덤프에 살아 있다. 복원할 때 **반드시**
# S3 의 <BACKUP_S3_URI>/erasures/member_erasures.tsv 를 받아 --erasures 로 함께 붓는다. 백엔드가 기동하며 되살아난 회원을
# 탈퇴와 같은 길로 다시 지운다(ErasureReplayService). 확인 모드에서도 붓고 «되살아난 회원 N명» 을 보여 준다.
#
# 건강정보 동의 철회(#1512): 덤프 뒤에 동의를 거둔 회원의 키·몸무게도 덤프에 살아 있다. erasures/health_withdrawals.tsv 를 받아
# --health-withdrawals 로 함께 붓는다. 백엔드가 기동하며 다시 지운다(HealthWithdrawalReplayService).
#
# 호스트를 잃은 뒤의 실제 복구 순서는 docs/21-backup-and-restore.md 에 있다. 운영 DB(shadowfit)에 --into 로 부을 때는
# **백엔드를 먼저 멈출 것** — 붓는 동안 쓰기가 들어오면 덤프 시점과 섞인다.
#
# 환경변수: MYSQL_CONTAINER (기본 shadowfit-mysql) · SOURCE_DATABASE (binlog 안의 DB 이름, 기본 shadowfit)
#           MYSQLBINLOG_IMAGE (mysqlbinlog 가 들어 있는 이미지. 비우면 MySQL 컨테이너와 같은 이미지에 공식 클라이언트 패키지를
#           깔아 쓴다 — repo.mysql.com 에 닿아야 한다)
# 종료 코드: 0 성공 · 1 실패
set -euo pipefail
export MSYS_NO_PATHCONV=1

CONTAINER="${MYSQL_CONTAINER:-shadowfit-mysql}"

log() { printf '%s [restore] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
die() { log "실패: $*" >&2; exit 1; }
usage() { sed -n '2,/^set -euo/{/^#/p}' "$0" | sed 's/^# \{0,1\}//'; exit 1; }

DUMP=""
INTO=""
FORCE=0
KEEP=0
ERASURES=""
HEALTH=""
BINLOGS=""
UNTIL=""
UNTIL_POS=""
while [ $# -gt 0 ]; do
  case "$1" in
    --into) [ $# -ge 2 ] || usage; INTO="$2"; shift 2;;
    --force) FORCE=1; shift;;
    --keep) KEEP=1; shift;;
    --erasures) [ $# -ge 2 ] || usage; ERASURES="$2"; shift 2;;
    --health-withdrawals) [ $# -ge 2 ] || usage; HEALTH="$2"; shift 2;;
    --binlogs) [ $# -ge 2 ] || usage; BINLOGS="$2"; shift 2;;
    --until) [ $# -ge 2 ] || usage; UNTIL="$2"; shift 2;;
    --until-pos) [ $# -ge 2 ] || usage; UNTIL_POS="$2"; shift 2;;
    -h|--help) usage;;
    -*) die "알 수 없는 옵션: $1";;
    *) [ -z "$DUMP" ] || die "덤프 파일은 하나만 받는다"; DUMP="$1"; shift;;
  esac
done
ERASURES_ONLY=0
if [ -z "$DUMP" ] && [ -n "$ERASURES$HEALTH" ]; then
  [ -n "$INTO" ] || die "덤프 없이 파기 기록만 부을 때는 --into <db> 가 필요하다"
  ERASURES_ONLY=1
fi
[ -n "$DUMP" ] || [ "$ERASURES_ONLY" -eq 1 ] || usage
[ "$ERASURES_ONLY" -eq 1 ] || [ -f "$DUMP" ] || die "덤프 파일이 없다: $DUMP"
for tsv in "$ERASURES" "$HEALTH"; do
  [ -n "$tsv" ] || continue
  [ -f "$tsv" ] || die "파기 기록 파일이 없다: $tsv"
  # 한 줄 = 회원id<TAB>가입시각|NULL<TAB>파기(철회)시각 (UTC, export-erasures.sh). 형식이 하나라도 어긋나면 붓지 않는다.
  ts='[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?'
  bad="$(grep -c -v -E "^[0-9]+	(NULL|$ts)	$ts$" "$tsv" || true)"
  [ "$bad" = "0" ] || die "파기 기록 파일에 형식이 어긋난 줄이 ${bad}개 있다: $tsv"
done
if [ -n "$UNTIL" ]; then
  [ -n "$BINLOGS" ] || die "--until 은 --binlogs 와 함께 쓴다"
  [[ "$UNTIL" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}\ [0-9]{2}:[0-9]{2}:[0-9]{2}$ ]] || die "--until 은 'YYYY-MM-DD HH:MM:SS' 형식(=$UNTIL)"
fi
if [ -n "$UNTIL_POS" ]; then
  [ -n "$BINLOGS" ] || die "--until-pos 는 --binlogs 와 함께 쓴다"
  [ -z "$UNTIL" ] || die "--until 과 --until-pos 는 하나만 쓴다"
  [[ "$UNTIL_POS" =~ ^([A-Za-z0-9_-]+\.[0-9]{6}):([1-9][0-9]*)$ ]] || die "--until-pos 는 '<binlog 파일>:<위치>' 형식, 예: binlog.000012:4567 (=$UNTIL_POS)"
  STOP_FILE="${BASH_REMATCH[1]}"; STOP_POS="${BASH_REMATCH[2]}"
fi
if [ -n "$BINLOGS" ]; then
  [ "$ERASURES_ONLY" -eq 0 ] || die "--binlogs 는 덤프와 함께 쓴다"
  [ -d "$BINLOGS" ] || die "binlog 디렉터리가 없다: $BINLOGS"
  # 덤프 머리말의 위치 — mysqldump --source-data=2 가 남긴다. 없으면 어디부터 재생할지 모른다.
  pos_line="$(gzip -dc "$DUMP" | head -n 60 | grep -m1 -E "^-- CHANGE (REPLICATION SOURCE|MASTER) TO" || true)"
  START_FILE="$(printf '%s' "$pos_line" | sed -n -E "s/.*(SOURCE|MASTER)_LOG_FILE='([^']+)'.*/\2/p")"
  START_POS="$(printf '%s' "$pos_line" | sed -n -E "s/.*(SOURCE|MASTER)_LOG_POS=([0-9]+).*/\2/p")"
  [ -n "$START_FILE" ] && [ -n "$START_POS" ] \
    || die "이 덤프에는 binlog 위치가 없다(2026-12-17 전 덤프) — binlog 를 이어 재생할 수 없다"
  [ -f "$BINLOGS/$START_FILE" ] || die "덤프가 가리키는 $START_FILE 이 $BINLOGS 에 없다 — 다른 서버 폴더를 받았거나 덜 받았다"
  # 시작 파일부터 번호가 끊기지 않고 이어지는 것만 쓴다
  LOGS=()
  want=$((10#${START_FILE##*.}))
  prefix="${START_FILE%.*}"
  for p in $(ls -1 "$BINLOGS" | grep -E "^${prefix}\.[0-9]{6}$" | sort); do
    num=$((10#${p##*.}))
    [ "$num" -lt "$want" ] && continue
    [ "$num" -eq "$want" ] || die "binlog 번호가 비었다: $(printf '%s.%06d' "$prefix" "$want") 이 없다(다음이 $p) — 재생하지 않는다"
    LOGS+=("$p"); want=$((want + 1))
    # mysqlbinlog 의 --stop-position 은 마지막 파일에만 걸린다 — 멈출 파일을 마지막으로 만든다
    [ "$p" != "${STOP_FILE:-}" ] || break
  done
  if [ -n "$UNTIL_POS" ]; then
    [ "${LOGS[${#LOGS[@]}-1]}" = "$STOP_FILE" ] || die "--until-pos 의 $STOP_FILE 이 재생할 범위($START_FILE 부터 ${LOGS[${#LOGS[@]}-1]} 까지)에 없다"
    [ "$STOP_FILE" != "$START_FILE" ] || [ "$STOP_POS" -gt "$START_POS" ] || die "--until-pos 가 덤프 시점($START_FILE:$START_POS)보다 앞이다 — 더 오래된 덤프를 쓸 것"
    [ "$STOP_POS" -le "$(wc -c < "$BINLOGS/$STOP_FILE")" ] || die "--until-pos 의 위치가 $STOP_FILE 의 크기를 넘는다"
  fi
fi
if [ -n "$INTO" ]; then
  case "$INTO" in *[!A-Za-z0-9_]*|'') die "--into 의 DB 이름에는 영문·숫자·_ 만 쓸 수 있다(=$INTO)";; esac
  [ "$KEEP" -eq 0 ] || die "--keep 은 확인 모드에서만 쓴다"
fi

command -v docker >/dev/null 2>&1 || die "docker 가 없다"
docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null | grep -qx true \
  || die "컨테이너 '$CONTAINER' 가 실행 중이 아니다"

# 컨테이너 안에서만 비밀번호를 쓴다 — 호스트 명령행·환경에 올리지 않는다.
mysql_exec() { docker exec -i "$CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot --default-character-set=utf8mb4 "$@"' sh "$@"; }
sql() { mysql_exec -N -B -e "$1"; }

# 파기 기록을 대상 DB 에 붓고 «되살아난 회원» 수를 센다. 같은 id 의 기록은 바꿔 쓴다(REPLACE).
load_erasures() {
  local db="$1" n
  n="$(sql "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$db' AND table_name='member_erasures'")"
  if [ "$n" != "1" ]; then
    log "⚠️ '$db' 에 member_erasures 가 없다(V44 전의 덤프). 백엔드를 기동해 Flyway 가 표를 만든 뒤 다시: $0 --erasures $ERASURES --into $db"
    return 0
  fi
  awk -F'\t' 'BEGIN { print "SET time_zone = '\''+00:00'\'';" }
       { c = ($2 == "NULL") ? "NULL" : "'\''" $2 "'\''";
         printf "REPLACE INTO member_erasures (member_id, member_created_at, erased_at) VALUES (%s, %s, '\''%s'\'');\n", $1, c, $3 }' \
    "$ERASURES" | mysql_exec "$db" || die "파기 기록을 붓지 못했다"
  log "파기 기록 $(wc -l < "$ERASURES" | tr -d ' ')건을 부었다"
  n="$(sql "SELECT COUNT(*) FROM \`$db\`.users u JOIN \`$db\`.member_erasures e ON e.member_id = u.id AND u.created_at <=> e.member_created_at")"
  log "되살아난 탈퇴 회원: ${n}명 — 백엔드가 기동하며 다시 지운다(ErasureReplayService). 기동 로그의 «재삭제» 줄로 확인할 것"
}

# 건강정보 동의를 거둔 회원을 대상 DB 에 붓는다. id 와 가입 시각이 모두 같은 회원만 — 복원 뒤 같은 id 를 받은 다른 사람을 지우지 않게.
load_health() {
  local db="$1" n
  n="$(sql "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$db' AND table_name='health_consent_withdrawals'")"
  if [ "$n" != "1" ]; then
    log "⚠️ '$db' 에 health_consent_withdrawals 가 없다(V59 전의 덤프). 백엔드를 기동해 Flyway 가 표를 만든 뒤 다시: $0 --health-withdrawals $HEALTH --into $db (그다음 백엔드를 다시 시작)"
    return 0
  fi
  awk -F'\t' 'BEGIN { print "SET time_zone = '\''+00:00'\'';" }
       { c = ($2 == "NULL") ? "NULL" : "'\''" $2 "'\''";
         printf "INSERT INTO health_consent_withdrawals (member_id, withdrawn_at) SELECT id, '\''%s'\'' FROM users WHERE id = %s AND created_at <=> %s ON DUPLICATE KEY UPDATE withdrawn_at = VALUES(withdrawn_at);\n", $3, $1, c }' \
    "$HEALTH" | mysql_exec "$db" || die "건강정보 동의 철회 기록을 붓지 못했다"
  n="$(sql "SELECT COUNT(*) FROM \`$db\`.health_consent_withdrawals")"
  log "건강정보 동의를 거둔 회원: ${n}명(파일 $(wc -l < "$HEALTH" | tr -d ' ')건) — 백엔드가 기동하며 되살아난 키·몸무게·칼로리를 다시 지운다"
}

if [ "$ERASURES_ONLY" -eq 1 ]; then
  [ -z "$ERASURES" ] || load_erasures "$INTO"
  [ -z "$HEALTH" ] || load_health "$INTO"
  exit 0
fi

# 부어 보기 전에 파일부터 본다 — 깨진 파일을 DB 에 부으면 반쯤 들어간 채로 멈춘다.
gzip -t "$DUMP" 2>/dev/null || die "압축 파일이 손상됐다: $DUMP"
gzip -dc "$DUMP" | tail -n 3 | grep -q -- '-- Dump completed' \
  || die "덤프가 끝까지 가지 못한 파일이다('Dump completed' 줄이 없다): $DUMP"

if [ -n "$INTO" ]; then
  TARGET="$INTO"
  exists="$(sql "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='$TARGET'")"
  if [ "$exists" = "1" ]; then
    tables="$(sql "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$TARGET'")"
    if [ "$tables" != "0" ] && [ "$FORCE" -ne 1 ]; then
      die "'$TARGET' 에 이미 테이블이 ${tables}개 있다 — 덮어쓰려면 --force (백엔드를 멈췄는지 확인할 것)"
    fi
  else
    sql "CREATE DATABASE \`$TARGET\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
    log "DB 생성: $TARGET"
  fi
  log "실제 복구: $DUMP → $TARGET"
else
  TARGET="restore_verify_$(date '+%Y%m%d%H%M%S')_$$"
  sql "CREATE DATABASE \`$TARGET\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
  log "확인 모드: 임시 DB '$TARGET' 에 부어 본다(운영 DB 는 건드리지 않는다)"
  drop_temp() {
    if [ "$KEEP" -eq 1 ]; then
      log "임시 DB '$TARGET' 를 남겨 둔다(--keep). 지우려면: DROP DATABASE \`$TARGET\`"
    else
      sql "DROP DATABASE IF EXISTS \`$TARGET\`" || log "임시 DB '$TARGET' 를 지우지 못했다 — 직접 지울 것" >&2
    fi
  }
fi
# 끝날 때(실패해도) 되돌릴 것: 재생하느라 올린 서버 한도, 확인 모드의 임시 DB
OLD_PACKET=""
on_exit() {
  [ -z "$OLD_PACKET" ] || sql "SET GLOBAL max_allowed_packet = $OLD_PACKET" \
    || log "⚠️ max_allowed_packet 을 되돌리지 못했다 — SET GLOBAL max_allowed_packet = $OLD_PACKET (재시작해도 돌아온다)" >&2
  [ -n "$INTO" ] || drop_temp
}
trap on_exit EXIT

start="$(date +%s)"
gzip -dc "$DUMP" | mysql_exec "$TARGET" || die "붓는 중 실패했다 — 대상 DB 가 반쯤 채워졌을 수 있다"
elapsed=$(( $(date +%s) - start ))
log "부음 완료: ${elapsed}초"

# 부은 결과를 요약한다 — «에러 없이 끝났다» 만으로는 테이블이 비어 있어도 성공처럼 보인다.
tables="$(sql "SELECT table_name FROM information_schema.tables WHERE table_schema='$TARGET' AND table_type='BASE TABLE' ORDER BY table_name")"
[ -n "$tables" ] || die "부은 뒤 테이블이 하나도 없다 — 빈 덤프이거나 다른 DB 용 덤프다"
n_tables="$(printf '%s\n' "$tables" | wc -l | tr -d ' ')"
log "테이블 ${n_tables}개 — 행 수(정확한 COUNT):"
total=0
for t in $tables; do
  c="$(sql "SELECT COUNT(*) FROM \`$TARGET\`.\`$t\`")"
  total=$((total + c))
  printf '    %-40s %12s\n' "$t" "$c"
done
log "행 합계: $total"

# 마이그레이션 버전이 있으면 함께 보여 준다 — «어느 시점의 스키마인가» 가 복구 직후 가장 먼저 필요한 정보다.
if printf '%s\n' "$tables" | grep -qx 'flyway_schema_history'; then
  ver="$(sql "SELECT CONCAT('V', version, ' (', description, ')') FROM \`$TARGET\`.flyway_schema_history WHERE success=1 ORDER BY installed_rank DESC LIMIT 1" || true)"
  log "마지막 Flyway 마이그레이션: ${ver:-(없음)}"
fi

# binlog 재생 — 덤프 시점 뒤의 변경. 운영 DB 이름(binlog 안의 이름)을 대상 DB 로 바꿔 그 DB 의 것만 재생한다.
if [ -n "$BINLOGS" ]; then
  SRC_DB="${SOURCE_DATABASE:-shadowfit}"
  # 운영 이미지(Oracle Linux 판)에는 mysqlbinlog 가 없다(2026-12-17 운영·CI 에서 확인). 예전에는 같은 버전의 -debian 판을 띄웠는데
  # 8.4 에는 그 이미지가 없다(2026-12-23 확인). 그래서 운영과 같은 이미지를 일회용으로 띄워, 서버와 같은 버전의 공식 패키지
  # (mysql-community-client, 약 3.5MB)를 이미지에 든 MySQL 키로 서명 확인한 뒤 깔아 쓴다. 표준 출력에는 mysqlbinlog 것만 나간다.
  img="${MYSQLBINLOG_IMAGE:-}"
  reader=(mysqlbinlog)
  if [ -z "$img" ]; then
    img="$(docker inspect -f '{{.Config.Image}}' "$CONTAINER")"
    # shellcheck disable=SC2016 # 컨테이너 안에서 펼친다
    reader=(bash -c 'set -euo pipefail
      { v="$(mysqld --version | sed -n -E "s/.*Ver ([0-9]+\.[0-9]+\.[0-9]+).*/\1/p")"
        el="$(sed -n -E "s/^VERSION_ID=\"?([0-9]+).*/\1/p" /etc/os-release)"
        a="$(uname -m)"
        curl -fsS --retry 3 --max-time 120 -o /tmp/c.rpm "https://repo.mysql.com/yum/mysql-${v%.*}-community/el/$el/$a/mysql-community-client-$v-1.el$el.$a.rpm"
        rpm --import /etc/pki/rpm-gpg/RPM-GPG-KEY-mysql*
        rpm -K /tmp/c.rpm | grep -q "signatures OK"
        rpm -i --nodeps --force /tmp/c.rpm; } >&2 || { echo "mysqlbinlog 를 준비하지 못했다(이미지에 curl·rpm 이 없거나 repo.mysql.com 에 못 닿는다) — MYSQLBINLOG_IMAGE 로 지정할 것" >&2; exit 1; }
      exec mysqlbinlog "$@"' mysqlbinlog)
  fi
  abs="$(cd "$BINLOGS" && pwd)"
  args=(--start-position="$START_POS" --database="$TARGET")
  [ "$SRC_DB" = "$TARGET" ] || args+=(--rewrite-db="$SRC_DB->$TARGET")
  [ -z "$UNTIL" ] || args+=(--stop-datetime="$UNTIL")
  [ -z "$UNTIL_POS" ] || args+=(--stop-position="$STOP_POS")
  # mysqlbinlog 는 --stop-datetime 을 **자기** 시간대로 읽는다. 일회용 컨테이너는 UTC 라, 운영(KST)에서 고른 시각이 9시간 뒤로 읽혀
  # 막으려던 사고까지 재생했다(2026-12-25). 원본 컨테이너의 UTC 차이를 넘긴다 — 이름(Asia/Seoul)이 아니라 숫자라 tzdata 가 없어도 된다.
  off="$(docker exec "$CONTAINER" date +%z)"
  [[ "$off" =~ ^([+-])([0-9]{2})([0-9]{2})$ ]] || die "MySQL 컨테이너의 시간대를 읽지 못했다: '$off'"
  case "${BASH_REMATCH[1]}" in +) sign=- ;; *) sign=+ ;; esac   # POSIX TZ 는 부호가 반대다
  tz="LOCAL${sign}${BASH_REMATCH[2]}:${BASH_REMATCH[3]}"
  # mysqlbinlog 는 한 문장이 바꾼 행을 모두 BINLOG 문 하나로 묶는다. 큰 삭제면 서버 한도(기본 64MB)를 넘어 ERROR 1153 으로 멈춘다.
  # 클라이언트 한도만 올리면 소용없다(2026-12-27 재현: 86MB, 클라이언트 1GB 여도 실패, 서버를 올리면 성공). 재생하는 동안만
  # MySQL 의 최댓값 1GB 로 올린다 — 새로 붙는 연결에만 적용되고 on_exit 이 되돌린다. 1GB 를 넘는 문장은 여전히 실패한다.
  packet="$(sql "SELECT @@GLOBAL.max_allowed_packet")"
  sql "SET GLOBAL max_allowed_packet = 1073741824"
  OLD_PACKET="$packet"
  start="$(date +%s)"
  log "binlog 재생: ${#LOGS[@]}개, mysqlbinlog 는 $img 에서"
  docker run --rm -e TZ="$tz" -v "$abs:/binlogs:ro" -w /binlogs --entrypoint "${reader[0]}" "$img" "${reader[@]:1}" "${args[@]}" "${LOGS[@]}" \
    | mysql_exec --max-allowed-packet=1G || die "binlog 재생 중 실패했다 — 대상 DB 가 덤프와 binlog 사이 어딘가다"
  log "binlog 재생 완료: ${#LOGS[@]}개(${LOGS[0]}:$START_POS → ${LOGS[${#LOGS[@]}-1]})${UNTIL:+, $UNTIL 직전까지}${UNTIL_POS:+, $UNTIL_POS 앞까지}, $(( $(date +%s) - start ))초"
fi

if [ -n "$ERASURES" ]; then
  load_erasures "$TARGET"
elif printf '%s\n' "$tables" | grep -qx 'member_erasures'; then
  log "⚠️ 파기 기록(--erasures)을 붓지 않았다 — 덤프 뒤에 탈퇴한 회원이 되살아난 채다. S3 의 erasures/member_erasures.tsv 를 받아 다시 할 것"
fi
if [ -n "$HEALTH" ]; then
  load_health "$TARGET"
elif printf '%s\n' "$tables" | grep -qx 'health_consent_withdrawals'; then
  log "⚠️ 건강정보 동의 철회 기록(--health-withdrawals)을 붓지 않았다 — 덤프 뒤에 거둔 회원의 키·몸무게가 되살아난 채다. S3 의 erasures/health_withdrawals.tsv 를 받아 다시 할 것"
fi

if [ -n "$INTO" ]; then
  log "복구 완료 → '$TARGET'. 백엔드를 이 DB 로 붙인 뒤 flyway 가 더 올릴 것이 있는지(기동 로그) 확인할 것"
else
  log "확인 완료 — 이 덤프는 부어진다"
fi
