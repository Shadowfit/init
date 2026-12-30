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
# 건강정보 동의를 거둔 회원(health_consent_withdrawals, V59)도 같은 폴더의 health_withdrawals.tsv 로 함께 올린다.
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
mkdir -p "$STATE_DIR"
# 컨테이너 안에서만 비밀번호를 쓴다. DB 이름은 컨테이너의 MYSQL_DATABASE.
# 시각은 UTC 로 쓴다(TIMESTAMP 는 세션 시간대로 보인다) — 복원 쪽(mysql-restore.sh)도 UTC 로 읽는다. NULL 은 «NULL».
query() { docker exec -e Q="SET time_zone = '+00:00'; $1" "$CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B "${MYSQL_DATABASE:-shadowfit}" -e "$Q"'; }

export_table() { # 표 이름, 조회문, 올릴 곳, 상태 파일
  local table="$1" uri="$3" state="$STATE_DIR/$4" hash now last_hash last_at
  if ! query "$2" > "$tmp"; then
    log "$table 를 읽지 못했다" >&2
    exit 1
  fi
  hash="$(sha256sum "$tmp" | cut -d' ' -f1)"   # 상태 파일은 "<해시> <올린 시각(epoch)>"
  now="$(date +%s)"
  if [ -r "$state" ]; then
    read -r last_hash last_at < "$state" || true
    if [ "${last_hash:-}" = "$hash" ] && [ $(( now - ${last_at:-0} )) -lt 86400 ]; then
      log "$table 바뀐 것 없음($(wc -l < "$tmp")건) — 올리지 않는다"
      return 0
    fi
  fi
  local region_args=()
  [ -n "${AWS_REGION:-}" ] && region_args=(--region "$AWS_REGION")
  aws s3 cp "${region_args[@]}" "$tmp" "$uri" --only-show-errors
  printf '%s %s\n' "$hash" "$now" > "$state"
  log "올림: $uri ($(wc -l < "$tmp")건)"
}

export_table member_erasures "SELECT member_id, member_created_at, erased_at FROM member_erasures ORDER BY member_id" \
  "$URI" erasure-export.state

# 건강정보 동의 철회(#1512, V59) — 백업을 되돌리면 지운 키·몸무게가 돌아온다. 같은 방법으로 다시 지운다.
has="$(query "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'health_consent_withdrawals'")"
if [ "$has" = 1 ]; then
  export_table health_consent_withdrawals "SELECT w.member_id, u.created_at, w.withdrawn_at FROM health_consent_withdrawals w JOIN users u ON u.id = w.member_id ORDER BY w.member_id" \
    "${URI%/*}/health_withdrawals.tsv" health-withdrawal-export.state
else
  log "health_consent_withdrawals 가 없다(V59 전의 백엔드) — 건너뛴다"
fi
