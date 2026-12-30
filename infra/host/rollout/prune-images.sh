#!/usr/bin/env bash
# 우리 이미지(backend·ai-server·admin-web)의 옛 태그를 이미지마다 최근 N개만 남기고 지운다. deploy.sh 가 배포 성공 뒤에 부른다.
#
#   prune-images.sh <이미지 저장소> <남길 개수> [지키는 <이름:태그>...]
#   예) prune-images.sh ghcr.io/shadowfit/init 5 backend:sha-aaa backend:sha-bbb ai-server:sha-ccc
#
# 왜: 배포 이미지는 커밋마다 sha 태그가 붙는다. `docker image prune -f` 는 태그 없는(dangling) 이미지만 지우므로
# 배포할 때마다 이미지가 하나씩 쌓여 루트 디스크(30GB)를 채운다.
#
# 지우지 않는 것: 최근 N개, 인자로 받은 태그(지금 버전과 직전 버전 — 롤백할 때 다시 내려받지 않게), 컨테이너가 쓰는 이미지
# (`docker rmi` 를 -f 없이 부르므로 docker 가 거절한다). mysql·nginx·caddy 처럼 다른 저장소의 이미지는 보지 않는다.
set -euo pipefail

REPO="${1:?이미지 저장소}"
KEEP="${2:?남길 개수}"
shift 2
[[ "$KEEP" =~ ^[1-9][0-9]*$ ]] || { echo "남길 개수는 1 이상의 정수여야 한다: $KEEP" >&2; exit 1; }

removed=0; failed=0
for name in backend ai-server admin-web; do
  # docker images 는 만든 시각이 새것부터 나온다. 태그 없는 줄(<none>)은 `docker image prune` 몫이다.
  refs="$(docker images --format '{{.Repository}}:{{.Tag}}' "$REPO/$name")"
  n=0
  while IFS= read -r ref; do
    case "$ref" in ''|*:'<none>') continue ;; esac
    n=$((n + 1))
    [ "$n" -le "$KEEP" ] && continue
    for p in "$@"; do
      if [ "$ref" = "$REPO/${p%@*}" ]; then continue 2; fi   # 지키는 태그에는 @sha256:… 가 붙어 올 수 있다(#1390)
    done
    if docker rmi "$ref" >/dev/null 2>&1; then removed=$((removed + 1)); else failed=$((failed + 1)); fi
  done <<< "$refs"
done
echo "옛 이미지 ${removed}개를 지웠다 (이미지마다 최근 ${KEEP}개 유지, 쓰는 중이라 남긴 것 ${failed}개)"
