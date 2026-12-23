#!/usr/bin/env bash
# files-backup.sh 가 S3 에 올린 파일을 호스트 폴더로 되돌린다 — **DB 가 가리키는 파일만**.
#
#   aws s3 sync <BACKUP_S3_URI>/files/ ./files/          (사람의 자격으로 — 호스트 역할은 읽지 못한다)
#   files-restore.sh ./files [DB 이름]                    DB 를 복구한 뒤, 백엔드를 올리기 **전에** (docs/21 «실제 복구»)
#
# 왜 전부 복사하지 않나: S3 사본에는 이미 탈퇴한 회원·지운 글의 사진이 만료 전까지(최대 37일) 남아 있다. 통째로 되돌리면
# 가리키는 글이 없어 아무도 다시 지우지 않는 사진이 된다. 덤프 뒤에 탈퇴한 회원의 사진은 덤프 속 글이 가리키므로 여기서는
# 돌아오지만, 백엔드가 기동하며 회원과 함께 다시 지운다(ErasureReplayService) — 그래서 백엔드보다 먼저 돌린다.
#
# 이미 있는 파일은 덮지 않는다. DB 가 가리키는데 사본에 없는 파일은 이름을 보여 주고 끝낸다(종료 코드는 0 — 글은 살아 있다).
# 환경변수: MYSQL_CONTAINER(기본 shadowfit-mysql) · FEED_PHOTO_HOST_DIR · REFERENCE_VIDEO_HOST_DIR
#           FILES_OWNER(기본 10001:10001 — 백엔드 컨테이너의 UID, backend/Dockerfile)
# 종료 코드: 0 성공 · 1 실패
set -euo pipefail
export MSYS_NO_PATHCONV=1

SRC="${1:-}"
DB="${2:-shadowfit}"
CONTAINER="${MYSQL_CONTAINER:-shadowfit-mysql}"
OWNER="${FILES_OWNER-10001:10001}"
log() { echo "[files-restore] $*"; }
die() { log "실패: $*" >&2; exit 1; }

[ -n "$SRC" ] || { sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }
[ -d "$SRC/feed-photos" ] || [ -d "$SRC/reference-videos" ] || die "$SRC 에 feed-photos·reference-videos 가 없다 — files/ 를 통째로 받았는지 볼 것"
case "$DB" in *[!A-Za-z0-9_]*|'') die "DB 이름에는 영문·숫자·_ 만 쓸 수 있다(=$DB)";; esac

sql() { docker exec -i "$CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B "$@"' sh "$DB" -e "$1"; }

restore_dir() { # restore_dir <이름> <대상 폴더> <DB 가 가리키는 상대 경로를 내는 SQL> <경로 형식>
  local name="$1" dst="$2" query="$3" pattern="$4" refs rel copied=0 kept=0 missing=0
  refs="$(sql "$query")" || die "$name: DB 를 읽지 못했다"
  mkdir -p "$dst"
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    # DB 값으로 경로를 만들므로 앱이 만드는 형식만 받는다(../ 차단).
    [[ "$rel" =~ $pattern ]] || { log "⚠️ $name: 형식이 다른 경로는 건너뛴다" >&2; continue; }
    if [ -e "$dst/$rel" ]; then kept=$((kept + 1))
    elif [ -f "$SRC/$name/$rel" ]; then
      mkdir -p "$dst/$(dirname "$rel")"
      cp "$SRC/$name/$rel" "$dst/$rel"
      copied=$((copied + 1))
    else
      missing=$((missing + 1)); log "⚠️ $name: 사본에 없다 — $rel" >&2
    fi
  done <<< "$refs"
  [ -z "$OWNER" ] || chown -R "$OWNER" "$dst"
  log "$name: 되돌림 ${copied}개 · 이미 있음 ${kept}개 · 사본에 없음 ${missing}개"
}

UUID='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
# photoUrl 은 "/feed-photos/<이름>" (GroupShareService). 사진이 없으면 JSON null 이라 'null' 이 나온다 — LIKE 가 거른다.
restore_dir feed-photos "${FEED_PHOTO_HOST_DIR:-/mnt/shadowfit/feed-photos}" \
  "SELECT DISTINCT SUBSTRING(u, 14) FROM (SELECT IF(JSON_VALID(payload), JSON_UNQUOTE(JSON_EXTRACT(payload, '\$.photoUrl')), NULL) AS u FROM group_events) p WHERE u LIKE '/feed-photos/%'" \
  "^$UUID\.(jpg|png|webp)$"
restore_dir reference-videos "${REFERENCE_VIDEO_HOST_DIR:-/mnt/shadowfit/reference-videos}" \
  "SELECT DISTINCT reference_video_path FROM exercises WHERE reference_video_path IS NOT NULL" \
  "^[0-9]+/$UUID\.mp4$"
