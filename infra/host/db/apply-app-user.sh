#!/usr/bin/env bash
# 앱용 DB 계정(DB_USERNAME)을 만들고 권한을 app-user.sql 에 맞춘다. deploy.sh 가 백엔드를 바꾸기 전에 부른다.
#
#   apply-app-user.sh <env 파일>      # MYSQL_USER·MYSQL_PASSWORD·DB_USERNAME·DB_PASSWORD·MYSQL_DATABASE 를 읽는다
#
# DB_USERNAME 이 MYSQL_USER 와 같으면 계정을 나누지 않은 것이라 접속만 확인하고 끝낸다.
# 여러 번 돌려도 된다. 떠 있는 앱의 권한을 잠깐이라도 빼지 않도록 GRANT 만 하고 REVOKE 는 하지 않는다 —
# 대신 기준보다 많은 권한이 있으면 실패로 알린다.
# 비밀번호는 프로세스 인자에 올리지 않는다(표준 입력 · -e 이름).
# 종료 코드: 0 맞췄다(또는 할 일이 없다) · 1 못 맞췄다
set -euo pipefail
export MSYS_NO_PATHCONV=1

ENV_FILE="${1:?env 파일이 필요하다}"
CONTAINER="${MYSQL_CONTAINER:-shadowfit-mysql}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# 빈 데이터 폴더에서는 첫 초기화가 끝나야 접속된다. Claude 선택(사용자 미확정): 180초
WAIT_SEC="${APP_USER_WAIT_SEC:-180}"
log() { echo "[app-user] $*"; }
die() { log "$*" >&2; exit 1; }

# compose 용 .env 는 $ 를 $$ 로 적는다(deploy.sh).
value() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1 | tr -d '\r' | sed 's/\$\$/$/g'; }
OWNER="$(value MYSQL_USER)"; OWNER_PW="$(value MYSQL_PASSWORD)"
APP="$(value DB_USERNAME)"; APP_PW="$(value DB_PASSWORD)"
DB="$(value MYSQL_DATABASE)"; DB="${DB:-shadowfit}"
for v in OWNER OWNER_PW APP APP_PW; do [ -n "${!v}" ] || die "$ENV_FILE 에 값이 없다: $v"; done
case "$DB" in *[!A-Za-z0-9_]*) die "MYSQL_DATABASE 에는 영문·숫자·_ 만 쓸 수 있다(=$DB)";; esac
case "$APP" in *[!A-Za-z0-9_]*) die "DB_USERNAME 에는 영문·숫자·_ 만 쓸 수 있다(=$APP)";; esac
[ "$APP" != root ] || die "앱이 root 로 붙게 돼 있다 — DB_USERNAME 을 앱 전용 계정으로 바꿀 것"

# SQL 은 표준 입력으로 받는다. 127.0.0.1: 첫 초기화 중의 임시 서버는 소켓만 열어서, 그때 붙는 일을 막는다.
root_sql() { docker exec -i "$CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -h127.0.0.1 -uroot -N -B'; }
can_login() { # 계정 비밀번호
  MYSQL_PWD="$2" docker exec -e MYSQL_PWD "$CONTAINER" mysql -h127.0.0.1 -u"$1" -N -B -e 'SELECT 1' "$DB" >/dev/null 2>&1; }

deadline=$((SECONDS + WAIT_SEC))
until echo 'SELECT 1' | root_sql >/dev/null 2>&1; do
  [ $SECONDS -lt $deadline ] || die "MySQL 에 ${WAIT_SEC}초 안에 접속하지 못했다"
  sleep 2
done

can_login "$OWNER" "$OWNER_PW" || die "스키마 변경 계정(MYSQL_USER=$OWNER)으로 접속하지 못한다 — MYSQL_PASSWORD 가 DB 의 실제 값과 다르다. 이대로면 Flyway 가 실패한다"
if [ "$APP" = "$OWNER" ]; then
  [ "$APP_PW" = "$OWNER_PW" ] || die "같은 계정인데 DB_PASSWORD 와 MYSQL_PASSWORD 가 다르다"
  log "앱과 스키마 변경이 같은 계정($APP)이다 — 나누지 않은 상태라 할 일이 없다"
  exit 0
fi

# SQL 문자열에 그대로 들어간다. 조용히 바꾸지 않고 거부한다(mysql/apply-exporter-user.sh 와 같은 방침).
case "$APP_PW" in *\'*|*\\*) die "DB_PASSWORD 에 작은따옴표나 역슬래시를 쓸 수 없다";; esac
[ "$APP_PW" != "$OWNER_PW" ] || log "⚠️ 두 계정의 비밀번호가 같다 — 앱 비밀번호가 새면 스키마 변경 계정도 같이 뚫린다"

# 비밀번호는 마지막에 넣는다 — 값 안에 다른 자리표시자와 같은 글자가 있어도 다시 바뀌지 않게.
# bash 5.2 는 치환 결과의 & 를 «찾은 글자» 로 바꾸므로 큰따옴표로 감싼다.
sql="$(cat "$HERE/app-user.sql")"
sql="${sql//__USER__/"$APP"}"
sql="${sql//__SCHEMA_PATTERN__/"${DB//_/\\_}"}"
sql="${sql//__DB__/"$DB"}"
sql="${sql//__PASSWORD__/"$APP_PW"}"
printf '%s\n' "$sql" | root_sql || die "계정을 만들거나 권한을 주지 못했다"
if ! can_login "$APP" "$APP_PW"; then
  printf "ALTER USER '%s'@'%%' IDENTIFIED BY '%s';\n" "$APP" "$APP_PW" | root_sql || die "비밀번호를 바꾸지 못했다"
  can_login "$APP" "$APP_PW" || die "계정은 있는데 접속하지 못한다($APP)"
  log "비밀번호를 DB_PASSWORD 에 맞췄다"
fi

extra="$(root_sql <<SQL
SELECT CONCAT(PRIVILEGE_TYPE, ' ON *.*') FROM information_schema.USER_PRIVILEGES WHERE GRANTEE = '''$APP''@''%''' AND PRIVILEGE_TYPE <> 'USAGE'
UNION ALL SELECT CONCAT(PRIVILEGE_TYPE, ' ON ', TABLE_SCHEMA, '.*') FROM information_schema.SCHEMA_PRIVILEGES WHERE GRANTEE = '''$APP''@''%'''
  AND NOT (REPLACE(TABLE_SCHEMA, '\\\\', '') = '$DB' AND PRIVILEGE_TYPE IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE'))
UNION ALL SELECT CONCAT(PRIVILEGE_TYPE, ' ON ', TABLE_SCHEMA, '.', TABLE_NAME) FROM information_schema.TABLE_PRIVILEGES WHERE GRANTEE = '''$APP''@''%'''
  AND NOT (TABLE_SCHEMA = '$DB' AND TABLE_NAME = 'pose_data' AND PRIVILEGE_TYPE IN ('ALTER', 'CREATE', 'DROP'));
SQL
)" || die "권한을 확인하지 못했다"
[ -z "$extra" ] || die "앱 계정($APP)에 기준보다 많은 권한이 있다: $(printf '%s' "$extra" | paste -sd ',' -) — REVOKE 로 뺄 것"
log "앱 계정 $APP: 조회·추가·수정·삭제 + pose_data 구조 변경만 (스키마 변경은 $OWNER)"
