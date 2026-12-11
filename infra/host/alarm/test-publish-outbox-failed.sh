#!/usr/bin/env bash
# publish-outbox-failed.sh 회귀 시험 — 가짜 docker·aws 로 돌린다(AWS·컨테이너 없이).
#
#   bash infra/host/alarm/test-publish-outbox-failed.sh
#
# 1. 지표 응답이 파이프 버퍼(64KiB)보다 커도 매번 성공한다 (2026-12-05 SIGPIPE 회귀).
#    지표 줄을 응답 맨 앞에 두어, awk 가 일찍 끝나면 printf 가 반드시 끊기게 만든다.
# 2. 증가분: 3 → 5 면 OutboxFailedNew=2, 5 → 4(정리로 감소)면 0.
# 3. 지표 줄이 없으면 지표를 올리지 않고 실패한다.
# 4. 데이터 규칙 게이지(§4-8)는 규칙별 줄을 더해 DataRuleViolations 로 올리고, 없으면 그 지표만 건너뛴다.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/publish-outbox-failed.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/bin"
# 가짜 docker: $WORK/value 의 값으로 지표 줄을 만들고, 뒤에 약 200KB 의 다른 지표를 붙인다.
cat > "$WORK/bin/docker" <<'EOF'
#!/usr/bin/env bash
v="$(cat "$FAKE_DIR/value")"
[ "$v" != "none" ] && echo "shadowfit_outbox_failed{application=\"shadowfit\"} ${v}.0"
[ -f "$FAKE_DIR/rules" ] && cat "$FAKE_DIR/rules"
for i in $(seq 1 4000); do echo "jvm_filler_metric_number_${i}{application=\"shadowfit\",area=\"heap\"} 12345.0"; done
EOF
# 가짜 aws: 받은 인자를 기록만 한다.
cat > "$WORK/bin/aws" <<'EOF'
#!/usr/bin/env bash
echo "$*" >> "$FAKE_DIR/aws.log"
EOF
chmod +x "$WORK/bin/docker" "$WORK/bin/aws"

run() {
  FAKE_DIR="$WORK" PATH="$WORK/bin:$PATH" STATE_FILE="$WORK/state" AWS_REGION=ap-northeast-2 \
    bash "$SCRIPT" >/dev/null 2>"$WORK/err"
}
pass=0; fail=0
ok()  { echo "  ✓ $*"; pass=$((pass + 1)); }
bad() { echo "  ✗ $*"; fail=$((fail + 1)); }

echo "1. 큰 응답(>64KiB)에서도 매번 성공"
echo 0 > "$WORK/value"
n=30; failures=0
for _ in $(seq 1 "$n"); do run || failures=$((failures + 1)); done
if [ "$failures" -eq 0 ]; then ok "$n 회 모두 성공"; else bad "$n 회 중 $failures 회 실패: $(tail -1 "$WORK/err")"; fi

echo "2. 증가분"
rm -f "$WORK/state" "$WORK/aws.log"
echo 3 > "$WORK/value"; run
echo 5 > "$WORK/value"; run
if tail -1 "$WORK/aws.log" | grep -q "OutboxFailedNew,Value=2,"; then ok "3 → 5 = 2"; else bad "3 → 5: $(tail -1 "$WORK/aws.log")"; fi
echo 4 > "$WORK/value"; run
if tail -1 "$WORK/aws.log" | grep -q "OutboxFailedNew,Value=0,"; then ok "5 → 4 = 0 (정리는 새 실패가 아니다)"; else bad "5 → 4: $(tail -1 "$WORK/aws.log")"; fi

echo "3. 지표 줄이 없으면 올리지 않는다"
before="$(wc -l < "$WORK/aws.log")"
echo none > "$WORK/value"
if run; then bad "성공으로 끝났다"; else ok "실패로 끝남"; fi
[ "$(wc -l < "$WORK/aws.log")" = "$before" ] && ok "put-metric-data 호출 없음" || bad "지표를 올렸다"

echo "4. 데이터 규칙 위반 합계"
echo 0 > "$WORK/value"; rm -f "$WORK/aws.log"
run
if grep -q "DataRuleViolations" "$WORK/aws.log"; then bad "게이지가 없는데 올렸다"; else ok "게이지 없음 → DataRuleViolations 건너뜀"; fi
if grep -q "OutboxFailedNew" "$WORK/aws.log"; then ok "outbox 지표는 그대로 올림"; else bad "outbox 지표까지 빠졌다"; fi
printf '%s\n' 'shadowfit_data_rule_violations{application="shadowfit",rule="member_purge_overdue"} 2.0' \
  'shadowfit_data_rule_violations{application="shadowfit",rule="outbox_payload_email"} 0.0' \
  'shadowfit_data_rule_violations{application="shadowfit",rule="stale_in_progress_session"} 1.0' > "$WORK/rules"
run
if tail -1 "$WORK/aws.log" | grep -q "DataRuleViolations,Value=3,"; then ok "2 + 0 + 1 = 3"; else bad "합계: $(tail -1 "$WORK/aws.log")"; fi
rm -f "$WORK/rules"

echo
if [ "$fail" -eq 0 ]; then echo "통과 ($pass)"; else echo "실패 $fail 건"; exit 1; fi
