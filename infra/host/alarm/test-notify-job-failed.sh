#!/usr/bin/env bash
# notify-job-failed.sh 시험 — 가짜 aws 로 돈다.   bash infra/host/alarm/test-notify-job-failed.sh
# systemd 가 정말 부르는지는 infra/host/systemd/test-units.sh 가 본다.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then PASS=$((PASS+1)); echo "  ✓ $1"; else FAIL=$((FAIL+1)); echo "  ✗ $1: 기대 «$3» 실제 «$2»"; fi; }
mkdir -p "$W/bin"
cat > "$W/bin/aws" <<'AWS'
#!/usr/bin/env bash
[ "$1" != sns ] || [ ! -e "$W/down" ] || exit 255   # 발행만 실패시킨다 — «보낸 뒤에만 기록» 을 보려고
if [ "$1" = sts ]; then echo 123456789012; else printf '%s\n' "$*" >> "$W/sent"; fi
AWS
chmod +x "$W/bin/aws"
: > "$W/sent"
fail_at() { # 유닛, 시각(초), 결과
  W="$W" PATH="$W/bin:$PATH" AWS_REGION=ap-northeast-2 STATE_DIR="$W/state" NOW="$2" MONITOR_SERVICE_RESULT="${3:-exit-code}" \
    bash "$HERE/notify-job-failed.sh" "$1" >/dev/null 2>&1
}
sent() { grep -c . "$W/sent"; }
T=1800000000

echo "1. 가끔 도는 작업은 한 번에 알리고, 하루 안에는 다시 알리지 않는다"
fail_at shadowfit-weekly-ops-report $T start-limit-hit; check "바로 알린다" "$(sent)" 1
fail_at shadowfit-weekly-ops-report $((T + 86399)); check "24시간 안에는 조용하다" "$(sent)" 1
fail_at shadowfit-weekly-ops-report $((T + 86400)); check "24시간 뒤에는 다시 알린다" "$(sent)" 2
fail_at shadowfit-slowlog-rotate $T; check "다른 작업은 따로 센다" "$(sent)" 3

echo "2. 메시지 — 전달 Lambda 가 읽는 모양이고 토픽은 이름 규칙대로"
python3 -c 'import json,sys
a = open(sys.argv[1], encoding="utf-8").readline().rstrip("\n"); m = json.loads(a.split("--message ", 1)[1])
assert ":123456789012:shadowfit-prod-alerts " in a, a
assert m["kind"] == "job-failed" and "weekly-ops-report\n" in m["text"] and "다시 해도 계속 실패했다" in m["text"], m' "$W/sent"
check "JSON·토픽·이유" $? 0

echo "3. 5분마다 도는 작업은 20분 안에 3번부터"
: > "$W/sent"
fail_at shadowfit-host-metric $T; fail_at shadowfit-host-metric $((T + 300)); check "두 번까지는 조용하다" "$(sent)" 0
fail_at shadowfit-host-metric $((T + 600)); check "세 번째에 알린다" "$(sent)" 1
fail_at shadowfit-host-metric $((T + 900)); check "계속 실패해도 한 번만" "$(sent)" 1
for i in 0 1 2 3; do fail_at shadowfit-erasure-export $((T + i * 1200)); done; check "띄엄띄엄 실패는 조용하다" "$(sent)" 1

echo "4. 못 보냈으면 실패로 끝나고, 다음 실패가 다시 알린다"
: > "$W/sent"; : > "$W/down"
fail_at shadowfit-imds-guard $T; check "종료 코드" $? 255
rm "$W/down"; fail_at shadowfit-imds-guard $((T + 60)); check "다시 알린다" "$(sent)" 1

echo "5. 이상한 이름은 거절한다"
fail_at 'shadowfit-x";rm' $T; check "종료 코드" $? 1
check "보내지 않는다" "$(sent)" 1

echo; echo "통과 $PASS · 실패 $FAIL"
[ "$FAIL" -eq 0 ]
