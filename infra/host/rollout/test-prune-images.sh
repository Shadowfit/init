#!/usr/bin/env bash
# prune-images.sh 시험 — 가짜 docker 로(도커 없이).   bash infra/host/rollout/test-prune-images.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
pass=0; fail=0
ok()  { echo "  ✓ $*"; pass=$((pass + 1)); }
bad() { echo "  ✗ $*"; fail=$((fail + 1)); }
REPO=ghcr.io/shadowfit/init

mkdir "$WORK/bin"
cat > "$WORK/bin/docker" <<'D'
#!/usr/bin/env bash
case "$1" in
  images) [ ! -e "$WORK/down" ] || exit 1; cat "$WORK/images/$(basename "${@: -1}")" 2>/dev/null || true ;;
  rmi) [ "$#" = 2 ] || { echo "rmi 인자가 이상하다: $*" >&2; exit 9; }
       if grep -qxF "$2" "$WORK/in-use" 2>/dev/null; then exit 1; fi
       echo "$2" >> "$WORK/removed" ;;
  *) exit 9 ;;
esac
D
chmod +x "$WORK/bin/docker"; export WORK PATH="$WORK/bin:$PATH"
setup() { rm -rf "$WORK/images" "$WORK/removed" "$WORK/in-use" "$WORK/down"; mkdir "$WORK/images"; : > "$WORK/removed"; }
fill() { local name="$1" i; shift; for i in "$@"; do echo "$REPO/$name:$i"; done > "$WORK/images/$name"; }
gone() { sed "s#^$REPO/##" "$WORK/removed" | tr '\n' ' '; }

setup; fill backend s7 s6 s5 s4 s3 s2 s1; fill ai-server a2 a1
bash "$HERE/prune-images.sh" "$REPO" 5 backend:s7 backend:s6 > /dev/null
[ "$(gone)" = "backend:s2 backend:s1 " ] && ok "이미지마다 최근 5개만 남기고, 5개 이하인 이미지는 그대로" || bad "지운 것: $(gone)"

setup; fill backend s7 s6 s5 s4 s3 s2 s1
bash "$HERE/prune-images.sh" "$REPO" 2 backend:s1 backend:s3 > /dev/null
[ "$(gone)" = "backend:s5 backend:s4 backend:s2 " ] && ok "옛 버전으로 되돌려 배포했어도 지금·직전 태그는 남긴다" || bad "지운 것: $(gone)"

setup; fill backend s3 s2 s1
bash "$HERE/prune-images.sh" "$REPO" 1 "backend:s1@sha256:$(printf 'a%.0s' {1..64})" > /dev/null
[ "$(gone)" = "backend:s2 " ] && ok "다이제스트가 붙은 지키는 태그도 남긴다" || bad "지운 것: $(gone)"

setup; fill backend s3 s2 s1; fill ai-server s3 s2 s1
bash "$HERE/prune-images.sh" "$REPO" 1 backend:s1 > /dev/null
[ "$(gone)" = "backend:s2 ai-server:s2 ai-server:s1 " ] && ok "지키는 태그는 그 이미지에만 적용된다" || bad "지운 것: $(gone)"

setup; fill backend s3 s2 s1; echo "$REPO/backend:s2" > "$WORK/in-use"
out="$(bash "$HERE/prune-images.sh" "$REPO" 1)" && [ "$(gone)" = "backend:s1 " ] && [[ "$out" == *"남긴 것 1개"* ]] \
  && ok "컨테이너가 쓰는 이미지는 건너뛰고 계속한다" || bad "out=$out 지운 것: $(gone)"

setup; fill backend s2 '<none>' '<none>' s1
bash "$HERE/prune-images.sh" "$REPO" 2 > /dev/null
[ -z "$(gone)" ] && ok "태그 없는 줄은 세지도 지우지도 않는다" || bad "지운 것: $(gone)"

setup
bash "$HERE/prune-images.sh" "$REPO" 5 backend: > /dev/null && [ -z "$(gone)" ] && ok "이미지가 없거나 태그가 비어도 실패하지 않는다" || bad "빈 목록에서 실패"

setup; fill backend s2 s1
for k in 0 -1 abc; do bash "$HERE/prune-images.sh" "$REPO" "$k" >/dev/null 2>&1 && bad "개수 $k 를 받았다"; done
[ -z "$(gone)" ] && ok "개수가 1 이상의 정수가 아니면 아무것도 안 지운다" || bad "지운 것: $(gone)"

setup; touch "$WORK/down"
if bash "$HERE/prune-images.sh" "$REPO" 5 >/dev/null 2>&1; then bad "docker 가 안 되는데 성공으로 끝났다"; else ok "docker 가 안 되면 실패로 알린다"; fi

echo; echo "통과 $pass, 실패 $fail"; [ "$fail" -eq 0 ]
