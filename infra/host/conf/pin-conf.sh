#!/usr/bin/env bash
# 설정 파일·폴더를 «내용으로 이름 붙인» 고정 경로에 두고 그 경로를 찍는다. deploy.sh 가 바인드 마운트 원본으로 쓴다.
#
#   pin-conf.sh <원본 파일|폴더> <보관 루트> <이름>      →  <보관 루트>/<이름>/<내용 해시 16자>[/<파일명>]
#   pin-conf.sh --prune <보관 루트> <남길 개수> <참조 파일>
#
# 왜(docs/decisions/slow-query-log.md §4): deploy.sh 는 compose 프로젝트 디렉터리를 릴리스마다 새 폴더로 잡는다.
# 바인드 마운트 원본이 `$REL/mysql/my.cnf` 처럼 릴리스 폴더 안이면 **내용이 같아도 경로가 바뀌어** compose 가 컨테이너를
# 다시 만든다 — MySQL 이 배포마다 내려가고 버퍼풀·상태 카운터가 비워졌다(2026-12-17 운영 확인).
#
# 경로에 내용 해시를 넣으면 두 가지가 한 번에 된다:
#   - 내용이 같으면 경로가 같다 → compose 가 «바뀐 것 없음» 으로 본다 → 컨테이너를 그대로 둔다
#   - 내용이 바뀌면 경로가 바뀐다 → compose 가 다시 만든다 → 새 설정이 반영된다
# 고정 경로 하나에 덮어쓰는 방식은 뒤쪽이 깨진다: 경로가 같아 compose 가 재생성하지 않고, 파일 하나 바인드는 inode 에
# 묶이므로 새 파일로 바꿔치기한 내용도 컨테이너에 안 보인다. 그래서 강제 재생성을 따로 챙겨야 한다.
#
# 이미 있는 해시 폴더는 다시 쓰지 않는다(떠 있는 컨테이너가 보고 있다). 새로 만들 때는 임시 이름에 다 쓴 뒤 mv 로 바꾼다.
set -euo pipefail

prune() {
  # 이름별로 최근에 쓴 것 <남길 개수> 개와 참조 파일(override.yml)에 적힌 것은 남기고 나머지를 지운다.
  local store="$1" keep="$2" ref="$3" name_dir
  [ -d "$store" ] || return 0
  for name_dir in "$store"/*/; do
    [ -d "$name_dir" ] || continue
    ls -1dt "$name_dir"*/ 2>/dev/null | tail -n +"$((keep + 1))" | while read -r d; do
      d="${d%/}"
      if [ -f "$ref" ] && grep -qF "$d" "$ref"; then continue; fi
      rm -rf "$d"
    done
  done
}

if [ "${1:-}" = "--prune" ]; then
  prune "${2:?보관 루트}" "${3:?남길 개수}" "${4:?참조 파일}"
  exit 0
fi

SRC="${1:?원본 파일 또는 폴더}"
STORE="${2:?보관 루트}"
NAME="${3:?이름}"
[[ "$NAME" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "이름에 쓸 수 없는 문자: $NAME" >&2; exit 1; }

# 폴더는 «상대 경로 + 내용» 을 정렬해 해시한다 — 파일 이름이 바뀌거나 하나가 늘어도 해시가 바뀐다. 정렬은 C 로케일로 고정.
if [ -f "$SRC" ]; then
  hash="$(sha256sum < "$SRC" | cut -c1-16)"
elif [ -d "$SRC" ]; then
  hash="$( (cd "$SRC" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum) | sha256sum | cut -c1-16)"
else
  echo "원본이 없다: $SRC" >&2
  exit 1
fi

DEST="$STORE/$NAME/$hash"
if [ ! -d "$DEST" ]; then
  mkdir -p "$STORE/$NAME"
  tmp="$(mktemp -d "$STORE/$NAME/.tmp.XXXXXX")"
  if [ -f "$SRC" ]; then
    cp "$SRC" "$tmp/$(basename "$SRC")"
  else
    cp -R "$SRC/." "$tmp/"
  fi
  # 권한을 못박는다. deploy.sh 는 .env 를 쓰기 전에 umask 077 을 걸어서, 그대로 두면 0600(root) 이 된다 —
  # 컨테이너 안의 mysql(999)·nginx 작업자가 못 읽는다. 반대로 MySQL 은 누구나 쓸 수 있는 .cnf 를 무시한다.
  chmod -R u=rwX,go=rX "$tmp"
  chmod 0755 "$tmp"
  mv "$tmp" "$DEST"
fi
# 최근에 쓴 것을 prune 이 남기도록 시각을 갱신한다.
touch "$DEST"

if [ -f "$SRC" ]; then
  echo "$DEST/$(basename "$SRC")"
else
  echo "$DEST"
fi
