#!/usr/bin/env bash
# AI 워커 부하-중 자발적 장애 빈도 — 부하기 쪽(계정 준비 + 세션 시작/종료 루프).
# 설계: docs/decisions/ai-worker-load-soak-experiment.md
#
# 🔴 세션 시작(POST /exercises/sessions)만 반복한다 — 프레임 스트리밍(POST /pose)은 안 한다
#    (§4-1, 2026-08-28 사용자 확정). AI 채널 풀에 목표 동접만큼 "빈 세션"을 유지하는 것이지
#    실제 MediaPipe 추론 부하를 거는 게 아니다. "장애 0회"가 나와도 그건 이 좁은 조건의 결론이다.
#
# 대상 박스의 컨테이너 상태(RestartCount·OOMKilled 등)는 이 스크립트가 아니라
# measure_ai_worker_load_soak_monitor.sh 가 대상 박스에서 따로 걷는다.
set -uo pipefail

BASE=${BASE:?BASE(대상 URL) 필요 — 예: http://<대상-사설IP>:8080}
ACCOUNTS=${ACCOUNTS:-203}            # 동접 배수 3배 목표(202.5 → 반올림). §5
HOLD_SEC=${HOLD_SEC:-900}            # 세션 유지 시간 — load-test-strategy.md §4.2 앵커(15분)
DURATION_SEC=${DURATION_SEC:-10800}  # 3시간 기본(2~4시간 범위의 중간값, §5)
PASSWORD=${K6_PASSWORD:-'AiSoak!2026'}
PREFERRED_URL=${PREFERRED_URL:-https://www.youtube.com/watch?v=aisoakrig}
PREP_SLEEP=${PREP_SLEEP:-2.5}        # 가입·로그인 IP당 60초 60건 상한 — 분당 48건으로 유지
EXERCISE_ID=${EXERCISE_ID:-1}
PREFIX=${ACCOUNT_PREFIX:-aisoak}
OUT=${OUT:-loadtest/results/ai-worker-load-soak-$(date +%F)}

mkdir -p "$OUT/workers" || exit 1

echo "# AI 워커 부하-중 장애 빈도 — $(date -u +%FT%TZ)"
echo "대상: $BASE"
echo "계정 목표: $ACCOUNTS · hold=${HOLD_SEC}s · duration=${DURATION_SEC}s"
echo

# ── 계정 준비 ────────────────────────────────────────────────────────────
# measure_http_write_p99.sh [1-b] 블록과 같은 절차: signup → login → onboarding(preferredUrl).
EMAILS="$OUT/emails.txt"; TOKENS="$OUT/tokens.txt"
: > "$EMAILS"; : > "$TOKENS"
echo "## 계정 준비 ($ACCOUNTS 개, ${PREP_SLEEP}s 간격 — 레이트리밋 60/60s 보호)"
for i in $(seq 1 "$ACCOUNTS"); do
  # 🔴 간격은 반복 **머리**에서 둔다 — 성공이든 실패든 매 계정 사이에 한 번씩(#689 댓글).
  #    예전엔 꼬리(성공 경로 끝)에 있어서 실패 경로의 `continue` 가 이걸 건너뛰었다. 그래서 한 번
  #    실패가 나면 남은 계정이 **간격 없이** 레이트리밋에 부딪혀 전부 실패했다 —
  #    2026-09-08 판 2 에서 203건이 1초 만에 소진됐다(emails.txt 전부 같은 `date +%s`).
  #    실패한 시도도 signup·login 두 요청을 이미 썼으므로 레이트리밋 예산은 똑같이 먹는다.
  [ "$i" -eq 1 ] || sleep "$PREP_SLEEP"
  email="${PREFIX}${i}_$(date +%s)@test.local"
  curl -s -o /dev/null -m 30 -X POST "$BASE/member/signup" -H 'Content-Type: application/json' \
    -d "{\"username\":\"${PREFIX}${i}\",\"email\":\"$email\",\"password\":\"$PASSWORD\",\"sex\":\"MALE\",\"birthDate\":\"2000-01-01\",\"role\":\"USER\"}"
  tok=$(curl -s -m 30 -X POST "$BASE/member/login" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$email\",\"password\":\"$PASSWORD\"}" \
    | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p')
  if [ -z "$tok" ]; then
    echo "  🔴 $email 로그인 실패 — 워커 풀에서 뺀다(429면 PREP_SLEEP을 올릴 것)"
    continue
  fi
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 30 -X PATCH "$BASE/member/onboarding/$email" \
    -H 'Content-Type: application/json' -H "Authorization: Bearer $tok" \
    -d "{\"preferredUrl\":\"$PREFERRED_URL\"}")
  if [ "$code" != "200" ]; then
    echo "  🔴 $email 온보딩 실패($code) — 워커 풀에서 뺀다"
    continue
  fi
  echo "$email" >> "$EMAILS"
  echo "$tok" >> "$TOKENS"
done
N_READY=$(wc -l < "$TOKENS" | tr -d '[:space:]')
echo "  ✅ 계정 $N_READY / $ACCOUNTS 준비됨"
[ "$N_READY" -ge 1 ] || { echo "🔴 준비된 계정이 0개 — 중단"; exit 1; }

# ── 토큰 수명 게이트 (#689) ───────────────────────────────────────────────
# 워커는 세션을 시작하기 전에 «이 세션이 끝날 때(HOLD_SEC 뒤)까지 토큰이 버티는가» 를 보고,
# 못 버티면 재로그인한다(아래 refresh_token). 예전에는 준비 때 받은 토큰을 판 내내 썼고,
# access TTL(기본 1800초)이 지나면 워커 전부가 401 → START_FAIL 만 찍어 **부하가 사라졌는데
# 판정 채널은 «장애 0회»** 를 찍었다. 그 뒤 «시작 전에 중단» 게이트로 막았고(TTL 을 라운드 한정으로
# 올리는 우회, 09-08 결정 ㉡), 이번에 rig 자체가 재발급한다(㉠).
#
# 재발급도 인증 경로라 IP 레이트리밋(60회/60초, #687)을 먹는다. 그래서 워커들이 파일 잠금으로
# 한 줄로 서서 REFRESH_GAP 초 간격을 지킨다(refresh_token). 게이트는 이제 두 가지를 본다:
#   ① TTL > HOLD_SEC + REFRESH_MARGIN — 새 토큰 하나로 세션 하나를 끝까지 못 덮으면 재발급해도 소용없다
#   ② 필요한 재발급 속도 ≤ 1 / REFRESH_GAP — 모자라면 워커가 줄 서다 세션을 못 연다
REFRESH_GAP=${REFRESH_GAP:-1.5}          # 재발급 사이 최소 간격(초). 1.5 → 분당 40건, 상한 60의 2/3
REFRESH_MARGIN=${REFRESH_MARGIN:-120}    # 세션 종료 요청(PATCH /end)이 토큰 만료와 겹치지 않게 두는 여유
b64url_decode() {
  local s="$1"
  while [ $(( ${#s} % 4 )) -ne 0 ]; do s="${s}="; done
  echo "$s" | tr '_-' '/+' | base64 -d 2>/dev/null
}
# 🔴 콜론 뒤 공백을 허용한다 — 발급기가 바뀌어 `"exp": 123` 으로 나오면 파싱이 조용히
#    실패하고, 게이트가 «토큰이 짧다» 가 아니라 «못 읽었다» 로 엉뚱하게 막는다(로컬 검증에서 잡음).
jwt_claim() { # <token> <claim> → 정수 또는 빈 문자열
  b64url_decode "$(echo "$1" | cut -d. -f2)" | grep -oE "\"$2\"[[:space:]]*:[[:space:]]*[0-9]+" | grep -oE '[0-9]+$'
}
TOK1=$(head -1 "$TOKENS")
TOK_EXP=$(jwt_claim "$TOK1" exp); TOK_IAT=$(jwt_claim "$TOK1" iat)
if [ -z "$TOK_EXP" ] || [ -z "$TOK_IAT" ]; then
  echo "🔴 토큰의 exp/iat 를 못 읽었다 — 재발급 주기를 정할 수 없다(#689). base64/JWT 형식을 확인할 것"; exit 1
fi
TOK_TTL=$(( TOK_EXP - TOK_IAT ))
USABLE=$(( TOK_TTL - HOLD_SEC - REFRESH_MARGIN ))   # 토큰 하나로 «새 세션을 시작해도 되는» 구간
echo "  토큰 TTL ${TOK_TTL}s · 세션 ${HOLD_SEC}s · 여유 ${REFRESH_MARGIN}s → 재발급 없이 세션을 열 수 있는 구간 ${USABLE}s"
if [ "$USABLE" -le 0 ]; then
  cat <<GATE
🔴 토큰 하나가 세션 하나를 못 덮는다 — 중단한다 (#689)
   TTL ${TOK_TTL}s ≤ HOLD_SEC ${HOLD_SEC}s + REFRESH_MARGIN ${REFRESH_MARGIN}s
   처방: HOLD_SEC 을 줄이거나, 대상 박스 .env 의 JWT_EXPIRATION_TIME 을 올린다.
GATE
  exit 1
fi
# 워커 N 개가 USABLE 초마다 한 번씩 재발급 → 필요한 속도 N/USABLE 회/초. 줄의 처리 속도는 1/REFRESH_GAP.
# 워커들은 세션을 거의 같이 열고 닫으므로 재발급도 한꺼번에 몰린다. 줄 전체(N × GAP)가 세션 하나(HOLD_SEC)
# 안에 빠져야 마지막 워커도 세션을 쥔 채로 새 토큰을 받는다 — 평균 속도만 보면 이 경우를 놓친다.
NEED_OK=$(awk -v n="$N_READY" -v u="$USABLE" -v g="$REFRESH_GAP" -v h="$HOLD_SEC" -v m="$REFRESH_MARGIN" \
  'BEGIN { print (n / u <= 1 / g && n * g < h - m) ? 1 : 0 }')
echo "  재발급 필요 $(awk -v n="$N_READY" -v u="$USABLE" 'BEGIN { printf "%.1f", n * 60 / u }')회/분 ≤ 줄 처리 $(awk -v g="$REFRESH_GAP" 'BEGIN { printf "%.1f", 60 / g }')회/분 ?"
if [ "$NEED_OK" != 1 ]; then
  cat <<GATE
🔴 재발급 줄이 워커 수를 못 따라간다 — 중단한다 (#689)
   워커 ${N_READY} 개가 ${USABLE}s 마다 한 번씩 재발급해야 하는데 줄은 ${REFRESH_GAP}s 에 하나다.
   또는 한꺼번에 몰린 줄(${N_READY} × ${REFRESH_GAP}s)이 세션 하나(${HOLD_SEC}s − 여유 ${REFRESH_MARGIN}s) 안에 안 빠진다.
   그대로 돌리면 워커가 줄에서 기다리느라 세션을 못 열어 동접이 목표보다 낮아진다 — 틀린 결과다.
   처방: ACCOUNTS 를 줄이거나 JWT_EXPIRATION_TIME 을 올린다(REFRESH_GAP 을 낮추면 레이트리밋에 걸린다).
GATE
  exit 1
fi
command -v flock >/dev/null || { echo "🔴 flock 이 없다 — 재발급 줄을 만들 수 없다(util-linux)"; exit 1; }
REFRESH_LOCK="$OUT/.refresh.lock"; REFRESH_LAST="$OUT/.refresh.last"
: > "$REFRESH_LOCK"; echo 0 > "$REFRESH_LAST"

# 준비의 마지막 로그인과 워커 루프의 첫 요청이 같은 레이트리밋 창에 들지 않게 비운다.
echo "  창 비우기 60초"
sleep 60

# ── 워커 루프 ────────────────────────────────────────────────────────────
# 고정 크기 워커 풀 — 각 워커가 세션 하나를 끝내야 다음을 시작하므로, 동접이 자동으로
# 계정 수(N_READY) 근처로 유지된다(정교한 레이트 제어 불필요, §4 결정 로그).
DEADLINE=$(( $(date +%s) + DURATION_SEC ))
echo "## 부하 시작 — 워커 $N_READY 개, 종료 예정 epoch=$DEADLINE"

# 재로그인으로 새 access token 을 받는다. 워커 전체가 flock 으로 한 줄로 서서 REFRESH_GAP 간격을 지킨다.
# 성공하면 새 토큰을 stdout 으로, 실패하면 아무것도 안 낸다(호출자가 기존 토큰으로 버틸지 정한다).
refresh_token() { # <email>
  (
    flock 9
    last=$(cat "$REFRESH_LAST")
    wait_s=$(awk -v l="$last" -v g="$REFRESH_GAP" -v n="$(date +%s.%N)" 'BEGIN { w = l + g - n; print (w > 0) ? w : 0 }')
    sleep "$wait_s"
    date +%s.%N > "$REFRESH_LAST"
    curl -s -m 30 -X POST "$BASE/member/login" -H 'Content-Type: application/json' \
      -d "{\"email\":\"$1\",\"password\":\"$PASSWORD\"}" \
      | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p'
  ) 9>>"$REFRESH_LOCK"
}

worker() {
  local idx=$1 tok=$2 email=$3 log="$OUT/workers/w${idx}.log"
  : > "$log"
  local started=0 ended=0 failed=0 refreshed=0 exp new
  exp=$(jwt_claim "$tok" exp)
  while [ "$(date +%s)" -lt "$DEADLINE" ]; do
    # 토큰이 이미(거의) 만료면 세션을 열 수도 없다 — 먼저 재발급. 정상 흐름에서는 아래 «세션을 쥔 동안» 에서
    # 미리 갈아 두므로 여기 오는 것은 재발급이 연달아 실패했을 때뿐이다.
    if [ "$(( $(date +%s) + 30 ))" -ge "${exp:-0}" ]; then
      new=$(refresh_token "$email")
      if [ -z "$new" ]; then
        echo "$(date +%s) REFRESH_FAIL (만료 상태)" >> "$log"
        sleep 5
        continue
      fi
      tok=$new; exp=$(jwt_claim "$tok" exp); refreshed=$((refreshed+1))
      echo "$(date +%s) REFRESH exp=$exp (만료 상태에서)" >> "$log"
    fi
    resp=$(curl -s -m 15 -X POST "$BASE/exercises/sessions" \
      -H "Authorization: Bearer $tok" -H 'Content-Type: application/json' \
      -d "{\"exerciseId\":$EXERCISE_ID}")
    sid=$(echo "$resp" | grep -oE '"sessionId":[0-9]+' | grep -oE '[0-9]+')
    if [ -z "$sid" ]; then
      failed=$((failed+1))
      echo "$(date +%s) START_FAIL resp=$resp" >> "$log"
      sleep 5
      continue
    fi
    started=$((started+1))
    echo "$(date +%s) START sid=$sid" >> "$log"

    now=$(date +%s)
    remain=$(( DEADLINE - now ))
    sleep_for=$HOLD_SEC
    [ "$remain" -lt "$sleep_for" ] && sleep_for=$remain
    [ "$sleep_for" -lt 0 ] && sleep_for=0
    end_at=$(( now + sleep_for ))

    # 세션을 쥔 채 기다리는 동안 재발급한다(#689) — 종료 요청(end_at)까지 토큰이 못 버티면.
    # 세션 **시작 전**에 갈면 안 된다: 워커들이 거의 같은 시각에 세션을 열고 닫으므로 다 같이 줄을 서고,
    # 줄 끝의 워커는 몇 분씩 세션을 못 열어 동접(이 rig 이 재는 조건 자체)이 떨어진다.
    # 지금은 줄을 서는 동안에도 세션은 열려 있다.
    if [ "$(( end_at + REFRESH_MARGIN ))" -ge "${exp:-0}" ]; then
      new=$(refresh_token "$email")
      if [ -n "$new" ]; then
        tok=$new; exp=$(jwt_claim "$tok" exp); refreshed=$((refreshed+1))
        echo "$(date +%s) REFRESH exp=$exp" >> "$log"
      else
        echo "$(date +%s) REFRESH_FAIL" >> "$log"
      fi
    fi
    wait_s=$(( end_at - $(date +%s) ))
    [ "$wait_s" -gt 0 ] && sleep "$wait_s"

    code=$(curl -s -o /dev/null -w '%{http_code}' -m 15 -X PATCH "$BASE/sessions/$sid/end" \
      -H "Authorization: Bearer $tok")
    ended=$((ended+1))
    echo "$(date +%s) END sid=$sid code=$code" >> "$log"
  done
  echo "$(date +%s) DONE started=$started ended=$ended failed=$failed refreshed=$refreshed" >> "$log"
}

mapfile -t POOL_TOKENS < "$TOKENS"
mapfile -t POOL_EMAILS < "$EMAILS"   # 준비 단계가 성공한 계정만 두 파일에 같은 순서로 적는다
idx=0
for tok in "${POOL_TOKENS[@]}"; do
  idx=$((idx+1))
  worker "$idx" "$tok" "${POOL_EMAILS[$((idx-1))]}" &
  sleep 0.05   # 203개가 같은 밀리초에 뭉치지 않게 하는 지터 — 「부하」가 아니라 기동 스팸 완화
done

echo "  워커 $idx 개 기동 (백그라운드) — nohup 으로 띄웠다면 SSH 를 끊어도 계속 산다"
wait
echo "## 완료 — $(date -u +%FT%TZ)"
echo "  워커별 로그: $OUT/workers/w*.log (started/ended/failed/refreshed 요약은 각 로그 마지막 줄)"
