#!/bin/bash
# user_data.sh.tftpl 의 «compose 받기» 부분만 꺼내 가짜 aws·curl 로 돌린다 (#1488).
#   bash infra/terraform/tests/test-compose-install.sh
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
mkdir -p "$W/bin"
printf 'good' > "$W/good"; printf 'bad' > "$W/bad"
SHA="$(sha256sum "$W/good" | cut -d' ' -f1)"

tr -d '\r' < "$HERE/../user_data.sh.tftpl" | sed -n '/^COMPOSE_VERSION=/,/^chmod +x/p' \
  | sed -e "s|^COMPOSE_SHA256=.*|COMPOSE_SHA256=$SHA|" -e "s|/usr/local/lib/docker|$W/docker|g" \
        -e 's|${deploy_bucket}|bk|' -e 's|${region}|r1|' > "$W/part.sh"
grep -q 'aws s3 cp' "$W/part.sh" && grep -q '^chmod' "$W/part.sh" || { echo "✗ 꺼낼 부분을 못 찾았다"; exit 1; }
grep -q '\${' "$W/part.sh" && { echo "✗ 채우지 않은 terraform 값이 있다"; exit 1; }

# 가짜: S3·GITHUB 가 good|bad 면 그 파일을 주고, 비면 실패한다.
cat > "$W/bin/aws" <<'S'
#!/bin/bash
echo "aws $*" >> "$W/calls"; [ -n "$S3" ] && cp "$W/$S3" "$4"
S
cat > "$W/bin/curl" <<'S'
#!/bin/bash
echo "curl $*" >> "$W/calls"; [ -n "$GITHUB" ] && cp "$W/$GITHUB" "${@: -1}"
S
chmod +x "$W/bin/"*

fails=0
check() { # 이름, S3, GITHUB, 성공해야 하나(0/1), GitHub 를 불러야 하나(0/1)
  rm -rf "$W/docker" "$W/calls"
  W="$W" S3="$2" GITHUB="$3" PATH="$W/bin:$PATH" bash -euxo pipefail "$W/part.sh" > "$W/out" 2>&1
  local rc=$? called=0 bad=""
  grep -q '^curl' "$W/calls" && called=1
  [ $((rc != 0)) = "$4" ] || bad="종료 코드 $rc"
  [ "$called" = "$5" ] || bad="$bad GitHub 호출 $called"
  if [ "$4" = 0 ]; then cmp -s "$W/good" "$W/docker/cli-plugins/docker-compose" || bad="$bad 파일이 다르다"; fi
  if [ -z "$bad" ]; then echo "✓ $1"; else echo "✗ $1 —$bad"; cat "$W/out"; fails=$((fails + 1)); fi
}
check "S3 사본이 맞으면 GitHub 를 부르지 않는다" good "" 0 0
check "S3 에 없으면 GitHub 에서 받는다" "" good 0 1
check "S3 사본이 깨졌으면 GitHub 에서 받는다" bad good 0 1
check "둘 다 안 되면 멈춘다" "" "" 1 1
check "GitHub 것이 체크섬과 다르면 멈춘다" "" bad 1 1
grep -q 's3://bk/tools/docker-compose-v[0-9.]*-linux-x86_64 .*--region r1' "$W/calls" || { echo "✗ S3 경로가 다르다"; cat "$W/calls"; fails=$((fails + 1)); }
exit $((fails > 0))
