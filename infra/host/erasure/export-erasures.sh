#!/usr/bin/env bash
# 파기 기록(member_erasures, V44)을 DB 밖(S3)으로 내보낸다 — docs/decisions/erasure-survives-restore.md.
#
# 왜: 덤프에서 복원하면 덤프 뒤에 탈퇴한 회원이 되살아난다. 그 회원을 다시 지우려면 «누구를 지웠나» 가 복원되는 DB 밖에
#     있어야 한다. 5분마다 표 전체(id·가입 시각·파기 시각 — 개인정보 없음)를 TSV 한 파일로 올린다. 잃을 수 있는 것은 마지막
#     내보내기 뒤 5분 안의 탈퇴뿐이다.
#
# 내용이 바뀌었거나 마지막 업로드가 하루를 넘겼을 때만 올린다 — 버킷 수명 주기(mysql/ 접두사, 30일)가 오래 안 바뀐 파일을
# 지우지 않게, 그리고 버전이 5분마다 쌓이지 않게.
#
# 환경변수(host.env): BACKUP_S3_URI(예: s3://bucket/mysql) — 그 아래 erasures/member_erasures.tsv 에 올린다(인스턴스 역할이
#   mysql/* 에만 쓸 수 있다). ERASURE_S3_URI 로 바꿀 수 있다. MYSQL_CONTAINER(기본 shadowfit-mysql), STATE_DIR(기본 /var/lib/shadowfit)
# 종료 코드: 0 성공(올렸거나 바뀐 게 없다) · 1 실패
set -euo pipefail
CONTAINER="${MYSQL_CONTAINER:-shadowfit-mysql}"
STATE_DIR="${STATE_DIR:-/var/lib/shadowfit}"
URI="${ERASURE_S3_URI:-${BACKUP_S3_URI:+${BACKUP_S3_URI%/}/erasures/member_erasures.tsv}}"
log() { echo "[erasure-export] $*"; }

[ -n "$URI" ] || { log "BACKUP_S3_URI·ERASURE_S3_URI 가 없다 — 내보낼 곳이 없다" >&2; exit 1; }

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
# 컨테이너 안에서만 비밀번호를 쓴다. DB 이름은 컨테이너의 MYSQL_DATABASE.
# 시각은 UTC 로 쓴다(TIMESTAMP 는 세션 시간대로 보인다) — 복원 쪽(mysql-restore.sh --erasures)도 UTC 로 읽는다. NULL 은 «NULL».
QUERY="SET time_zone = '+00:00'; SELECT member_id, member_created_at, erased_at FROM member_erasures ORDER BY member_id"
if ! docker exec -e Q="$QUERY" "$CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B "${MYSQL_DATABASE:-shadowfit}" -e "$Q"' > "$tmp"; then
  log "member_erasures 를 읽지 못했다(표가 없으면 V44 전의 백엔드다)" >&2
  exit 1
fi

mkdir -p "$STATE_DIR"
hash="$(sha256sum "$tmp" | cut -d' ' -f1)"
state="$STATE_DIR/erasure-export.state"   # "<해시> <올린 시각(epoch)>"
now="$(date +%s)"
if [ -r "$state" ]; then
  read -r last_hash last_at < "$state" || true
  if [ "${last_hash:-}" = "$hash" ] && [ $(( now - ${last_at:-0} )) -lt 86400 ]; then
    log "바뀐 것 없음($(wc -l < "$tmp")건) — 올리지 않는다"
    exit 0
  fi
fi

region_args=()
[ -n "${AWS_REGION:-}" ] && region_args=(--region "$AWS_REGION")
aws s3 cp "${region_args[@]}" "$tmp" "$URI" --only-show-errors
printf '%s %s\n' "$hash" "$now" > "$state"
log "올림: $URI ($(wc -l < "$tmp")건)"
