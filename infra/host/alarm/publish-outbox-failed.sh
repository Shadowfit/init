#!/usr/bin/env bash
# 백엔드의 shadowfit.outbox.failed 게이지(= FAILED 로 남은 outbox 행 수)를 CloudWatch 로 올린다.
# 1분마다 shadowfit-outbox-metric.timer 가 부른다.
#
# 올리는 지표 둘 (네임스페이스 ShadowFit):
#   OutboxFailed     지금 FAILED 로 남아 있는 행 수. 대시보드·확인용. 알람은 걸지 않는다 —
#                    FAILED 행은 90일 보관(outbox.retention.failed-days)이라 값이 한 번 오르면
#                    오래 0 이 되지 않아서, 이 값에 알람을 걸면 두 번째 실패부터는 알리지 못한다.
#   OutboxFailedNew  직전 실행 이후 «새로» 늘어난 행 수(음수는 0). 알람은 이 값에 건다.
# 같은 응답에서 하나 더 (§4-8):
#   DataRuleViolations  shadowfit_data_rule_violations{rule=…} 의 합(탈퇴 삭제 지연·멈춘 세션·페이로드 속 이메일·
#                       pose_data 파티션 정리 멈춤 §4-1).
#                       정상 0, 하루 1회 갱신(DataRuleMonitor). 0 초과면 알람. 게이지가 없는 옛 백엔드면 이 지표만 건너뛴다.
#
# 관리 포트(9090)는 호스트로 매핑하지 않으므로 컨테이너 안에서 읽는다(docker-compose.prod.yml).
# 못 읽으면 지표를 올리지 않고 실패로 끝낸다 — «0 으로 보고»하면 백엔드가 죽어도 평온해 보인다.
# 지표가 안 올라오는 상태는 CloudWatch 의 «데이터 없음» 알람(infra/terraform/alarm.tf)이 잡는다.
#
# 환경: AWS_REGION(host.env). 시험용으로 BACKEND_CONTAINER·STATE_FILE 을 바꿀 수 있다.
set -euo pipefail

CONTAINER="${BACKEND_CONTAINER:-shadowfit-backend}"
STATE_FILE="${STATE_FILE:-/var/lib/shadowfit/outbox-failed.last}"
NAMESPACE="ShadowFit"

log() { echo "[outbox-metric] $*"; }

# set -e 로 끝날 때 무엇이 실패했는지 남긴다. 이게 없어서 위 SIGPIPE 실패가 journal 에 «status=1» 한 줄로만 보였다.
trap 'rc=$?; log "예상 못 한 실패: 줄 $LINENO, 종료 코드 $rc: $BASH_COMMAND" >&2' ERR

if ! body="$(docker exec "$CONTAINER" wget -qO- http://localhost:9090/actuator/prometheus)"; then
  log "백엔드 지표를 읽지 못했다 (container=$CONTAINER) — 지표를 올리지 않는다" >&2
  exit 1
fi

# `shadowfit_outbox_failed{application="shadowfit"} 3.0` 또는 태그 없는 `shadowfit_outbox_failed 3.0`
#
# 🔴 awk 가 첫 줄을 찾고 `exit` 하면 안 된다 (2026-12-05 운영 호스트에서 1분 실행의 약 17% 가 실패).
#    응답이 파이프 버퍼(64KiB)보다 크면(실측 약 68KB) awk 가 먼저 닫은 파이프에 printf 가 쓰다가 SIGPIPE/EPIPE 를
#    받고, pipefail 이 그 실패를 파이프라인 전체의 실패로 만든다 → set -e 로 «메시지 없이» 종료.
#    그래서 입력을 끝까지 읽고 첫 일치만 출력한다. 응답이 작던 시기에는 버퍼에 다 들어가 드러나지 않았다.
#    회귀 시험: infra/host/alarm/test-publish-outbox-failed.sh
raw="$(printf '%s\n' "$body" | awk '!found && $1 ~ /^shadowfit_outbox_failed(\{|$)/ { print $NF; found = 1 }')"
if [[ -z "$raw" ]]; then
  log "shadowfit_outbox_failed 지표가 응답에 없다 — 지표를 올리지 않는다" >&2
  exit 1
fi
if ! [[ "$raw" =~ ^[0-9]+(\.[0-9]+)?$ ]]; then
  log "shadowfit_outbox_failed 값을 숫자로 읽지 못했다: '$raw'" >&2
  exit 1
fi
current="${raw%%.*}"

# 규칙별 줄을 모두 더한다 — 위와 같은 이유로 입력을 끝까지 읽는다(exit 금지). 한 줄도 없으면 빈 값.
rules="$(printf '%s\n' "$body" | awk '$1 ~ /^shadowfit_data_rule_violations(\{|$)/ { s += $NF; n++ } END { if (n) printf "%d", s }')"

previous=0
if [[ -r "$STATE_FILE" ]]; then
  previous="$(cat "$STATE_FILE")"
  [[ "$previous" =~ ^[0-9]+$ ]] || previous=0
fi
# 정리(retention)가 FAILED 행을 지우면 current 가 previous 보다 작아진다 — 그건 «새 실패»가 아니다.
new=$(( current > previous ? current - previous : 0 ))

region_args=()
[[ -n "${AWS_REGION:-}" ]] && region_args=(--region "$AWS_REGION")

metrics=("MetricName=OutboxFailed,Value=${current},Unit=Count" "MetricName=OutboxFailedNew,Value=${new},Unit=Count")
if [[ -n "$rules" ]]; then
  metrics+=("MetricName=DataRuleViolations,Value=${rules},Unit=Count")
else
  log "shadowfit_data_rule_violations 게이지가 없다 — DataRuleViolations 는 건너뛴다(옛 백엔드?)" >&2
fi

aws cloudwatch put-metric-data "${region_args[@]}" --namespace "$NAMESPACE" --metric-data "${metrics[@]}"

# 올리는 데 성공한 뒤에만 기준값을 옮긴다 — 실패하면 다음 실행이 같은 증가분을 다시 올린다.
mkdir -p "$(dirname "$STATE_FILE")"
printf '%s' "$current" > "$STATE_FILE"
log "OutboxFailed=${current} OutboxFailedNew=${new} DataRuleViolations=${rules:-없음}"
