#!/usr/bin/env bash
# MySQL binlog 를 5분마다 S3 로 반출한다 — 호스트를 통째로 잃어도 «마지막 덤프 + binlog» 로 몇 분 전까지 되살린다.
# docs/decisions/binlog-shipping.md · 복구는 scripts/backup/mysql-restore.sh --binlogs.
#
# 한 번 돌 때:
#   1. 지금 쓰고 있는 binlog 가 지난번 닫은 뒤로 자랐으면 FLUSH BINARY LOGS 로 닫는다(쓰기가 없으면 빈 파일을 만들지 않는다).
#   2. binlog.index 에 있는 닫힌 파일 중 아직 안 올린 것을 S3 <BACKUP_S3_URI>/binlog/<server_uuid>/ 로 올린다.
#      서버 uuid 로 폴더를 나눈다 — 새 서버(덤프로 되살린 서버)는 번호가 000001 부터 다시 시작해 옛 파일과 이름이 겹친다.
#   3. 올린 것은 STATE_DIR 의 기록에 남긴다. 호스트는 S3 에 쓰기만 되고 목록·읽기 권한이 없다(침해돼도 못 지운다) —
#      그래서 S3 가 아니라 이 기록으로 «올렸나» 를 판단한다. 기록을 잃으면(새 루트 볼륨) 전부 다시 올린다: 같은 내용이고
#      버킷 버전 관리가 있어 해가 없다.
# 서버에서 binlog 를 지우지는 않는다 — MySQL 의 binlog_expire_logs_seconds(30일)에 맡긴다. 반출이 멈추면 알람이 운다
# (BinlogShipped, infra/terraform/alarm_host.tf).
#
# 환경변수: BACKUP_S3_URI(필수, 예 s3://bucket/mysql) · MYSQL_DATA_DIR(기본 /mnt/shadowfit/mysql)
#           MYSQL_CONTAINER(기본 shadowfit-mysql) · STATE_DIR(기본 /var/lib/shadowfit)
# 종료 코드: 0 성공 · 1 실패(성공 지표를 올리지 않는다 → 30분 이어지면 알람)
set -euo pipefail
export MSYS_NO_PATHCONV=1
S3_URI="${BACKUP_S3_URI:-}"
DIR="${MYSQL_DATA_DIR:-/mnt/shadowfit/mysql}"
CONTAINER="${MYSQL_CONTAINER:-shadowfit-mysql}"
STATE_DIR="${STATE_DIR:-/var/lib/shadowfit}"
log() { echo "[binlog-ship] $*"; }
die() { log "실패: $*" >&2; exit 1; }

[ -n "$S3_URI" ] || die "BACKUP_S3_URI 가 없다"
[ -f "$DIR/binlog.index" ] || die "$DIR/binlog.index 가 없다 — binlog 가 꺼져 있거나 데이터 디렉터리가 다르다"
uuid="$(sed -n 's/^server-uuid=//p' "$DIR/auto.cnf" 2>/dev/null | tr -d '[:space:]')"
[[ "$uuid" =~ ^[0-9a-f-]{36}$ ]] || die "$DIR/auto.cnf 에서 server-uuid 를 읽지 못했다"
# 스냅숏에서 만든 디스크는 옛 서버와 uuid 가 같아, 그대로 올리면 S3 의 더 최신 binlog 를 덮어쓴다. 번호는 fresh-server-id.sh 가 적는다.
disk="${DISK_ID-$(lsblk -ndo SERIAL "$(findmnt -no SOURCE --target "$DIR" 2>/dev/null)" 2>/dev/null | tr -d '[:space:]' || true)}"
known="$(cat "$STATE_DIR/data-disk.id" 2>/dev/null || true)"
[ -z "$disk" ] || [ -z "$known" ] || [ "$disk" = "$known" ] \
  || die "디스크가 바뀌었다($known → $disk) — 옛 binlog 를 덮어쓰지 않게 멈춘다. docker stop $CONTAINER 뒤 다시 배포한다(docs/21 «디스크 스냅숏으로 복구»)"
dest="${S3_URI%/}/binlog/$uuid"
mkdir -p "$STATE_DIR"
uploaded="$STATE_DIR/binlog-ship.uploaded"   # 줄마다 «파일이름 크기»
flushed="$STATE_DIR/binlog-ship.flushed"     # 마지막으로 닫은 직후의 «파일이름 위치»
touch "$uploaded"

q() { docker exec "$CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B -e "$1"' sh "$1"; }
# MySQL 8.4 에서 SHOW MASTER STATUS 가 없어졌다. 8.0 도 받는 이유: deploy.sh 는 컨테이너를 바꾸기 전에 이 스크립트를 먼저 깔아서,
# 8.0 → 8.4 로 올리는 배포 동안에는 8.0 서버에서도 돈다.
status() { { q "SHOW BINARY LOG STATUS" 2>/dev/null || q "SHOW MASTER STATUS"; } | awk 'NR == 1 { print $1, $2 }'; }

# 1. 자랐으면 닫는다
now="$(status)" || die "binlog 상태(SHOW BINARY LOG STATUS)를 읽지 못했다"
[ -n "$now" ] || die "binlog 상태가 비었다 — log_bin 이 꺼져 있다"
if [ "$now" != "$(cat "$flushed" 2>/dev/null || true)" ]; then
  q "FLUSH BINARY LOGS" >/dev/null || die "FLUSH BINARY LOGS 실패"
  now="$(status)" || die "FLUSH 뒤 binlog 상태를 읽지 못했다"
  echo "$now" > "$flushed"
fi
active="${now%% *}"

# 2. 닫힌 것 중 안 올린 것을 올린다(index 순서 = 번호 순서)
n=0; bytes=0
while IFS= read -r line; do
  name="$(basename "$line")"
  [ "$name" = "$active" ] && break
  f="$DIR/$name"
  if [ ! -f "$f" ]; then
    # MySQL 이 30일 지나 지운 뒤에도 index 에 남는 일은 없다 — 없으면 누가 손댄 것
    grep -q "^$name " "$uploaded" && continue
    die "$name 이 index 에는 있는데 파일이 없다 — 올리지 못한 채 사라졌다(복구 체인이 끊긴다)"
  fi
  size="$(wc -c < "$f" | tr -d ' ')"
  grep -qx "$name $size" "$uploaded" && continue
  aws s3 cp "$f" "$dest/$name" --only-show-errors || die "$name 업로드 실패"
  echo "$name $size" >> "$uploaded"
  n=$((n + 1)); bytes=$((bytes + size))
done < "$DIR/binlog.index"

# 기록은 index 에 남은 파일만 둔다(30일 지나 MySQL 이 지운 것은 뺀다) — 끝없이 자라지 않게.
awk 'NR == FNR { sub(/.*\//, ""); keep[$0] = 1; next } ($1 in keep)' "$DIR/binlog.index" "$uploaded" > "$uploaded.tmp"
mv -f "$uploaded.tmp" "$uploaded"

log "올림 ${n}개 ${bytes}B → $dest (지금 쓰는 파일 $active)"
