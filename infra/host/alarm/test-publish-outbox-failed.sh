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
# 7. 가장 느린 주소: 처음은 기준만, 5번 미만·실시간 연결·파일 올리기는 뺀다. 8. AI 서킷만 센다.
# 9. 여유: 커넥션 대기, 큐 넘침·캐시·주간 리포트의 증가분(카운터가 나중에 생겨도 첫 사건을 센다), AI 활성 세션.
# 5. 관리자 할 일 게이지: 수준값과 증가분. 6. 요청·5xx 카운터: 처음은 0(기준), 그 뒤 증가분, 재기동으로 줄면 지금 값.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/publish-outbox-failed.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/bin"
# 가짜 docker: $WORK/value 의 값으로 지표 줄을 만들고, 뒤에 약 200KB 의 다른 지표를 붙인다.
cat > "$WORK/bin/docker" <<'EOF'
#!/usr/bin/env bash
case "$*" in
  "logs "*shadowfit-ai-nginx) echo "$*" >> "$FAKE_DIR/logs.args"; cat "$FAKE_DIR/nginx.err" >&2 2>/dev/null; cat "$FAKE_DIR/nginx" 2>/dev/null; exit ;;
esac
case "$*" in *shadowfit-ai*) cat "$FAKE_DIR/ai" 2>/dev/null; exit ;; esac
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

last() { tail -1 "$WORK/aws.log" | grep -o "MetricName=$1,Value=[0-9]*" | sed 's/.*=//' || true; }
want() { local got; got="$(last "$1")"; if [ "$got" = "$2" ]; then ok "$3 ($1=${got:-없음})"; else bad "$3 — $1 기대 '$2', 실제 '$got'"; fi; }

echo "5. 관리자 할 일"
run; want ModerationPending "" "게이지 없음 → 건너뜀"
gauges() { printf '%s\n' "shadowfit_moderation_pending{application=\"shadowfit\"} $1.0" \
  "shadowfit_moderation_oldest_pending_minutes{application=\"shadowfit\"} 750.0" \
  "shadowfit_reference_unfinished{application=\"shadowfit\"} $2.0" \
  "shadowfit_files_orphan{application=\"shadowfit\",store=\"feed_photo\"} 2.0" \
  "shadowfit_files_orphan{application=\"shadowfit\",store=\"reference_video\"} 1.0" > "$WORK/rules"; }
gauges 1 1; run
want ModerationPendingNew 1 "처음 1건"; want ModerationOldestMinutes 750 "가장 오래 기다린 분"; want OrphanFiles 3 "저장소 둘의 합"
gauges 3 1; run
want ModerationPendingNew 2 "1 → 3 = 2"; want ReferenceUnfinished 1 "그대로"; want ReferenceUnfinishedNew 0 "새 실패 없음"
gauges 0 0; run
want ModerationPendingNew 0 "처리되어 줄면 0"
want JudgementDrift "" "판정 게이지 없음(옛 백엔드) → 건너뜀"
drift() { printf '%s\n' "shadowfit_judgement_drift{application=\"shadowfit\",signal=\"zero_reps\"} $1.0" \
  "shadowfit_judgement_drift{application=\"shadowfit\",signal=\"reps\"} 1.0" >> "$WORK/rules"; }
gauges 0 0; drift 0; run
want JudgementDrift 1 "달라진 신호 하나"; want JudgementDriftNew 1 "새로 달라짐"
gauges 0 0; drift 1; run
want JudgementDrift 2 "신호 둘의 합"; want JudgementDriftNew 1 "하나 더 달라짐"
gauges 0 0; drift 1; run
want JudgementDriftNew 0 "그대로면 다시 알리지 않음"
want InquiryPending "" "문의 게이지 없음(옛 백엔드) → 건너뜀"; want InquiryOldestMinutes "" "문의 게이지 없음 → 건너뜀"
inquiries() { printf '%s\n' "shadowfit_inquiry_pending{application=\"shadowfit\"} $1.0" \
  "shadowfit_inquiry_oldest_pending_minutes{application=\"shadowfit\"} $2.0" > "$WORK/rules"; }
inquiries 1 3; run
want InquiryPendingNew 1 "처음 1건"; want InquiryOldestMinutes 3 "기다린 분"
inquiries 2 1500; run
want InquiryPendingNew 1 "답하기 전에 온 두 번째 문의도 센다"; want InquiryOldestMinutes 1500 "하루 넘게 기다림"
inquiries 0 0; run
want InquiryPendingNew 0 "답하면 0"; want InquiryOldestMinutes 0 "답하면 0"

echo "6. 요청 수와 5xx"
http() { printf '%s\n' "http_server_requests_seconds_count{method=\"GET\",status=\"200\",uri=\"/a\"} $1" \
  "http_server_requests_seconds_count{method=\"GET\",status=\"503\",uri=\"/a\"} $2" \
  "http_server_requests_seconds_count{method=\"GET\",status=\"404\",uri=\"/500\"} 1" \
  "http_server_requests_seconds_sum{method=\"GET\",status=\"500\",uri=\"/a\"} 99" > "$WORK/rules"; }
http 1.0E3 4; run; want Http5xx 0 "처음은 기준만"; want HttpRequests 0 "처음은 기준만"
http 1.02E3 7; run; want Http5xx 3 "4 → 7 = 3"; want HttpRequests 23 "지수 표기도 읽는다"
http 10 2; run; want Http5xx 2 "재기동으로 줄면 지금 값"
rm -f "$WORK/rules"

echo "7. 가장 느린 주소"
rm -f "$WORK"/app-*.last
uri() { # 메서드 주소 상태 횟수 합계초
  printf '%s\n' "http_server_requests_seconds_count{application=\"shadowfit\",method=\"$1\",status=\"$3\",uri=\"$2\"} $4" \
    "http_server_requests_seconds_sum{application=\"shadowfit\",method=\"$1\",status=\"$3\",uri=\"$2\"} $5"; }
R="/sessions/{sessionId}/reattach"
{ uri GET /a 200 100 1; uri POST "$R" 200 10 0.5; } > "$WORK/rules"; run; want SlowestUriMs "" "처음은 기준만"
{ uri GET /a 200 200 2; uri POST "$R" 200 13 9.5; uri POST "$R" 503 2 6; } > "$WORK/rules"; run
want SlowestUriMs 3000 "상태 코드를 합쳐 (9+6)초 / 5번"
grep -q "MetricName=SlowestUriMs,Value=3000,Unit=Milliseconds" "$WORK/aws.log" && ok "단위 ms" || bad "단위"
{ uri GET /a 200 300 3; uri POST "$R" 200 17 60; uri POST "$R" 503 2 6; } > "$WORK/rules"; run
want SlowestUriMs 10 "4번 불린 느린 주소는 세지 않는다"
{ uri GET /a 200 400 4; uri GET "/coaching/trainer/{userId}/stream" 200 9 9000; uri POST "/groups/{groupId}/shares" 201 9 90
  uri POST "/admin/exercises/{exerciseId}/reference-video" 200 9 90; } > "$WORK/rules"; run
want SlowestUriMs 10 "실시간 연결·파일 올리기는 뺀다"
{ uri GET /a 200 6 12; } > "$WORK/rules"; run; want SlowestUriMs 2000 "재기동으로 줄면 지금 값 전체"
run; want SlowestUriMs "" "그 사이 요청이 없으면 올리지 않는다"
cp "$WORK/bin/aws" "$WORK/aws.ok"; printf '#!/usr/bin/env bash\nexit 1\n' > "$WORK/bin/aws"
{ uri GET /a 200 16 42; } > "$WORK/rules"; run && bad "전송 실패인데 성공으로 끝났다" || true
cp "$WORK/aws.ok" "$WORK/bin/aws"; run; want SlowestUriMs 3000 "전송에 실패한 1분은 다음에 다시 센다"
rm -f "$WORK/rules"

echo "8. AI 서킷"
run; want CircuitOpen "" "서킷 게이지 없음 → 건너뜀"
breaker() { local s; for s in closed disabled forced_open half_open metrics_only open; do
  echo "resilience4j_circuitbreaker_state{name=\"$1\",state=\"$s\"} $([ "$s" = "$2" ] && echo 1.0 || echo 0.0)"; done; }
{ breaker aiServer-0 closed; breaker aiServer-1 closed; breaker expoPush open; } > "$WORK/rules"; run
want CircuitOpen 0 "푸시 서킷은 세지 않는다"
{ breaker aiServer-0 open; breaker aiServer-1 half_open; } > "$WORK/rules"; run; want CircuitOpen 2 "열림 + 시험 중"
rm -f "$WORK/rules"

echo "8-2. AI 가 늦게 답한 좌표 요청"
rm -f "$WORK/nginx" "$WORK"/app-AiSlowAt.last; run
want AiSlowRequests "" "로그를 못 읽으면 건너뜀"; want AiRateLimited "" "로그를 못 읽으면 건너뜀"; want OutboxFailed 0 "그래도 나머지는 올린다"
line() { echo "10.0.0.1 [30/Dec/2026:22:00:00 +0900] \"$1 HTTP/1.1\" $2 512 rt=$3 urt=$4 worker=\"0\" \"okhttp/4\""; }
F="POST /api/v1/pose/frames"
: > "$WORK/nginx"; run; want AiSlowRequests 0 "느린 줄이 없으면 0 을 올린다"
{ line "$F" 200 3.012 3.010; line "$F" 200 12.100 12.090; line "$F" 499 8.000 8.000; line "$F" 200 2.300 0.010; line "$F" 502 0.001 0.001
  line "$F" 401 0.001 0.001 | sed 's#okhttp/4#okhttp/4 urt=9#'; line "$F/x" 401 2.000 2.000
  line "$F" 499 1.100 -; line "POST /internal/analysis/extract-reference" 200 90.000 90.000; } > "$WORK/nginx"
: > "$WORK/logs.args"; t0="$(cat "$WORK/app-AiSlowAt.last")"; run
want AiSlowRequests 3 "AI 가 1초 넘게 걸린 좌표 요청만(통신이 느린 것·오류·영상 처리·User-Agent 에 적은 urt 는 뺀다)"
grep -q -- "--since $t0 --until $(cat "$WORK/app-AiSlowAt.last") " "$WORK/logs.args" && ok "직전 실행부터 지금까지" || bad "창: $(cat "$WORK/logs.args")"
printf '#!/usr/bin/env bash\nexit 1\n' > "$WORK/bin/aws"; t0="$(cat "$WORK/app-AiSlowAt.last")"; run && bad "전송 실패인데 성공으로 끝났다" || true
cp "$WORK/aws.ok" "$WORK/bin/aws"; [ "$(cat "$WORK/app-AiSlowAt.last")" = "$t0" ] && ok "전송에 실패하면 같은 구간을 다시 센다" || bad "창이 옮겨졌다"
echo 1000 > "$WORK/app-AiSlowAt.last"; : > "$WORK/logs.args"; run
read -r _ _ a _ b _ < "$WORK/logs.args"; [ $((b - a)) -eq 60 ] && ok "오래 멈췄으면 지난 1분만" || bad "창 $((b - a))초"
{ line "$F" 200 3.012 3.010; line "GET /a*1_limiting_requests" 404 0.001 0.001; } > "$WORK/nginx"
limit() { echo "2027/01/01 07:00:00 [$1] 30#30: *$2 $3, client: 203.0.113.7, server: , request: \"$4 HTTP/1.1\", host: \"ai\""; }
{ limit error 11 'limiting requests, excess: 200.100 by zone "ai_frames"' "$F"; limit error 12 'limiting connections by zone "ai_conns"' "$F"
  limit warn 13 'a client request body is buffered' "$F"; limit error 14 'open() failed' 'GET /[error] 1#1: *1 limiting requests'; } > "$WORK/nginx.err"
run; want AiRateLimited 2 "요청·연결 제한만(다른 오류와 주소에 적은 글자는 뺀다)"; want AiSlowRequests 1 "두 출력이 섞여도 느린 요청은 그대로"
rm -f "$WORK/nginx.err"; run; want AiRateLimited 0 "막힌 것이 없으면 0 을 올린다"
# 로그 형식이 바뀌면 조용히 0 이 된다 — nginx 설정에 이 스크립트가 읽는 칸이 있는지 본다
grep -q "urt=\$upstream_response_time" "$HERE/../../../nginx-ai/default.conf" && ok "nginx 로그에 urt 가 있다" || bad "nginx-ai/default.conf 의 로그 형식이 바뀌었다"
rm -f "$WORK/nginx"

echo "9. 여유"
rm -f "$WORK"/app-*.last; run
want DbPoolWaiting "" "게이지 없음 → 건너뜀"; want AsyncOverflow 0 "카운터가 아직 없으면 0"; want AiActiveSessions "" "AI 를 못 읽으면 건너뜀"
want OutboxFailed 0 "AI 를 못 읽어도 나머지는 올린다"
printf '%s\n' 'hikaricp_connections_pending{application="shadowfit",pool="HikariPool-1"} 4.0' \
  'shadowfit_async_caller_runs_total{application="shadowfit",name="applicationTaskExecutor"} 2.0' \
  'cache_gets_total{application="shadowfit",cache="exercises",result="hit"} 90.0' 'cache_gets_total{application="shadowfit",cache="feedbackTemplates",result="hit"} 5.0' \
  'cache_gets_total{application="shadowfit",cache="exercises",result="miss"} 7.0' \
  'shadowfit_report_weekly_llm_call_total{application="shadowfit",outcome="ok"} 3.0' 'shadowfit_report_weekly_llm_call_total{application="shadowfit",outcome="rejected"} 8.0' \
  'shadowfit_report_weekly_fallback_total{application="shadowfit",reason="no-record"} 40.0' 'shadowfit_report_weekly_fallback_total{application="shadowfit",reason="rejected"} 1.0' \
  'shadowfit_report_weekly_fallback_total{application="shadowfit",reason="number"} 1.0' > "$WORK/rules"
echo 6 > "$WORK/ai"; run
want DbPoolWaiting 4 "기다리는 요청"; want AsyncOverflow 2 "처음 일어난 것도 센다"; want CacheHits 95 "캐시를 모두 더한다"; want CacheMisses 7 "실패"
want WeeklyReportLlm 3 "성공한 것만"; want WeeklyReportFallback 2 "기록이 없던 주는 뺀다"; want AiActiveSessions 6 "AI 세션"
run; want CacheHits 0 "그대로면 0"; want DbPoolWaiting 4 "순간값은 그대로 올린다"
rm -f "$WORK/rules" "$WORK/ai"

echo
if [ "$fail" -eq 0 ]; then echo "통과 ($pass)"; else echo "실패 $fail 건"; exit 1; fi
