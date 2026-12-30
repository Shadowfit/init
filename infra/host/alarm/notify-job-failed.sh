#!/usr/bin/env bash
# 정기 작업이 실패하면 Discord 로 알린다 — 유닛의 OnFailure= 가 shadowfit-job-failed@<유닛>.service 로 부른다.
#
# CloudWatch 알람이 이미 보는 작업(백업·복원 확인·OS 패치 등)에는 걸지 않는다. 같은 일로 두 번 울리지 않게.
# 어느 작업이 어느 쪽인지는 scripts/ci/check_host_units.py 가 갖고 있다. 표: docs/19-deployment.md §5-2
#
# ⚠️ Claude 선택(사용자 미확정):
#   5분마다 도는 작업은 20분 안에 3번 실패해야 알린다 — 배포로 MySQL 이 잠깐 내려간 한 번에는 울리지 않게.
#   같은 작업은 24시간에 한 번만 알린다. 다시 됐다는 알림은 없다.
#
# 로그 내용은 보내지 않는다 — 비밀값이나 회원 정보가 섞일 수 있다. 어디를 볼지만 적는다.
# 환경: AWS_REGION(host.env) · MONITOR_SERVICE_RESULT(systemd 가 준다) · ALERT_TOPIC_ARN · NAME · STATE_DIR · NOW(시험용)
set -euo pipefail

unit="${1:?유닛 이름이 필요하다 (예: shadowfit-erasure-export)}"
[[ "$unit" =~ ^shadowfit-[a-z-]+$ ]] || { echo "[job-failed] 모르는 이름: $unit" >&2; exit 1; }
result="${MONITOR_SERVICE_RESULT:-unknown}"
[[ "$result" =~ ^[a-z-]+$ ]] || result=unknown
now="${NOW:-$(date +%s)}"
dir="${STATE_DIR:-/var/lib/shadowfit}/job-failed"
mkdir -p "$dir"

need=1
case "$unit" in shadowfit-erasure-export|shadowfit-host-metric) need=3 ;; esac

# 줄마다 실패 시각 하나. 20분이 지난 것은 버린다.
fails="$dir/$unit.fails"
touch "$fails"
{ awk -v since=$((now - 1200)) '$1 > since' "$fails"; echo "$now"; } > "$fails.tmp"
mv -f "$fails.tmp" "$fails"
count="$(wc -l < "$fails" | tr -d ' ')"
[ "$count" -ge "$need" ] || { echo "[job-failed] $unit: 최근 20분 실패 $count 번 — $need 번부터 알린다"; exit 0; }

sent="$dir/$unit.sent"
last="$(cat "$sent" 2>/dev/null || true)"
if [[ "$last" =~ ^[0-9]+$ ]] && [ $((now - last)) -lt 86400 ]; then
  echo "[job-failed] $unit: 24시간 안에 이미 알렸다"
  exit 0
fi

topic="${ALERT_TOPIC_ARN:-}"
if [ -z "$topic" ]; then
  account="$(aws sts get-caller-identity --query Account --output text)"
  topic="arn:aws:sns:$AWS_REGION:$account:${NAME:-shadowfit-prod}-alerts"
fi
why="$result"
case "$result" in
  timeout) why="제한 시간을 넘겼다" ;;
  exit-code) why="오류로 끝났다" ;;
  start-limit-hit) why="다시 해도 계속 실패했다" ;;
esac
text="🔴 정기 작업 실패: ${unit#shadowfit-}\\n이유: $why\\n로그: journalctl -u $unit -n 50\\n대응: <https://github.com/Shadowfit/init/blob/main/docs/alarm-runbook.md#정기-작업-실패>"
aws sns publish --region "$AWS_REGION" --topic-arn "$topic" --message "{\"kind\":\"job-failed\",\"text\":\"$text\"}" >/dev/null
echo "$now" > "$sent"   # 보낸 뒤에만 — 못 보냈으면 다음 실패가 다시 알린다
echo "[job-failed] $unit: 알렸다"
