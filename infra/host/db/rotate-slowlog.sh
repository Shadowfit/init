#!/usr/bin/env bash
# MySQL 느린 쿼리 기록(slow.log)을 하루에 한 번 돌린다 — docs/decisions/slow-query-log.md.
#
# slow.log → slow.log.1 → .2 → .3 → 삭제. 3일만 둔다: 쿼리 문장에 이메일 같은 값이 그대로 찍힐 수 있어 오래 두지 않는다
# (탈퇴 회원의 파기 — erasure-survives-restore.md). 파일을 옮긴 뒤 FLUSH SLOW LOGS 로 MySQL 이 새 파일을 열게 한다
# (옮기기만 하면 MySQL 은 옮겨진 파일에 계속 쓴다).
#
# 파일은 호스트에서 직접 옮긴다 — 데이터 디렉터리가 호스트 경로(MYSQL_DATA_DIR)에 마운트돼 있다.
# 환경변수: MYSQL_DATA_DIR(기본 /mnt/shadowfit/mysql) · MYSQL_CONTAINER(기본 shadowfit-mysql) · SLOWLOG_KEEP(기본 3)
# 종료 코드: 0 성공(파일이 없어도) · 1 실패
set -euo pipefail
DIR="${MYSQL_DATA_DIR:-/mnt/shadowfit/mysql}"
CONTAINER="${MYSQL_CONTAINER:-shadowfit-mysql}"
KEEP="${SLOWLOG_KEEP:-3}"   # 3일(2026-12-17 사용자 확정) — 문서 §5
log() { echo "[slowlog] $*"; }

[ -d "$DIR" ] || { log "데이터 디렉터리가 없다: $DIR" >&2; exit 1; }
case "$KEEP" in ''|*[!0-9]*) log "SLOWLOG_KEEP 는 양의 정수(=$KEEP)" >&2; exit 1;; esac
[ "$KEEP" -ge 1 ] || { log "SLOWLOG_KEEP 는 1 이상(=$KEEP)" >&2; exit 1; }

# 실패하면 MySQL 은 옮겨진 slow.log.1 에 계속 쓴다. 다음 실행이 (slow.log 없음 + slow.log.1 있음)을 보고 다시 부른다.
flush() {
  docker exec "$CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -e "FLUSH SLOW LOGS"' && return 0
  log "FLUSH SLOW LOGS 실패 — MySQL 이 slow.log.1 에 계속 쓴다. 다음 회전 때 다시 한다" >&2
  return 1
}

cur="$DIR/slow.log"
if [ ! -f "$cur" ] && [ -f "$DIR/slow.log.1" ]; then
  # 지난 회전에서 FLUSH 가 실패한 상태다. 예전에는 «돌릴 것이 없다» 로 끝나, MySQL 이 재시작할 때까지 한 파일이 계속 자랐다(2026-12-25).
  flush || exit 1
  log "지난번에 못 한 FLUSH 를 다시 했다 — 다음 회전부터 정상으로 돈다"
  exit 0
fi
if [ ! -f "$cur" ]; then
  log "slow.log 가 없다 — 돌릴 것이 없다"
  exit 0
fi
lines="$(grep -c '^# Query_time' "$cur" || true)"

rm -f "$DIR/slow.log.$KEEP"
i=$((KEEP - 1))
while [ "$i" -ge 1 ]; do
  [ -f "$DIR/slow.log.$i" ] && mv -f "$DIR/slow.log.$i" "$DIR/slow.log.$((i + 1))"
  i=$((i - 1))
done
mv -f "$cur" "$DIR/slow.log.1"

flush || exit 1
log "돌림: 어제 느린 쿼리 ${lines}건 → slow.log.1 (최근 ${KEEP}개 보관)"
