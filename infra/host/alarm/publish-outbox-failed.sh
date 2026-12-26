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
# 관리자가 볼 일과 서버 오류 (2026-12-24). 게이지가 없으면 그 지표만 건너뛴다. *New 는 직전 실행 뒤 늘어난 수 — 알람은 여기에 건다:
#   ModerationPending·ModerationPendingNew   검토 대기 신고(자동 숨김된 글·응원, 신고된 회원) — §5-7-1, ModerationMetrics
#   ModerationOldestMinutes                  그중 가장 오래 기다린 시간(분) — 24시간 대응 약속 전에 한 번 더 알린다
#   InquiryPending·InquiryPendingNew·InquiryOldestMinutes  답변을 기다리는 1:1 문의 — 문서 42, InquiryMetrics
#   ReferenceUnfinished·ReferenceUnfinishedNew  기준 영상 처리 실패·멈춤 — §3-2, ReferenceExtractionMetrics
#   OrphanFiles·OrphanFilesNew               행 없는 사진·영상 파일 — §2-2, OrphanFileMonitor(하루 1회)
#   HttpRequests·Http5xx                     백엔드가 받은 요청 수와 5xx 응답 수(둘 다 증가분) — §1-10
# 느려짐 (2026-12-26, loadtest/results/ops-lab-d1-alarm-lag-2026-12-26). 5xx 없이 느려지기만 하는 장애를 잡는다:
#   SlowestUriMs   직전 실행 뒤 5번 이상 불린 주소 가운데 평균 응답 시간이 가장 긴 것(ms). 그런 주소가 없으면 올리지 않는다.
#                  어느 주소인지는 이 스크립트의 로그에 남는다. 실시간 연결과 파일 올리기는 오래 걸리는 것이 정상이라 뺀다.
#   CircuitOpen    열렸거나 시험 중(half_open)인 AI 서킷 수. 10초 만에 half_open 으로 넘어가므로 open 만 세면 놓친다.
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

# ── 게이지·카운터를 더 읽는다 (2026-12-24) ────────────────────────────────────────
# 위와 같은 이유로 awk 는 입력을 끝까지 읽는다. 없는 지표는 빈 값이다.
sum_of() { # 지표 이름 [라벨에 있어야 할 정규식]
  printf '%s\n' "$body" | awk -v name="$1" -v want="${2:-}" '
    { base = $1; sub(/\{.*/, "", base) }
    base == name && (want == "" || $0 ~ want) { s += $NF; n++ }
    base == name { seen = 1 }
    END { if (seen) printf "%d", s }'
}
extra=(); state_names=(); state_values=(); summary=""
remember() { state_names+=("$1"); state_values+=("$2"); }
last_of() { # 이름 → 직전 값(없거나 깨졌으면 빈 값)
  local v=""
  [[ -r "$STATE_DIR/app-$1.last" ]] && v="$(cat "$STATE_DIR/app-$1.last")"
  [[ "$v" =~ ^[0-9]+$ ]] && printf '%s' "$v" || true
}
# 수준값 + 증가분. 줄어든 것은 처리된 것이라 0. 처음 실행이면 지금 쌓인 것 전부를 새것으로 본다(놓치지 않게).
level() { # 지표 이름, 값
  [[ -n "$2" ]] || { log "$1 게이지가 없다 — 건너뛴다(옛 백엔드?)" >&2; return 0; }
  local prev; prev="$(last_of "$1")"; prev="${prev:-0}"
  extra+=("MetricName=$1,Value=$2,Unit=Count" "MetricName=${1}New,Value=$(( $2 > prev ? $2 - prev : 0 )),Unit=Count")
  remember "$1" "$2"; summary+=" $1=$2"
}
# 누적 카운터의 증가분만. 백엔드가 다시 뜨면 0 부터라 줄었으면 지금 값 전체, 처음 실행이면 기준만 잡고 0.
counter() { # 지표 이름, 값
  [[ -n "$2" ]] || { log "$1 카운터가 없다 — 건너뛴다" >&2; return 0; }
  local prev; prev="$(last_of "$1")"; prev="${prev:-$2}"
  local inc=$(( $2 >= prev ? $2 - prev : $2 ))
  extra+=("MetricName=$1,Value=$inc,Unit=Count")
  remember "$1" "$2"; summary+=" $1=+$inc"
}
STATE_DIR="$(dirname "$STATE_FILE")"
level ModerationPending "$(sum_of shadowfit_moderation_pending)"
oldest="$(sum_of shadowfit_moderation_oldest_pending_minutes)"
[[ -n "$oldest" ]] && extra+=("MetricName=ModerationOldestMinutes,Value=$oldest,Unit=Count")
level InquiryPending "$(sum_of shadowfit_inquiry_pending)"
oldest="$(sum_of shadowfit_inquiry_oldest_pending_minutes)"
[[ -n "$oldest" ]] && extra+=("MetricName=InquiryOldestMinutes,Value=$oldest,Unit=Count")
level ReferenceUnfinished "$(sum_of shadowfit_reference_unfinished)"
level OrphanFiles "$(sum_of shadowfit_files_orphan)"
counter HttpRequests "$(sum_of http_server_requests_seconds_count)"
counter Http5xx "$(sum_of http_server_requests_seconds_count 'status="5')"

# ── 느려짐 (2026-12-26) ──────────────────────────────────────────────────────
# 주소별 누적 «횟수 합계초» 를 남겨 두고 직전 실행과 뺀다. 상태 코드가 달라도 같은 주소면 합친다.
SLOW_MIN_CALLS=5   # Claude 선택(사용자 미확정): 이보다 적게 불린 주소는 한 번의 느린 요청에 평균이 흔들린다
uri_times="$(printf '%s\n' "$body" | awk '
  $1 ~ /^http_server_requests_seconds_(count|sum)\{/ {
    if (!match($0, /method="[^"]*"/)) next
    m = substr($0, RSTART + 8, RLENGTH - 9)
    if (!match($0, /uri="[^"]*"/)) next
    u = substr($0, RSTART + 5, RLENGTH - 6)
    if (u ~ /^\/coaching\/trainer\/.*\/stream$/ || u ~ /^\/groups\/[^\/]*\/shares$/ || u ~ /\/reference-video$/ || u ~ / /) next
    k = m " " u; seen[k] = 1
    if ($1 ~ /_count\{/) c[k] += $NF; else s[k] += $NF
  }
  END { for (k in seen) printf "%s %.0f %.6f\n", k, c[k], s[k] }')"
if [[ -n "$uri_times" ]]; then
  if [[ -r "$STATE_DIR/app-UriTimes.last" ]]; then   # 없으면(첫 실행) 기준만 잡는다
    # 백엔드가 다시 떠 횟수가 줄었으면 지금 값 전체를 늘어난 양으로 본다.
    slowest="$(printf '%s\n' "$uri_times" | awk -v min="$SLOW_MIN_CALLS" -v prevfile="$STATE_DIR/app-UriTimes.last" '
      BEGIN { while ((getline line < prevfile) > 0) { split(line, p, " "); pc[p[1] " " p[2]] = p[3]; ps[p[1] " " p[2]] = p[4] } }
      { k = $1 " " $2; n = $3; t = $4; if (n >= pc[k] + 0) { n -= pc[k]; t -= ps[k] }
        if (n >= min && t / n >= best) { best = t / n; who = k } }
      END { if (who != "") printf "%.0f %s", best * 1000, who }')"
    if [[ -n "$slowest" ]]; then
      extra+=("MetricName=SlowestUriMs,Value=${slowest%% *},Unit=Milliseconds")
      summary+=" SlowestUriMs=${slowest%% *}(${slowest#* })"
    fi
  fi
  remember UriTimes "$uri_times"
fi
circuits="$(sum_of resilience4j_circuitbreaker_state 'name="aiServer[^"]*".*state="(open|half_open|forced_open)"')"
if [[ -n "$circuits" ]]; then
  extra+=("MetricName=CircuitOpen,Value=$circuits,Unit=Count")
  summary+=" CircuitOpen=$circuits"
fi

region_args=()
[[ -n "${AWS_REGION:-}" ]] && region_args=(--region "$AWS_REGION")

metrics=("MetricName=OutboxFailed,Value=${current},Unit=Count" "MetricName=OutboxFailedNew,Value=${new},Unit=Count")
if [[ -n "$rules" ]]; then
  metrics+=("MetricName=DataRuleViolations,Value=${rules},Unit=Count")
else
  log "shadowfit_data_rule_violations 게이지가 없다 — DataRuleViolations 는 건너뛴다(옛 백엔드?)" >&2
fi

aws cloudwatch put-metric-data "${region_args[@]}" --namespace "$NAMESPACE" --metric-data "${metrics[@]}" ${extra[@]+"${extra[@]}"}

# 올리는 데 성공한 뒤에만 기준값을 옮긴다 — 실패하면 다음 실행이 같은 증가분을 다시 올린다.
mkdir -p "$(dirname "$STATE_FILE")"
printf '%s' "$current" > "$STATE_FILE"
for i in ${state_names[@]+"${!state_names[@]}"}; do
  printf '%s' "${state_values[$i]}" > "$STATE_DIR/app-${state_names[$i]}.last"
done
log "OutboxFailed=${current} OutboxFailedNew=${new} DataRuleViolations=${rules:-없음}${summary}"
