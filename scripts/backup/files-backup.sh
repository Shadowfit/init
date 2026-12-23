#!/usr/bin/env bash
# DB 밖 파일(피드 사진·기준 영상)을 S3 로 반출한다 — 5분마다 shadowfit-files-backup.timer 가 부른다.
# mysqldump·binlog 에는 파일이 없다. 호스트(데이터 EBS)를 잃으면 DB 의 글만 살고 사진은 깨진다. 복구는 files-restore.sh.
#
# 어디에: <BACKUP_S3_URI>/files/{feed-photos,reference-videos}/ — 호스트 역할은 mysql/* 에 쓰기만 되므로 IAM 을 안 바꾼다.
# 무엇을: 새로 생겼거나 크기·수정 시각이 바뀐 파일. 호스트는 버킷 목록을 못 보므로 «올렸나» 는 STATE_DIR 의 기록으로 안다
#         (ship-binlogs.sh 와 같은 방식 — 기록을 잃으면 전부 다시 올린다).
# 다시 올리기: 버킷이 mysql/ 아래를 30일 뒤 지운다(backup_retention_days). 살아 있는 파일도 한 번만 올리면 30일 뒤 백업에서
#         사라지므로 FILES_REFRESH_DAYS 마다 다시 올린다. 지워진 파일은 다시 올라가지 않아 저절로 만료된다 — 마지막 업로드
#         30일 + 이전 판 7일로, 계정 삭제 안내문의 «백업 사본 최대 37일» 안이다. S3 에서 바로 지우지는 않는다(쓰기 전용 역할).
#
# Claude 선택(사용자 미확정): 주기 5분 — binlog 반출과 같게 해 «글은 있는데 사진이 없는» 창을 줄인다 ·
#   FILES_REFRESH_DAYS 15 — 보관 30일의 절반이라 반출이 2주 멈춰도 살아 있는 파일이 만료되지 않는다.
#   backup_retention_days 를 줄이면 이 값도 그 절반 이하로 줄일 것.
#
# 환경변수: BACKUP_S3_URI(필수, 예 s3://bucket/mysql) · FEED_PHOTO_HOST_DIR · REFERENCE_VIDEO_HOST_DIR
#           STATE_DIR(기본 /var/lib/shadowfit) · FILES_REFRESH_DAYS(기본 15) · NOW(시험용)
# 종료 코드: 0 성공 · 1 실패(성공 지표를 올리지 않는다 → 30분 이어지면 알람)
set -euo pipefail
export MSYS_NO_PATHCONV=1
export LC_ALL=C   # sort·awk 의 순서와 비교를 고정한다

S3_URI="${BACKUP_S3_URI:-}"
STATE_DIR="${STATE_DIR:-/var/lib/shadowfit}"
REFRESH_DAYS="${FILES_REFRESH_DAYS:-15}"
NOW="${NOW:-$(date +%s)}"
SETTLE_SEC=60   # 이보다 최근에 바뀐 파일은 다음 번에 — 백엔드가 아직 쓰는 중인 반쪽 파일을 올리지 않게

log() { echo "[files-backup] $*"; }
die() { log "실패: $*" >&2; exit 1; }

[ -n "$S3_URI" ] || die "BACKUP_S3_URI 가 없다"
case "$REFRESH_DAYS" in ''|*[!0-9]*) die "FILES_REFRESH_DAYS 는 정수여야 한다(=$REFRESH_DAYS)";; esac
mkdir -p "$STATE_DIR"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

ship_dir() { # ship_dir <이름> <호스트 폴더>
  local name="$1" dir="$2"
  local state="$STATE_DIR/files-backup.$name" stage="$WORK/$name"
  # 폴더가 없으면 «올릴 것 0개» 가 아니라 실패다 — 데이터 볼륨이 안 붙은 채 성공 지표를 올리면 안 된다.
  [ -d "$dir" ] || die "$name 폴더가 없다: $dir"
  touch "$state"

  # 줄: 경로<TAB>크기<TAB>수정 시각(초). 앱이 만드는 이름은 UUID 라 이 문자만 나온다 — 그 밖의 것은 세어서 알린다.
  find "$dir" -type f -printf '%P\t%s\t%Ts\n' | sort > "$WORK/all"
  grep -E '^[A-Za-z0-9._/-]+	' "$WORK/all" > "$WORK/now" || true
  local odd=$(( $(wc -l < "$WORK/all") - $(wc -l < "$WORK/now") ))
  [ "$odd" -eq 0 ] || log "⚠️ $name: 이름이 예상 밖인 파일 ${odd}개는 올리지 않았다" >&2

  # 기록 줄: 경로<TAB>크기<TAB>수정 시각<TAB>올린 시각
  awk -F'\t' -v OFS='\t' -v now="$NOW" -v settle="$SETTLE_SEC" -v refresh="$((REFRESH_DAYS * 86400))" -v st="$state" '
    FILENAME == st { sig[$1] = $2 FS $3; at[$1] = $4; next }
    now - $3 < settle { next }
    !($1 in sig) || sig[$1] != $2 FS $3 || now - at[$1] >= refresh' "$state" "$WORK/now" > "$WORK/todo"

  local n bytes
  n="$(wc -l < "$WORK/todo" | tr -d ' ')"
  bytes="$(awk -F'\t' '{ s += $2 } END { printf "%d", s }' "$WORK/todo")"
  if [ "$n" -gt 0 ]; then
    # 올릴 것만 심볼릭 링크로 모아 한 번에 올린다 — 파일마다 aws 를 띄우면 느리다. aws s3 cp 는 링크를 따라간다.
    mkdir -p "$stage"
    local rel
    while IFS=$'\t' read -r rel _; do
      mkdir -p "$stage/$(dirname "$rel")"
      ln -s "$dir/$rel" "$stage/$rel"
    done < "$WORK/todo"
    # 하나라도 실패하면 이번 묶음은 기록하지 않는다 — 다음 실행이 다시 올린다(같은 내용이라 해가 없다).
    aws s3 cp "$stage/" "${S3_URI%/}/files/$name/" --recursive --only-show-errors || die "$name 업로드 실패"
  fi

  # 기록 갱신: 지금 있는 파일만 남긴다(지워진 것은 빠진다).
  awk -F'\t' -v OFS='\t' -v now="$NOW" -v st="$state" -v todo="$WORK/todo" '
    FILENAME == st { old[$1] = $0; next }
    FILENAME == todo { print $1, $2, $3, now; done[$1] = 1; next }
    !($1 in done) && ($1 in old) { print old[$1] }' "$state" "$WORK/todo" "$WORK/now" > "$state.tmp"
  mv -f "$state.tmp" "$state"
  log "$name: 올림 ${n}개 ${bytes}B (지금 $(wc -l < "$WORK/now" | tr -d ' ')개)"
}

ship_dir feed-photos "${FEED_PHOTO_HOST_DIR:-/mnt/shadowfit/feed-photos}"
ship_dir reference-videos "${REFERENCE_VIDEO_HOST_DIR:-/mnt/shadowfit/reference-videos}"
