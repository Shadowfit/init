#!/usr/bin/env bash
# 호스트 지표를 CloudWatch 로 올린다. 5분마다 shadowfit-host-metric.timer 가 부른다.
#
# 지표(네임스페이스 ShadowFit):
#   DiskUsedPercent, 차원 MountPath
#     /                루트 볼륨 — Docker 이미지·컨테이너 로그·로컬 백업(/var/backups/shadowfit)이 쌓인다
#     /mnt/shadowfit   데이터 볼륨 — MySQL 데이터·인증서·기준 영상
#   ContainerRestarts  지난 실행 이후 컨테이너가 다시 뜬 횟수(restart: unless-stopped 가 살린 것). 2026-12-17 추가.
#   OomKills           지난 실행 이후 커널이 메모리 부족으로 죽인 프로세스 수. 2026-12-17 추가.
#   AiWorkerRestarts   지난 실행 이후 AI 워커 하나가 죽어 entrypoint.sh 가 그 워커만 다시 띄운 횟수. 2026-12-27 추가.
#                      컨테이너는 그대로라 ContainerRestarts 에 안 잡히고, 메모리 때문이 아니면 OomKills 에도 안 잡힌다.
#   MemAvailableMiB    스왑 없이 새로 쓸 수 있는 메모리(/proc/meminfo MemAvailable — free 와 달리 회수 가능한 캐시를 포함).
#   SwapUsedMiB        쓰고 있는 스왑. 스왑이 없는 호스트는 0. 둘 다 2026-12-24 추가, 알람은 없다 — OomKills 는 죽은 뒤에야
#                      오르므로 그 전의 추세를 보려는 것이고, 기준값은 운영에서 평소 값을 본 뒤 정한다.
#                      5분에 한 번 찍는 순간값이라 그 사이의 짧은 급증은 안 보인다.
#   SlowQueries        지난 실행 이후 MySQL 느린 쿼리 수(long_query_time 0.5초, mysql/my.cnf). 2026-12-17 추가. 알람은 없다 —
#                      문장은 데이터 볼륨의 slow.log 에서 본다(docs/decisions/slow-query-log.md).
#   DbOldestTrxSeconds MySQL 에서 가장 오래 열려 있는 트랜잭션의 나이(초). 없으면 0. 아래 셋과 함께 2026-12-27 추가.
#   DbConnectionsPercent  MySQL 접속 수 ÷ max_connections(%).
#   DbLockTimeouts     지난 실행 이후 행 잠금을 50초 기다리다 실패한 횟수(ERROR 1205).
#   DbDeadlocks        지난 실행 이후 교착 횟수. 알람은 없다 — 앱이 다시 시도하는 교착도 센다. 평소 값을 보려고 올린다.
#   RestoreVerifiedAgeDays  덤프가 되살려지는 것을 마지막으로 확인한 지 며칠(verify-latest-dump.sh, 매주). 8 이상이면 알람.
#                      알람이 «7일 넘게 성공 없음» 을 직접 볼 수 없어(CloudWatch 평가 창은 최대 7일) 날수를 올린다.
#   OsPatchedAgeDays   OS 보안 업데이트를 마지막으로 끝낸 지 며칠(infra/host/patch/os-patch.sh, 매주). 15 이상이면 알람. 2026-12-27 추가.
#
# 왜 재시작·OOM 을 따로 세나: backend·ai-server 는 mem_limit 을 넘으면 커널이 죽이고 Docker 가 바로 다시 띄운다.
# 몇 초 만에 살아나 헬스 체크(*-down)로는 안 보이고, 진행 중이던 운동 세션만 끊긴다. ai-server 는 워커 프로세스 하나만
# 죽고 컨테이너는 살아 있을 수도 있어 재시작 수로는 못 잡는다 — 그래서 커널 기록(OomKills)도 센다.
# 2026-12-17 운영을 t3.medium(4GiB)으로 내리면서 메모리 여유가 줄었다.
#
# EC2 기본 지표에는 디스크·컨테이너가 없다(하이퍼바이저는 안을 못 본다). CloudWatch 에이전트를 까는 대신
# 이 스크립트 하나로 끝낸다 — 호스트 역할은 이미 ShadowFit 네임스페이스에 쓸 수 있다(iam.tf).
#
# 마운트가 없으면(데이터 볼륨이 안 붙음) 그 자체가 장애라 실패로 끝낸다 — 이때 MySQL 도 시작을 거절해(deploy.sh
# write_override 의 create_host_path: false, 2026-12-26) *-down 알람이 울린다.
# Docker·커널 기록을 못 읽으면 그 지표만 건너뛰고 나머지는 올린다.
# 환경: AWS_REGION(host.env). 시험용으로 MOUNTS·STATE_DIR·NOW·MEMINFO 를 바꿀 수 있다(test-publish-host-metrics.sh).
set -euo pipefail

MOUNTS="${MOUNTS:-/ /mnt/shadowfit}"
STATE_DIR="${STATE_DIR:-/var/lib/shadowfit}"
NOW="${NOW:-$(date +%s)}"
MEMINFO="${MEMINFO:-/proc/meminfo}"
NAMESPACE="${METRIC_NAMESPACE:-ShadowFit}"

log() { echo "[host-metric] $*"; }
trap 'rc=$?; log "예상 못 한 실패: 줄 $LINENO, 종료 코드 $rc: $BASH_COMMAND" >&2' ERR

region_args=()
[[ -n "${AWS_REGION:-}" ]] && region_args=(--region "$AWS_REGION")

data=()
summary=()
# «지난 값» 은 전송이 성공한 뒤에 쓴다 — 먼저 쓰면 전송이 실패한 5분의 재시작·OOM·느린 쿼리가 영영 안 올라가 알람도 안 운다(2026-12-25).
pending=()
keep() { pending+=("$1" "$2"); }   # 파일 값

# ── 디스크 ──────────────────────────────────────────────────────────────────
for m in $MOUNTS; do
  if [[ "$m" != "/" ]] && ! mountpoint -q "$m"; then
    log "$m 이 마운트돼 있지 않다 — 지표를 올리지 않는다" >&2
    exit 1
  fi
  # df 의 Use% 는 예약 블록을 빼고 계산한 값이라 «꽉 찼다» 의 체감과 같다.
  used="$(df --output=pcent "$m" | tail -1 | tr -dc '0-9')"
  if [[ -z "$used" ]]; then
    log "$m 사용률을 읽지 못했다" >&2
    exit 1
  fi
  data+=("MetricName=DiskUsedPercent,Dimensions=[{Name=MountPath,Value=$m}],Value=$used,Unit=Percent")
  summary+=("$m=${used}%")
done

# ── 메모리 ──────────────────────────────────────────────────────────────────
# 셋 중 하나라도 없으면 아무것도 내지 않는다 — 빈 값을 0(= 메모리 바닥)으로 올리지 않게.
mem="$(awk '
  $1 == "MemAvailable:" { a = $2; n++ }
  $1 == "SwapTotal:"    { t = $2; n++ }
  $1 == "SwapFree:"     { f = $2; n++ }
  END { if (n == 3) printf "%d %d", a / 1024, (t - f) / 1024 }' "$MEMINFO" 2>/dev/null || true)"
if [[ "$mem" =~ ^([0-9]+)\ ([0-9]+)$ ]]; then
  data+=("MetricName=MemAvailableMiB,Value=${BASH_REMATCH[1]},Unit=None")
  data+=("MetricName=SwapUsedMiB,Value=${BASH_REMATCH[2]},Unit=None")
  summary+=("mem-avail=${BASH_REMATCH[1]}MiB" "swap-used=${BASH_REMATCH[2]}MiB")
else
  log "$MEMINFO 를 읽지 못했다 — 메모리 지표를 건너뛴다" >&2
fi

mkdir -p "$STATE_DIR"

# ── 컨테이너 재시작 ─────────────────────────────────────────────────────────────
# RestartCount 는 컨테이너가 살아 있는 동안 늘기만 하고, 배포로 새로 만들면 0 부터 다시 센다. 그래서 «컨테이너 ID 별
# 지난 값» 을 남겨 두고 같은 ID 의 증가분만 더한다. 처음 보는 ID 는 지금 값 전체(만든 뒤 벌써 다시 뜬 횟수)를 더한다.
# 상태 파일이 아예 없으면(설치 직후) 기준만 잡고 0 을 올린다 — 예전 재시작을 새 사건으로 세지 않게.
restart_state="$STATE_DIR/container-restarts.state"
if ids="$(docker ps -aq 2>/dev/null)"; then
  current=""
  # shellcheck disable=SC2086 # ID 목록을 인자로 펼친다
  [[ -n "$ids" ]] && current="$(docker inspect --format '{{.Id}} {{.RestartCount}} {{.Name}}' $ids)"
  restarts=0
  who=""
  if [[ -f "$restart_state" ]]; then
    # 결과: «합계 이름+증가 …». 지난 값 파일이 비어 있어도 FILENAME 으로 두 입력을 가른다.
    read -r restarts who < <(awk -v prevfile="$restart_state" '
      FILENAME == prevfile { prev[$1] = $2; next }
      NF >= 2 { d = ($1 in prev) ? $2 - prev[$1] : $2; if (d > 0) { n += d; who = who " " substr($3, 2) "+" d } }
      END { printf "%d%s\n", n, who }' "$restart_state" <(printf '%s\n' "$current"))
  fi
  keep "$restart_state" "$current"
  data+=("MetricName=ContainerRestarts,Value=$restarts,Unit=Count")
  summary+=("restarts=$restarts")
  [[ "$restarts" -gt 0 ]] && log "다시 뜬 컨테이너:$who" >&2
else
  log "docker 를 읽지 못했다 — 컨테이너 재시작 지표를 건너뛴다" >&2
fi

# ── 커널 OOM ──────────────────────────────────────────────────────────────────
# 지난 실행 시각부터 지금까지의 커널 기록에서 «out of memory: Killed process» 줄을 센다(cgroup 한도·호스트 전체 둘 다).
# 처음(상태 없음)은 기준 시각만 남기고 0.
oom_state="$STATE_DIR/oom-since.state"
if [[ -f "$oom_state" ]]; then
  since="$(cat "$oom_state")"
  if kernel="$(journalctl -k -o cat --no-pager --since "@$since" --until "@$NOW" 2>/dev/null)"; then
    killed="$(printf '%s\n' "$kernel" | grep -i 'out of memory: killed process' || true)"
    ooms=0
    [[ -n "$killed" ]] && ooms="$(printf '%s\n' "$killed" | wc -l | tr -dc '0-9')"
    data+=("MetricName=OomKills,Value=$ooms,Unit=Count")
    summary+=("oom=$ooms")
    [[ "$ooms" -gt 0 ]] && log "OOM: $(printf '%s\n' "$killed" | tail -3 | tr '\n' ' ')" >&2
  else
    log "커널 기록을 읽지 못했다 — OOM 지표를 건너뛴다" >&2
  fi
else
  data+=("MetricName=OomKills,Value=0,Unit=Count")
  summary+=("oom=0(기준)")
fi
# ── AI 워커 재기동 (2026-12-27) ────────────────────────────────────────────────
# entrypoint.sh 가 워커를 다시 띄울 때마다 한 줄씩 남긴다. 창(지난 실행 시각부터)은 OOM 과 같이 쓴다.
# 문구를 바꾸면 여기서 못 센다 — test-publish-host-metrics.sh 가 두 파일을 대조한다.
WORKER_LINE="이 워커만 다시 띄운다"
if [[ ! -f "$oom_state" ]]; then
  data+=("MetricName=AiWorkerRestarts,Value=0,Unit=Count")
elif ai_log="$(docker logs --since "$since" --until "$NOW" "${AI_CONTAINER:-shadowfit-ai}" 2>&1)"; then
  workers="$(grep -cF "$WORKER_LINE" <<< "$ai_log" || true)"
  data+=("MetricName=AiWorkerRestarts,Value=$workers,Unit=Count")
  summary+=("ai-workers=$workers")
  [[ "$workers" -gt 0 ]] && log "AI 워커: $(grep -F "$WORKER_LINE" <<< "$ai_log" | tail -3 | tr '\n' ' ')" >&2
else
  log "AI 컨테이너의 로그를 읽지 못했다 — 워커 재기동 지표를 건너뛴다" >&2
fi
keep "$oom_state" "$NOW"

# ── 느린 쿼리 수 (2026-12-17, docs/decisions/slow-query-log.md) ──────────────────────────
# MySQL 의 누적 카운터 Slow_queries 를 읽어 직전 실행 뒤 늘어난 만큼을 SlowQueries 로 올린다. 처음은 기준만(0).
# MySQL 이 다시 뜨면(배포마다 그렇다) 카운터가 0 부터라, 줄었으면 지금 값을 그대로 늘어난 양으로 본다.
slow_state="$STATE_DIR/slow-queries.state"
MYSQL_CONTAINER="${MYSQL_CONTAINER:-shadowfit-mysql}"
slow="$(docker exec "$MYSQL_CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B -e "SHOW GLOBAL STATUS LIKE '"'"'Slow_queries'"'"'"' 2>/dev/null \
  | awk '$1 == "Slow_queries" { print $2 }' || true)"
if [[ "$slow" =~ ^[0-9]+$ ]]; then
  if [[ -f "$slow_state" ]]; then
    prev="$(cat "$slow_state")"
    [[ "$prev" =~ ^[0-9]+$ ]] || prev=0
    new=$(( slow >= prev ? slow - prev : slow ))
  else
    new=0
  fi
  keep "$slow_state" "$slow"
  data+=("MetricName=SlowQueries,Value=$new,Unit=Count")
  summary+=("slow=$new")
else
  log "MySQL Slow_queries 를 읽지 못했다 — 느린 쿼리 지표를 건너뛴다" >&2
fi

# ── MySQL 안의 상태: 오래 열린 트랜잭션·접속·잠금 (2026-12-27) ─────────────────────────────
# 트랜잭션 하나를 열어 두면 옛 행을 못 치워 종료 알림 조회가 p95 10 → 53ms 로 느려지는데, 사용자 요청은 멀쩡해 다른 알람에
# 안 걸린다(loadtest/results/ops-lab-b3-long-trx-2026-12-25). 5분마다 찍는 순간값이라 그 사이에 끝난 것은 안 보인다.
# 이 조회 자신의 트랜잭션은 뺀다. SQL 문은 남기지 않는다 — 이메일 같은 값이 들어 있을 수 있다.
db="$(docker exec -i "$MYSQL_CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B' 2>/dev/null <<'SQL' || true
SELECT 'conn', VARIABLE_VALUE, @@max_connections FROM performance_schema.global_status WHERE VARIABLE_NAME = 'Threads_connected';
SELECT NAME, COUNT FROM information_schema.INNODB_METRICS WHERE NAME IN ('lock_timeouts', 'lock_deadlocks') AND STATUS = 'enabled';
SELECT 'trx', GREATEST(TIMESTAMPDIFF(SECOND, t.trx_started, NOW()), 0), t.trx_mysql_thread_id, COALESCE(p.USER, '-'), COALESCE(p.COMMAND, '-')
  FROM information_schema.INNODB_TRX t LEFT JOIN performance_schema.processlist p ON p.ID = t.trx_mysql_thread_id
 WHERE t.trx_mysql_thread_id <> CONNECTION_ID() ORDER BY t.trx_started LIMIT 1;
SELECT 'end';
SQL
)"
# 끝 표시가 없으면 중간에 실패한 것이다 — «트랜잭션 없음» 으로 읽어 0 을 올리지 않게 모두 건너뛴다.
if grep -qx end <<< "$db"; then
  read -r trx_age trx_who < <(awk -F'\t' '$1 == "trx" { print $2, "접속 " $3 " 사용자 " $4 " 상태 " $5; f = 1 } END { if (!f) print 0, "-" }' <<< "$db")
  data+=("MetricName=DbOldestTrxSeconds,Value=$trx_age,Unit=Seconds")
  summary+=("db-trx=${trx_age}초")
  [[ "$trx_age" -ge 600 ]] && log "오래 열린 트랜잭션: ${trx_age}초, $trx_who" >&2
  conn="$(awk -F'\t' '$1 == "conn" && $3 > 0 { printf "%d", $2 * 100 / $3 }' <<< "$db")"
  if [[ -n "$conn" ]]; then
    data+=("MetricName=DbConnectionsPercent,Value=$conn,Unit=Percent")
    summary+=("db-conn=${conn}%")
  fi
  # 누적값의 늘어난 만큼 — 느린 쿼리와 같은 규칙(처음은 0, MySQL 이 다시 떠 줄었으면 지금 값).
  for pair in lock_timeouts:DbLockTimeouts lock_deadlocks:DbDeadlocks; do
    now_n="$(awk -F'\t' -v k="${pair%%:*}" '$1 == k { print $2 }' <<< "$db")"
    [[ "$now_n" =~ ^[0-9]+$ ]] || continue
    f="$STATE_DIR/db-${pair%%:*}.state"
    prev="$(cat "$f" 2>/dev/null || true)"
    if [[ "$prev" =~ ^[0-9]+$ ]]; then new=$(( now_n >= prev ? now_n - prev : now_n )); else new=0; fi
    keep "$f" "$now_n"
    data+=("MetricName=${pair##*:},Value=$new,Unit=Count")
    summary+=("${pair%%:*}=$new")
  done
else
  log "MySQL 내부 상태를 읽지 못했다 — 트랜잭션·접속·잠금 지표를 건너뛴다" >&2
fi

# ── 덤프 복원을 마지막으로 확인한 지 며칠 ──────────────────────────────────────
# 기준 시각은 deploy.sh 가 설치할 때 처음 만든다. 없으면(옛 배포) 이 지표만 건너뛴다.
verified="$(cat "$STATE_DIR/restore-verified.at" 2>/dev/null || true)"
if [[ "$verified" =~ ^[0-9]+$ ]]; then
  age=$(( (NOW - verified) / 86400 ))
  data+=("MetricName=RestoreVerifiedAgeDays,Value=$age,Unit=Count")
  summary+=("restore-verified=${age}일 전")
fi

# ── OS 보안 업데이트를 마지막으로 끝낸 지 며칠 ──────────────────────────────────
patched="$(cat "$STATE_DIR/os-patched.at" 2>/dev/null || true)"
if [[ "$patched" =~ ^[0-9]+$ ]]; then
  age=$(( (NOW - patched) / 86400 ))
  data+=("MetricName=OsPatchedAgeDays,Value=$age,Unit=Count")
  summary+=("os-patched=${age}일 전")
fi

aws cloudwatch put-metric-data "${region_args[@]}" --namespace "$NAMESPACE" --metric-data "${data[@]}"
for ((i = 0; i < ${#pending[@]}; i += 2)); do
  printf '%s\n' "${pending[i + 1]}" > "${pending[i]}"
done
log "${summary[*]}"
