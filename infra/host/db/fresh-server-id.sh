#!/usr/bin/env bash
# 스냅숏에서 만든 디스크면 MySQL 을 켜기 전에 옛 서버 번호(auto.cnf)를 치운다 — MySQL 이 새 번호를 만든다.
#
# 번호가 같으면 ship-binlogs.sh 가 S3 의 같은 폴더에 올려, 옛 서버가 올려 둔 더 최신 binlog 를 덮어쓴다
# (2026-12-25 실험 3판 모두 — loadtest/results/ops-lab-b2-snapshot-restore-2026-12-25). 문서에만 적혀 있던 단계를 deploy.sh 가 대신한다.
#
# 옛 디스크인지 새 디스크인지는 EBS 볼륨 번호(NVMe 일련번호)로 가른다. 루트 디스크에 적어 둔 번호와 다르면 바뀐 것이다.
# 적어 둔 것이 없으면: MySQL 컨테이너도 반출 기록도 없는데 데이터가 있으면 새 호스트다. 옛 디스크를 그대로 새 호스트에 붙인
# 경우도 여기 걸리지만 해는 없다 — 반출 기록이 없어 남은 binlog 를 새 번호 폴더에 모두 올린다.
#
# 환경변수: MYSQL_DATA_DIR(기본 /mnt/shadowfit/mysql) · MYSQL_CONTAINER(기본 shadowfit-mysql) · STATE_DIR(기본 /var/lib/shadowfit)
#           DISK_ID(시험용 — 볼륨 번호를 직접 준다)
# 종료 코드: 0 할 일을 마쳤거나 없다 · 1 디스크가 바뀌었는데 MySQL 이 이미 떠 있다(사람이 멈춰야 한다)
set -euo pipefail
DIR="${MYSQL_DATA_DIR:-/mnt/shadowfit/mysql}"
CONTAINER="${MYSQL_CONTAINER:-shadowfit-mysql}"
STATE_DIR="${STATE_DIR:-/var/lib/shadowfit}"
MARK="$STATE_DIR/data-disk.id"   # ship-binlogs.sh 도 읽는다
log() { echo "[server-id] $*"; }

mkdir -p "$STATE_DIR"
id="${DISK_ID-$(lsblk -ndo SERIAL "$(findmnt -no SOURCE --target "$DIR" 2>/dev/null)" 2>/dev/null | tr -d '[:space:]' || true)}"
saved="$(cat "$MARK" 2>/dev/null || true)"
running="$(docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null || true)"   # 컨테이너가 없으면 빈 값

changed=""
if [ -f "$DIR/auto.cnf" ]; then
  if [ -n "$saved" ] && [ -n "$id" ]; then
    [ "$saved" = "$id" ] || changed="디스크가 바뀌었다($saved → $id)"
  elif [ -z "$saved" ] && [ -z "$running" ] && [ ! -e "$STATE_DIR/binlog-ship.uploaded" ]; then
    changed="새 호스트에 데이터가 든 디스크가 붙었다"
  fi
fi

if [ -n "$changed" ]; then
  if [ "$running" = "true" ]; then
    log "⚠️ $changed. 그런데 MySQL 이 이미 떠 있어 서버 번호를 바꿀 수 없다 — docker stop $CONTAINER 뒤 다시 배포한다" >&2
    exit 1
  fi
  old="$(sed -n 's/^server-uuid=//p' "$DIR/auto.cnf" | tr -d '[:space:]')"
  mv "$DIR/auto.cnf" "$DIR/auto.cnf.old-$(date +%Y%m%d%H%M%S)"
  # 반출 기록은 옛 번호 폴더 기준이다. 남기면 새 폴더에 앞쪽 파일이 빠져 복구가 끊긴다.
  rm -f "$STATE_DIR/binlog-ship.uploaded" "$STATE_DIR/binlog-ship.flushed"
  log "$changed. 옛 서버 번호를 치웠다(${old:-읽지 못함}) — MySQL 이 새 번호로 뜨고 binlog 도 새 폴더에 올라간다"
fi
[ -z "$id" ] || printf '%s\n' "$id" > "$MARK"
