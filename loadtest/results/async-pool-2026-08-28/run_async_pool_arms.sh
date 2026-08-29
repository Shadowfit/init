#!/usr/bin/env bash
# async-pool-backpressure-experiment.md 본 실험 — 팔 A(AI 정상) vs 팔 B(AI 정지), 3판씩 순서 반전.
#
# 🔴 큐 샘플러가 계획대로 못 만들어졌다 — executor_queued_tasks{name="applicationTaskExecutor"}가
# Micrometer에 전혀 안 잡힌다(실측, 아래 README §2-1). 그래서 이 스크립트는 대신 관측 가능한 것만 잰다:
#   - 서킷브레이커 상태 전이 (/actuator/circuitbreakers, 인증 필요)
#   - 세션 IN_PROGRESS → FAILED 전이 지연 (exercise_sessions 테이블 폴링)
set -uo pipefail

BASE=http://localhost:8080
MGMT=http://localhost:9090
TOKEN_FILE=/tmp/async_token.txt
OUT=$(cd "$(dirname "$0")" && pwd)
N_SESSIONS=${N_SESSIONS:-15}
POLL_INTERVAL=${POLL_INTERVAL:-0.5}
POLL_MAX=${POLL_MAX:-40}   # 0.5s * 40 = 20초 상한

TOKEN=$(cat "$TOKEN_FILE")
mapfile -t POOL_TOKENS < "$OUT/tokens.txt"
echo "  풀 계정 ${#POOL_TOKENS[@]}개 로드"

reset_pool_sessions() {
  # 이전 판이 남긴 세션을 CANCELLED로 되돌려 계정을 재사용 가능하게 만든다.
  # (실제 앱 API로 종료하는 대신 SQL 직접 갱신 — 로컬 실험 DB, 실사용자 데이터 아님)
  docker exec shadowfit-mysql mysql -uroot -p1234 shadowfit -e \
    "UPDATE exercise_sessions SET status='CANCELLED' WHERE member_id IN (SELECT id FROM users WHERE email LIKE 'asyncpool%') AND status='IN_PROGRESS';" 2>/dev/null
}

reset_check() {
  local cb
  cb=$(curl -s "$MGMT/actuator/circuitbreakers" -H "Authorization: Bearer $TOKEN")
  echo "  [리셋확인] circuitbreakers: $cb"
  echo "$cb" | grep -q '"state":"OPEN"' && { echo "  🔴 서킷이 OPEN인 채로 시작 — half-open 대기 필요"; return 1; }
  return 0
}

fire_burst() {
  local label=$1
  local n=$2
  local ids_file="$OUT/${label}_session_ids.txt"
  : > "$ids_file.raw"
  local npool=${#POOL_TOKENS[@]}
  for i in $(seq 0 $((n-1))); do
    local tok="${POOL_TOKENS[$((i % npool))]}"
    (curl -s -X POST "$BASE/exercises/sessions" \
      -H "Authorization: Bearer $tok" -H 'Content-Type: application/json' \
      -d '{"exerciseId":1}') >> "$ids_file.raw" &
  done
  wait
  grep -oE '"sessionId":[0-9]+' "$ids_file.raw" | grep -oE '[0-9]+' > "$ids_file"
  local err409
  err409=$(grep -c '"status":409' "$ids_file.raw")
  [ "$err409" -gt 0 ] && echo "  ⚠️ [$label] 409(이미 진행중) $err409건 — 풀 재사용 리셋이 덜 됐을 수 있다"
  rm -f "$ids_file.raw"
  echo "  [$label] 세션 $(wc -l < "$ids_file") 개 생성 (요청 $n)"
}

poll_status() {
  local label=$1
  local ids_file="$OUT/${label}_session_ids.txt"
  local ids
  ids=$(paste -sd, "$ids_file")
  [ -z "$ids" ] && { echo "  🔴 [$label] 세션 id 없음"; return; }

  local log="$OUT/${label}_poll.log"
  : > "$log"
  local t0
  t0=$(date +%s.%N 2>/dev/null || date +%s)
  for tick in $(seq 1 "$POLL_MAX"); do
    local now cbstate row
    now=$(date +%s.%N 2>/dev/null || date +%s)
    cbstate=$(curl -s "$MGMT/actuator/circuitbreakers" -H "Authorization: Bearer $TOKEN" | grep -oE '"state":"[A-Z_]+"' | sort | uniq -c | tr '\n' ' ')
    row=$(docker exec shadowfit-mysql mysql -uroot -p1234 shadowfit -N -e \
      "SELECT status, COUNT(*) FROM exercise_sessions WHERE id IN ($ids) GROUP BY status;" 2>/dev/null | tr '\n' ';')
    echo "t=$(awk -v a="$now" -v b="$t0" 'BEGIN{printf "%.1f", a-b}') cb[$cbstate] status[$row]" >> "$log"
    echo "$row" | grep -q "FAILED" && [ "$tick" -gt 4 ] && break
    sleep "$POLL_INTERVAL"
  done
  echo "  [$label] 폴링 로그 → $log"
}

echo "=== 준비 — 첫 빈 깨우기 확인 ==="
curl -s "$MGMT/actuator/metrics/executor.pool.core" -H "Authorization: Bearer $TOKEN"
echo

ARMS=${ARMS:-"A B B A A B"}   # 판1: A B · 판2: B A · 판3: A B
rep=0
for arm in $ARMS; do
  rep=$((rep+1))
  echo "=== 판 $rep — 팔 $arm ==="
  reset_pool_sessions
  reset_check || { echo "  대기 12초 후 재확인"; sleep 12; reset_check || echo "  🔴 여전히 OPEN, 계속 진행(기록에 남긴다)"; }

  if [ "$arm" = "B" ]; then
    echo "  docker pause shadowfit-ai"
    docker pause shadowfit-ai >/dev/null
  fi

  fire_burst "rep${rep}_${arm}" "$N_SESSIONS"
  poll_status "rep${rep}_${arm}"

  if [ "$arm" = "B" ]; then
    echo "  docker unpause shadowfit-ai"
    docker unpause shadowfit-ai >/dev/null
    sleep 3
  fi
  echo
done

echo "=== 완료 ==="
