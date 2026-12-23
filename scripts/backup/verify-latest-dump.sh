#!/usr/bin/env bash
# 가장 최근 덤프가 정말 되살려지는지 매주 확인한다 — shadowfit-restore-verify.timer 가 부른다.
#
# 운영 MySQL 과 떨어진 **일회용 MySQL 컨테이너**(네트워크 없음·메모리 한도)에 붓고 지운다. 운영 컨테이너의 임시 DB 에 붓지 않는
# 이유: 부은 것이 전부 binlog 에 남아 S3 로 반출되고, 버퍼풀을 밀어낸다.
#
# 보는 것: ① 끝까지 부어진다(mysql-restore.sh) ② Flyway 버전이 있다 ③ 버전이 운영과 같으면 테이블 목록도 같다
#         ④ 덤프 전에 가입한 회원이 빠지지 않았다 — 되살린 회원 수 ≥ 지금 운영에서 «덤프 전에 가입한» 회원 수(탈퇴는 운영 쪽만 줄인다)
# 성공하면 STATE_DIR/restore-verified.at 에 시각을 남긴다. publish-host-metrics.sh 가 «며칠 지났나» 를 올리고 8일이면 알람
# (infra/terraform/alarm_host.tf restore_verify_stale). 실패를 세지 않고 «성공이 없음» 을 보므로 아예 안 돈 것도 잡힌다.
#
# 🔴 못 보는 것: **S3 에 있는 사본을 내려받아 붓는 것.** 호스트 역할은 버킷을 읽지 못하고(침해 대비), 저장소가 공개라 개인정보가 든
#    덤프를 GitHub Actions 러너로 가져가지도 않는다. 여기서 붓는 것은 S3 에 올린 바로 그 파일의 호스트 사본이다.
#    S3 사본·사진·binlog 까지 잇는 확인은 사람이 하는 복구 훈련(docs/21)의 몫이다.
#
# Claude 선택(사용자 미확정): 메모리 한도 512MB·CPU 0.5개 — t3.medium 에서 백엔드·AI 몫을 건드리지 않게. 모자라면 이 컨테이너가 먼저 죽는다.
#
# 환경변수: BACKUP_DIR(기본 /var/backups/shadowfit) · MYSQL_CONTAINER(기본 shadowfit-mysql) · MYSQL_DATABASE(기본 shadowfit)
#           STATE_DIR(기본 /var/lib/shadowfit) · VERIFY_CONTAINER(기본 shadowfit-restore-verify) · VERIFY_CPUS(기본 0.5)
# 종료 코드: 0 확인됨 · 1 실패
set -euo pipefail
export MSYS_NO_PATHCONV=1

DIR="${BACKUP_DIR:-/var/backups/shadowfit}"
PROD="${MYSQL_CONTAINER:-shadowfit-mysql}"
DB="${MYSQL_DATABASE:-shadowfit}"
STATE_DIR="${STATE_DIR:-/var/lib/shadowfit}"
TMP_C="${VERIFY_CONTAINER:-shadowfit-restore-verify}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
log() { echo "[restore-verify] $*"; }
die() { log "실패: $*" >&2; exit 1; }

case "$DB" in *[!A-Za-z0-9_]*|'') die "MYSQL_DATABASE 에는 영문·숫자·_ 만 쓸 수 있다(=$DB)";; esac
[ "$TMP_C" != "$PROD" ] || die "VERIFY_CONTAINER 가 운영 컨테이너와 같다"

# shellcheck disable=SC2012
dump="$(ls -1 "$DIR/$DB"-*.sql.gz 2>/dev/null | sort | tail -1 || true)"
[ -n "$dump" ] || die "$DIR 에 덤프가 없다"
stamp="$(basename "$dump" | sed -n -E 's/.*-([0-9]{8})-([0-9]{2})([0-9]{2})([0-9]{2})\.sql\.gz$/\1 \2:\3:\4/p')"
taken="$(date -d "$stamp" +%s)" || die "덤프 이름에서 시각을 읽지 못했다: $dump"
log "덤프: $(basename "$dump") ($(wc -c < "$dump" | tr -d ' ')B, $(( ($(date +%s) - taken) / 3600 ))시간 전)"

image="$(docker inspect -f '{{.Config.Image}}' "$PROD")" || die "운영 컨테이너 '$PROD' 가 없다"
sql_in() { docker exec "$1" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B -e "$1"' sh "$2"; }

cleanup() { docker rm -f -v "$TMP_C" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup   # 지난번에 죽어 남은 것
MYSQL_ROOT_PASSWORD="$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"
export MYSQL_ROOT_PASSWORD   # 값은 명령행에 올리지 않는다(-e 이름만)
docker run -d --name "$TMP_C" --network none --memory 512m --cpus "${VERIFY_CPUS:-0.5}" --oom-score-adj 1000 -e MYSQL_ROOT_PASSWORD "$image" \
  --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci \
  --skip-log-bin --innodb-buffer-pool-size=64M --performance-schema=OFF >/dev/null || die "일회용 MySQL 을 띄우지 못했다"
# 공식 이미지는 초기화용 임시 서버(port: 0)를 거친다 — 본 서버(3306)가 준비됐다는 줄을 기다린다.
up=""
for _ in $(seq 1 150); do
  if docker logs "$TMP_C" 2>&1 | grep -qE 'ready for connections.*port: 3306'; then up=1; break; fi
  [ "$(docker inspect -f '{{.State.Running}}' "$TMP_C")" = "true" ] || break
  sleep 2
done
[ -n "$up" ] || { docker logs --tail 5 "$TMP_C" >&2 2>&1 || true; die "일회용 MySQL 이 준비되지 않았다"; }

MYSQL_CONTAINER="$TMP_C" bash "$HERE/mysql-restore.sh" "$dump" --into "$DB" || die "덤프가 부어지지 않는다: $dump"

ver_q="SELECT version FROM $DB.flyway_schema_history WHERE success=1 AND version IS NOT NULL ORDER BY installed_rank DESC LIMIT 1"
tab_q="SELECT table_name FROM information_schema.tables WHERE table_schema='$DB' ORDER BY table_name"
got_ver="$(sql_in "$TMP_C" "$ver_q")" || die "되살린 DB 에서 Flyway 버전을 읽지 못했다"
[ -n "$got_ver" ] || die "되살린 DB 에 Flyway 기록이 비어 있다"
prod_ver="$(sql_in "$PROD" "$ver_q")" || die "운영 DB 를 읽지 못했다"
if [ "$got_ver" = "$prod_ver" ]; then
  missing="$(comm -13 <(sql_in "$TMP_C" "$tab_q" | LC_ALL=C sort) <(sql_in "$PROD" "$tab_q" | LC_ALL=C sort) | tr '\n' ' ')"
  [ -z "$missing" ] || die "운영에 있는 테이블이 덤프에 없다: $missing"
else
  log "덤프는 V$got_ver, 운영은 V$prod_ver — 덤프 뒤에 배포가 있었다. 테이블 목록은 비교하지 않는다"
fi
# 덤프 시작 1분 전까지 가입한 회원만 — 시계 차이로 경계에 걸리는 사람을 세지 않게
want="$(sql_in "$PROD" "SELECT COUNT(*) FROM $DB.users WHERE UNIX_TIMESTAMP(created_at) < $((taken - 60))")" || die "운영 회원 수를 읽지 못했다"
got="$(sql_in "$TMP_C" "SELECT COUNT(*) FROM $DB.users")" || die "되살린 회원 수를 읽지 못했다"
[ "$got" -ge "$want" ] || die "되살린 회원 ${got}명 < 덤프 전에 가입한 운영 회원 ${want}명 — 덤프가 불완전하다"

mkdir -p "$STATE_DIR"
date +%s > "$STATE_DIR/restore-verified.at"
log "확인됨: V$got_ver, 회원 ${got}명(덤프 전 가입 ${want}명)"
