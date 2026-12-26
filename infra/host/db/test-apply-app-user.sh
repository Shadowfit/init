#!/usr/bin/env bash
# apply-app-user.sh 시험 — 일회용 MySQL 로 «데이터가 든 DB 를 두 계정으로 옮기는» 과정을 그대로 해 본다. Docker 가 필요하다(1~2분).
#   bash infra/host/db/test-apply-app-user.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "$0")" && pwd)"
C="app-user-test-$$"; W="$(mktemp -d)"; pass=0; bad=0
trap 'docker rm -fv "$C" >/dev/null 2>&1 || true; rm -rf "$W"' EXIT
ok() { pass=$((pass + 1)); echo "  ✓ $1"; }
no() { bad=$((bad + 1)); echo "  ✗ $1"; }
yes_() { local n="$1"; shift; if "$@" >"$W/out" 2>&1; then ok "$n"; else no "$n: $(tail -2 "$W/out")"; fi; }
not_() { local n="$1" want="$2"; shift 2; if "$@" >"$W/out" 2>&1; then no "$n: 통과해 버렸다"; elif grep -q "$want" "$W/out"; then ok "$n"; else no "$n: 다른 이유로 실패 — $(tail -2 "$W/out")"; fi; }

# DB 이름에 _ 를 넣어 «_ 는 아무 글자» 규칙도 본다. 비밀번호에는 셸·치환에서 특별한 글자를 넣는다.
env_file() { printf 'MYSQL_DATABASE=shadow_fit\nMYSQL_USER=owner\nMYSQL_PASSWORD=own$$er&1\nDB_USERNAME=%s\nDB_PASSWORD=%s\n' "$1" "$2" > "$W/env"; }
apply() { MYSQL_CONTAINER="$C" bash "$HERE/apply-app-user.sh" "$W/env"; }
sql() { MYSQL_PWD="$2" docker exec -e MYSQL_PWD "$C" mysql -h127.0.0.1 -u"$1" -N -B shadow_fit -e "$3"; }
APP_PW='a&p$p"1 `x'; APP_ENV='a&p$$p"1 `x'

docker run -d --name "$C" -e MYSQL_ROOT_PASSWORD=rootpw -e MYSQL_DATABASE=shadow_fit -e MYSQL_USER=owner -e 'MYSQL_PASSWORD=own$er&1' "${TEST_MYSQL_IMAGE:-mysql:8.4.13}" >/dev/null
echo "1. 나누기 전 — 같은 계정"
env_file owner 'own$$er&1'
yes_ "MySQL 이 막 뜨는 중에 불러도 기다렸다가 끝난다" apply
yes_ "새 계정을 만들지 않았다" test "$(sql root rootpw "SELECT COUNT(*) FROM mysql.user WHERE user NOT LIKE 'mysql.%' AND user NOT IN ('root','owner')")" = 0

echo "2. 표가 아직 없는 새 DB"
env_file app_user "$APP_ENV"
yes_ "pose_data 가 없어도 권한을 준다" apply

echo "3. 데이터가 든 DB"
sql root rootpw "CREATE DATABASE shadowXfit; CREATE TABLE shadowXfit.t (id INT);
CREATE TABLE users (id INT PRIMARY KEY); INSERT INTO users VALUES (1);
CREATE TABLE pose_data (id INT, m INT) PARTITION BY RANGE (m) (PARTITION p1 VALUES LESS THAN (1), PARTITION pfuture VALUES LESS THAN MAXVALUE)"
yes_ "다시 돌려도 된다" apply
yes_ "조회·추가·수정·삭제" sql app_user "$APP_PW" "SELECT * FROM users; INSERT INTO users VALUES (2); UPDATE users SET id=3 WHERE id=2; DELETE FROM users WHERE id=3"
yes_ "파티션 지우기·나누기" sql app_user "$APP_PW" "ALTER TABLE pose_data DROP PARTITION p1; ALTER TABLE pose_data REORGANIZE PARTITION pfuture INTO (PARTITION p2 VALUES LESS THAN (2), PARTITION pfuture VALUES LESS THAN MAXVALUE)"
for q in "DROP TABLE users" "TRUNCATE TABLE users" "ALTER TABLE users ADD x INT" "CREATE TABLE made (id INT)" "SELECT * FROM shadowXfit.t" "SELECT * FROM mysql.user" "SELECT 1 INTO OUTFILE '/tmp/x'" "GRANT SELECT ON shadow_fit.* TO 'app_user'@'%'"; do
  not_ "막힘: $q" denied sql app_user "$APP_PW" "$q"
done
yes_ "스키마 변경 계정은 그대로 표를 바꾼다" sql owner 'own$er&1' "ALTER TABLE users ADD x INT"

echo "4. 비밀번호 교체 · 잘못된 설정"
env_file app_user next-pw
yes_ "DB_PASSWORD 를 바꾸면 따라간다" apply
yes_ "새 비밀번호로 접속" sql app_user next-pw "SELECT 1"
sql root rootpw "GRANT DROP ON shadow_fit.* TO 'app_user'@'%'"
not_ "권한이 더 있으면 알린다" "DROP ON" apply
sql root rootpw "REVOKE DROP ON shadow_fit.* FROM 'app_user'@'%'"
yes_ "빼면 다시 통과한다" apply
env_file root rootpw;       not_ "root 거부" "root" apply
env_file app_user "a'b";    not_ "작은따옴표 거부" "작은따옴표" apply
env_file owner other;       not_ "같은 계정인데 비밀번호가 다르면 거부" "다르다" apply
env_file app_user next-pw; sed -i 's/^MYSQL_PASSWORD=.*/MYSQL_PASSWORD=wrong/' "$W/env"
not_ "스키마 변경 계정의 비밀번호가 틀리면 멈춘다" "Flyway" apply
echo; echo "통과 $pass · 실패 $bad"; [ $bad = 0 ]
