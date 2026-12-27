#!/usr/bin/env bash
# publish-host-metrics.sh 회귀 시험 — 가짜 docker·journalctl·aws·df·mountpoint 로 돌린다(AWS·컨테이너 없이).
#
#   bash infra/host/alarm/test-publish-host-metrics.sh
#
# 1. 처음(상태 없음)은 재시작·OOM 을 0 으로 올리고 기준만 남긴다 — 예전 재시작을 새 사건으로 세지 않는다.
# 2. 같은 컨테이너의 RestartCount 가 2 → 5 면 3. 배포로 새 ID(RestartCount 0)가 되면 0.
# 3. 처음 보는 ID 가 이미 1 이면 1(만든 뒤 벌써 다시 뜸).
# 4. 커널 기록의 «out of memory: Killed process» 줄 수를 OomKills 로. 다른 줄은 세지 않는다.
# 5. docker 가 실패하면 재시작 지표만 빠지고 디스크·OOM 은 올린다.
# 6. 디스크 지표는 그대로 올린다.
# 7. 느린 쿼리: 처음은 0(기준), 4 → 9 면 5, MySQL 재시작으로 9 → 2 면 2, 못 읽으면 그 지표만 빠진다.
# 8. 덤프 복원 확인: 기록이 없으면 지표가 빠지고, 있으면 지난 날수(내림)를 올린다.
# 8-1. OS 보안 업데이트도 같은 방식이다.
# 9. 메모리: MemAvailable(MemFree 가 아니라)·쓴 스왑을 MiB 로. 스왑이 없으면 0, 못 읽거나 항목이 빠지면 0 이 아니라 지표가 빠진다.
# 11. MySQL 내부: 가장 오래된 트랜잭션(없으면 0)·접속 비율·잠금 실패와 교착의 증가분. 끝까지 못 읽으면 0 이 아니라 지표가 빠진다.
# 12. AI 워커 재기동: 처음은 0, 그 뒤 entrypoint.sh 의 재기동 줄 수. 로그를 못 읽으면 지표가 빠진다.
# 10. 전송이 실패하면 기준을 옮기지 않아 다음 실행이 그 사건을 다시 센다.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/publish-host-metrics.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/bin"
# 가짜 docker: ps -aq 는 containers 파일의 ID, inspect 는 그 줄 그대로. docker_fail 이 있으면 실패.
cat > "$WORK/bin/docker" <<'EOF'
#!/usr/bin/env bash
[ -f "$FAKE_DIR/docker_fail" ] && exit 1
case "$1" in
  ps) awk '{print $1}' "$FAKE_DIR/containers" ;;
  inspect) cat "$FAKE_DIR/containers" ;;
  logs) [ -f "$FAKE_DIR/ai_log" ] || exit 1; echo "$*" > "$FAKE_DIR/logs_args"; cat "$FAKE_DIR/ai_log" >&2 ;;
  exec) case "$*" in *Slow_queries*) ;; *) cat > /dev/null; cat "$FAKE_DIR/db" 2>/dev/null; exit ;; esac
        [ -f "$FAKE_DIR/slow" ] && printf 'Slow_queries\t%s\n' "$(cat "$FAKE_DIR/slow")" ;;
esac
EOF
cat > "$WORK/bin/journalctl" <<'EOF'
#!/usr/bin/env bash
cat "$FAKE_DIR/kernel"
EOF
cat > "$WORK/bin/aws" <<'EOF'
#!/usr/bin/env bash
[ -f "$FAKE_DIR/aws_fail" ] && exit 1
echo "$*" >> "$FAKE_DIR/aws.log"
EOF
cat > "$WORK/bin/df" <<'EOF'
#!/usr/bin/env bash
printf ' Use%%\n 17%%\n'
EOF
cat > "$WORK/bin/mountpoint" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
chmod +x "$WORK/bin/"*

run() {
  : > "$WORK/aws.log"
  FAKE_DIR="$WORK" PATH="$WORK/bin:$PATH" STATE_DIR="$WORK/state" MEMINFO="$WORK/meminfo" NOW="$1" AWS_REGION=ap-northeast-2 \
    bash "$SCRIPT" >/dev/null 2>"$WORK/err"
}
metric() { grep -o "MetricName=$1,[^ ]*" "$WORK/aws.log" | head -1 | sed -E "s/.*Value=([0-9]+).*/\1/" || true; }
pass=0; fail=0
ok()  { echo "  ✓ $*"; pass=$((pass + 1)); }
bad() { echo "  ✗ $*"; fail=$((fail + 1)); }
expect() { # 이름 기대값 설명
  local got; got="$(metric "$1")"
  [ "$got" = "$2" ] && ok "$3 ($1=$got)" || bad "$3 — $1 기대 $2, 실제 '${got}' / err: $(cat "$WORK/err")"
}

echo "1. 처음 실행 — 기준만"
printf 'aaa 2 /shadowfit-backend\nbbb 0 /shadowfit-ai\n' > "$WORK/containers"
printf 'Memory cgroup out of memory: Killed process 1 (java)\n' > "$WORK/kernel"
run 1000
expect ContainerRestarts 0 "예전 재시작은 세지 않는다"
expect OomKills 0 "예전 OOM 은 세지 않는다"
expect DiskUsedPercent 17 "디스크 지표"

expect AiWorkerRestarts 0 "처음은 기준만"

echo "2. 같은 컨테이너가 2 → 5"
printf 'aaa 5 /shadowfit-backend\nbbb 0 /shadowfit-ai\n' > "$WORK/containers"
: > "$WORK/kernel"
run 1300
expect ContainerRestarts 3 "증가분만"
grep -q "shadowfit-backend+3" "$WORK/err" && ok "어느 컨테이너인지 남긴다" || bad "컨테이너 이름이 로그에 없다: $(cat "$WORK/err")"
expect OomKills 0 "커널 기록 없음"

[ -z "$(metric AiWorkerRestarts)" ] && ok "로그를 못 읽으면 워커 지표만 빠진다" || bad "로그가 없는데 워커 재기동을 올렸다"

echo "12. AI 워커 재기동"
grep -qF "이 워커만 다시 띄운다" "$HERE/../../../ai-server/entrypoint.sh" && ok "entrypoint.sh 의 문구와 같다" || bad "entrypoint.sh 의 문구가 바뀌었다 — WORKER_LINE 도 고칠 것"
printf '%s\n' '[entrypoint] 워커 1 (pid=9) 종료 status=137 — 이 워커만 다시 띄운다 (60초 안 1/5번째). 다른 워커의 세션은 그대로다' \
  '[entrypoint] 워커 1 기동 pid=12 http=8001 grpc=8586' \
  '[entrypoint] 워커 2 (pid=10) 종료 status=1 — 이 워커만 다시 띄운다 (60초 안 1/5번째). 다른 워커의 세션은 그대로다' > "$WORK/ai_log"
run 1450
expect AiWorkerRestarts 2 "다시 띄운 줄만 센다"
grep -q -- "--since 1300 --until 1450" "$WORK/logs_args" && ok "지난 실행 뒤만 본다" || bad "창이 다르다: $(cat "$WORK/logs_args")"
: > "$WORK/ai_log"; run 1500
expect AiWorkerRestarts 0 "새 줄이 없으면 0"

echo "3. 배포로 새 ID(0) + 처음 보는 ID 가 이미 1"
printf 'ccc 0 /shadowfit-backend\nddd 1 /shadowfit-ai\n' > "$WORK/containers"
run 1600
expect ContainerRestarts 1 "새 ID 의 0 은 0, 이미 1 이면 1"

echo "4. 커널 OOM 줄 수"
printf '%s\n' \
  'Memory cgroup out of memory: Killed process 4242 (python) total-vm:1kB' \
  'oom-kill:constraint=CONSTRAINT_MEMCG,task=python' \
  'Out of memory: Killed process 77 (mysqld)' \
  'eth0: link up' > "$WORK/kernel"
run 1900
expect OomKills 2 "Killed process 줄만 센다"

echo "5. docker 실패"
touch "$WORK/docker_fail"
: > "$WORK/kernel"
run 2200
[ -z "$(metric ContainerRestarts)" ] && ok "재시작 지표만 빠진다" || bad "docker 가 실패했는데 재시작 지표를 올렸다"
expect DiskUsedPercent 17 "디스크는 올린다"
expect OomKills 0 "OOM 은 올린다"
rm -f "$WORK/docker_fail"

echo "6. 컨테이너가 하나도 없음"
: > "$WORK/containers"
run 2500
expect ContainerRestarts 0 "빈 목록이면 0"

echo "7. 느린 쿼리"
rm -f "$WORK/state/slow-queries.state"
echo 4 > "$WORK/slow"; run 2800
expect SlowQueries 0 "처음은 기준만"
echo 9 > "$WORK/slow"; run 3100
expect SlowQueries 5 "늘어난 만큼"
echo 2 > "$WORK/slow"; run 3400
expect SlowQueries 2 "MySQL 이 다시 떠 줄었으면 지금 값"
rm -f "$WORK/slow"; run 3700
[ -z "$(metric SlowQueries)" ] && ok "못 읽으면 느린 쿼리 지표만 빠진다" || bad "못 읽었는데 SlowQueries 를 올렸다"
expect DiskUsedPercent 17 "다른 지표는 올린다"

echo "8. 덤프 복원 확인 시각"
[ -z "$(metric RestoreVerifiedAgeDays)" ] && ok "기록이 없으면 지표만 빠진다" || bad "기록이 없는데 올렸다"
echo 4000 > "$WORK/state/restore-verified.at"
run $((4000 + 8 * 86400 - 1)); expect RestoreVerifiedAgeDays 7 "8일 되기 1초 전은 7"
run $((4000 + 8 * 86400));     expect RestoreVerifiedAgeDays 8 "8일이면 8"
[ -z "$(metric OsPatchedAgeDays)" ] && ok "OS 패치 기록이 없으면 지표만 빠진다" || bad "OS 패치 기록이 없는데 올렸다"
echo 4000 > "$WORK/state/os-patched.at"
run $((4000 + 15 * 86400 - 1)); expect OsPatchedAgeDays 14 "15일 되기 1초 전은 14"
run $((4000 + 15 * 86400));     expect OsPatchedAgeDays 15 "15일이면 15"

echo "9. 메모리"
[ -z "$(metric MemAvailableMiB)" ] && [ -z "$(metric SwapUsedMiB)" ] && ok "못 읽으면 메모리 지표만 빠진다" || bad "meminfo 가 없는데 올렸다"
printf 'MemTotal: 4000000 kB\nMemFree: 102400 kB\nMemAvailable: 819200 kB\nSwapCached: 1 kB\nSwapTotal: 0 kB\nSwapFree: 0 kB\n' > "$WORK/meminfo"
run 800000
expect MemAvailableMiB 800 "MemFree 가 아니라 MemAvailable"
expect SwapUsedMiB 0 "스왑이 없으면 0"
printf 'MemAvailable: 819200 kB\nSwapTotal: 1048576 kB\nSwapFree: 786432 kB\n' > "$WORK/meminfo"
run 800300
expect SwapUsedMiB 256 "전체 - 남은 것"
printf 'SwapTotal: 0 kB\nSwapFree: 0 kB\n' > "$WORK/meminfo"
run 800600
[ -z "$(metric MemAvailableMiB)" ] && ok "항목이 빠지면 0 으로 올리지 않는다" || bad "MemAvailable 이 없는데 올렸다"
expect DiskUsedPercent 17 "다른 지표는 올린다"

echo "10. 전송 실패 — 그 5분의 사건을 다음 실행이 다시 센다"
printf 'ccc 1 /shadowfit-ai\n' > "$WORK/containers"; echo 10 > "$WORK/slow"; : > "$WORK/kernel"
run 800900
printf 'ccc 3 /shadowfit-ai\n' > "$WORK/containers"; echo 14 > "$WORK/slow"
since="$(cat "$WORK/state/oom-since.state")"
touch "$WORK/aws_fail"
if run 801200; then bad "전송이 실패했는데 성공으로 끝났다"; else ok "전송 실패면 종료 코드가 0 이 아니다"; fi
[ "$(cat "$WORK/state/oom-since.state")" = "$since" ] && ok "OOM 을 셀 시작 시각을 옮기지 않는다" || bad "OOM 기준 시각이 넘어갔다"
rm -f "$WORK/aws_fail"; run 801500
expect ContainerRestarts 2 "재시작 2번이 살아남는다"
expect SlowQueries 4 "느린 쿼리 4건이 살아남는다"
run 801800
expect ContainerRestarts 0 "두 번 세지는 않는다"

echo "11. MySQL 내부 상태"
[ -z "$(metric DbOldestTrxSeconds)" ] && [ -z "$(metric DbConnectionsPercent)" ] && ok "못 읽으면 DB 지표만 빠진다" || bad "못 읽었는데 올렸다"
printf 'conn\t18\t151\nlock_deadlocks\t3\nlock_timeouts\t7\nend\n' > "$WORK/db"; run 802100
expect DbOldestTrxSeconds 0 "열린 트랜잭션이 없으면 0"
expect DbConnectionsPercent 11 "18 / 151"
expect DbLockTimeouts 0 "처음은 기준만"
printf 'conn\t18\t151\nlock_deadlocks\t5\nlock_timeouts\t8\ntrx\t754\t42\tshadowfit\tSleep\nend\n' > "$WORK/db"; run 802400
expect DbOldestTrxSeconds 754 "가장 오래된 트랜잭션"
grep -q "접속 42 사용자 shadowfit 상태 Sleep" "$WORK/err" && ok "끊을 접속 번호를 남긴다" || bad "접속 번호가 로그에 없다: $(cat "$WORK/err")"
expect DbLockTimeouts 1 "늘어난 만큼"
expect DbDeadlocks 2 "늘어난 만큼"
printf 'conn\t18\t151\nlock_deadlocks\t5\n' > "$WORK/db"; run 802700
[ -z "$(metric DbOldestTrxSeconds)" ] && ok "중간에 끊긴 결과를 «트랜잭션 없음» 으로 읽지 않는다" || bad "중간에 끊겼는데 올렸다"
expect DiskUsedPercent 17 "다른 지표는 올린다"

echo
echo "통과 $pass, 실패 $fail"
[ "$fail" -eq 0 ]
