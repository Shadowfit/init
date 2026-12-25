#!/usr/bin/env bash
# rotate-slowlog.sh 시험 — 임시 폴더와 가짜 docker 로(MySQL 없이).   bash infra/host/db/test-rotate-slowlog.sh
# 1. 없으면 아무것도 안 하고 성공. 2. 돌리면 .1 이 되고 FLUSH 를 부른다. 3. 4번 돌리면 3개만 남고 가장 오래된 것이 지워진다.
# 4. FLUSH 가 실패하면 종료 코드 1, 다음 회전에서 FLUSH 만 다시 한다.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/bin" "$WORK/data"
cat > "$WORK/bin/docker" <<'EOT'
#!/usr/bin/env bash
echo "$*" >> "$FAKE_DIR/docker.log"
[ -f "$FAKE_DIR/flush_fail" ] && exit 1
exit 0
EOT
chmod +x "$WORK/bin/docker"
run() { FAKE_DIR="$WORK" PATH="$WORK/bin:$PATH" MYSQL_DATA_DIR="$WORK/data" bash "$HERE/rotate-slowlog.sh" >"$WORK/out" 2>&1; }
pass=0; fail=0
ok()  { echo "  ✓ $*"; pass=$((pass + 1)); }
bad() { echo "  ✗ $*"; fail=$((fail + 1)); }

run && grep -q "돌릴 것이 없다" "$WORK/out" && ok "slow.log 가 없으면 성공하고 아무것도 안 한다" || bad "없을 때: $(cat "$WORK/out")"

for day in 1 2 3 4; do
  printf '# Query_time: 0.7\nSELECT %s;\n# Query_time: 0.9\nSELECT 0;\n' "$day" > "$WORK/data/slow.log"
  run || bad "$day 일째 회전 실패: $(cat "$WORK/out")"
done
[ ! -f "$WORK/data/slow.log" ] && ok "현재 파일은 옮겨진다(MySQL 이 FLUSH 로 새로 연다)" || bad "slow.log 가 남아 있다"
grep -q "SELECT 4" "$WORK/data/slow.log.1" && grep -q "SELECT 2" "$WORK/data/slow.log.3" && ok ".1 이 가장 최근, .3 이 가장 오래된 것" || bad "순서가 틀렸다: $(ls "$WORK/data")"
[ ! -f "$WORK/data/slow.log.4" ] && ! grep -rq "SELECT 1" "$WORK/data" && ok "3개만 남고 첫날 것은 지워졌다" || bad "보관 개수가 틀렸다: $(ls "$WORK/data")"
[ "$(grep -c 'FLUSH SLOW LOGS' "$WORK/docker.log")" = 4 ] && ok "돌릴 때마다 FLUSH SLOW LOGS" || bad "FLUSH 횟수: $(grep -c FLUSH "$WORK/docker.log")"
grep -q "느린 쿼리 2건" "$WORK/out" && ok "몇 건이었는지 남긴다" || bad "건수 로그: $(cat "$WORK/out")"

echo x > "$WORK/data/slow.log"; touch "$WORK/flush_fail"
if run; then bad "FLUSH 실패인데 성공으로 끝났다"; else ok "FLUSH 가 실패하면 종료 코드 1"; fi

# MySQL 은 옮겨진 slow.log.1 에 계속 쓰고 있다 — 다음 회전이 FLUSH 만 다시 해야 끊어진 고리가 이어진다
rm -f "$WORK/flush_fail"; before="$(grep -c 'FLUSH SLOW LOGS' "$WORK/docker.log")"
run && [ "$(grep -c 'FLUSH SLOW LOGS' "$WORK/docker.log")" = $((before + 1)) ] && grep -q '^x$' "$WORK/data/slow.log.1" \
  && ok "지난번에 FLUSH 가 실패했으면 다음 회전에서 FLUSH 만 다시 한다" || bad "다시 FLUSH 하지 않았다: $(cat "$WORK/out")"

echo; echo "통과 $pass, 실패 $fail"; [ "$fail" -eq 0 ]
