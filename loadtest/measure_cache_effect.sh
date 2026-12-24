#!/usr/bin/env bash
# 캐시 효과 rig — Caffeine 켬(ON) / 끔(OFF, spring.cache.type=none) 을 같은 부하(k6/cache_effect.js)로 번갈아 잰다.
#
# 재는 것 (판마다):
#   ① k6 지연 — 피드백 템플릿 GET · 세션 시작 POST · 기준 좌표 요약 GET(관리자) 의 p50/p95/p99
#   ② DB 쿼리 수 — performance_schema 다이제스트를 판 직전에 비우고 직후에 읽는다. 캐시 셋이 읽는 테이블별로 센다
#      (exercises · exercise_references · exercise_feedback_templates). 세션 시작이 커밋 뒤 @Async 로 읽는 기준 좌표는
#      HTTP 지연에 안 잡히고 여기서만 보인다
#   ③ 캐시 히트 — ON 판만 /actuator/prometheus 의 cache_gets_total 전후
#
# 로컬 전용이다. 측정 전용 MySQL 을 따로 띄우고(README «다시 돌리는 법»), dev 컨테이너와 포트가 겹치지 않게 전부 옮긴다.
#   OUT=loadtest/results/cache-effect-<날짜> bash loadtest/measure_cache_effect.sh
#
# 두 팔이 같은 조건이 되도록 rig 이 두 팔 모두에 거는 것:
#   · AUTH_RATE_LIMIT_ENABLED=false — 판마다 계정 310개를 로그인한다(인증 레이트리밋 IP당 60초 60건에 걸린다).
#     측정 대상 요청은 이 필터를 안 지나므로 판정에는 영향이 없다
#   · 판 사이에 남은 IN_PROGRESS 세션을 SQL 로 FAILED 처리 — AI 가 없어 종료가 안 끝나므로(k6 주석) 계정을 다시 쓰려면 필요
#
# ⚠️ Claude 선택(사용자 미확정, 2026-12-17) — 아래는 근거 있는 결정이 아니라 이 rig 을 처음 만들며 고른 값이다.
#   · 블록 순서 ABBA 3회(ON OFF OFF ON ON OFF) — 시간에 따라 박스 상태가 변해도 두 팔에 고르게 퍼지게
#   · 판마다 백엔드 재기동 + 20초 워밍업 판(버림) — JIT·커넥션 풀 데우기. ON 팔은 워밍업이 캐시도 채운다(TTL 1h 라
#     운영의 정상 상태가 «채워진 캐시» 라는 가정). 빈 캐시 직후 구간은 따로 재지 않는다
#   · 판 끝 5초 꼬리 — @Async 기준 좌표 조회가 다이제스트에 다 잡히도록 기다리는 값(실측으로 고른 값 아님)
#   · 백엔드 힙 -Xmx1g — dev compose 의 2048m 한도 × 75% 와 다르다. C 드라이브·메모리 여유를 보고 줄였다
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT=${OUT:-$ROOT/loadtest/results/cache-effect-$(date +%F)}
JAR=${JAR:-$ROOT/backend/build/libs/backend-0.0.1-SNAPSHOT.jar}
JAVA=${JAVA:-"/c/Program Files/Java/jdk-21/bin/java"}
PORT=${PORT:-18080}
MGMT_PORT=${MGMT_PORT:-18090}   # 액추에이터는 관리 포트에만 있다(application.yml management.server.port)
GRPC_PORT=${GRPC_PORT:-16565}   # dev 컨테이너가 8080·9090·6565 를 쥐고 있어 전부 옮긴다
DB_CONTAINER=${DB_CONTAINER:-cachefx-mysql}
DB_PORT=${DB_PORT:-3407}
DB_ROOT_PW=${DB_ROOT_PW:-cachefx-root}
BLOCKS=${BLOCKS:-"ON OFF OFF ON ON OFF"}
K6=${K6:-k6}
mkdir -p "$OUT"
BASE=http://127.0.0.1:$PORT
MGMT=http://127.0.0.1:$MGMT_PORT
JS=$ROOT/loadtest/k6/cache_effect.js

sql() { docker exec "$DB_CONTAINER" mysql -uroot -p"$DB_ROOT_PW" -N shadowfit -e "$1" 2>/dev/null; }

boot() {   # $1 = ON|OFF, $2 = 로그 이름
  local extra=()
  [ "$1" = OFF ] && extra+=(--spring.cache.type=none)
  INTERNAL_API_TOKEN=cachefx-local JWT_SECRET=dev-only-insecure-jwt-secret-never-use-in-prod-0000 \
  DB_PASSWORD=cachefx-pw AI_SERVER_HOST=127.0.0.1 AI_SERVER_GRPC_PORT=1 AUTH_RATE_LIMIT_ENABLED=false \
  "$JAVA" -Xmx1g -jar "$JAR" --spring.profiles.active=dev \
    --server.port=$PORT --management.server.port=$MGMT_PORT --spring.grpc.server.port=$GRPC_PORT \
    --spring.datasource.url="jdbc:mysql://127.0.0.1:$DB_PORT/shadowfit?serverTimezone=Asia/Seoul&characterEncoding=UTF-8" \
    --spring.datasource.username=cachefx --spring.datasource.password=cachefx-pw \
    --logging.level.root=WARN --logging.level.org.hibernate.SQL=OFF \
    "${extra[@]}" > "$OUT/boot-$2.log" 2>&1 &
  PID=$!
  for _ in $(seq 1 90); do
    curl -s -m 2 "$MGMT/actuator/health" | grep -q '"UP"' && return 0
    sleep 2
  done
  echo "🔴 기동 실패 — $OUT/boot-$2.log"; kill $PID 2>/dev/null; return 1
}
stop() { kill $PID 2>/dev/null; wait $PID 2>/dev/null; }

close_sessions() {  # AI 없이 남은 세션을 닫는다 — 다음 판이 같은 계정으로 시작할 수 있게
  sql "UPDATE exercise_sessions SET status='FAILED', end_time=COALESCE(end_time, NOW()) WHERE status='IN_PROGRESS'"
}

digest_counts() {  # 캐시 셋이 읽는 테이블별 SELECT 수 · 전체 SELECT 수 · 전체 문장 수
  sql "SELECT
     SUM(IF(DIGEST_TEXT LIKE 'SELECT%' AND DIGEST_TEXT LIKE '%FROM \`exercises\`%', COUNT_STAR, 0)),
     SUM(IF(DIGEST_TEXT LIKE 'SELECT%' AND DIGEST_TEXT LIKE '%\`exercise_references\`%', COUNT_STAR, 0)),
     SUM(IF(DIGEST_TEXT LIKE 'SELECT%' AND DIGEST_TEXT LIKE '%\`exercise_feedback_templates\`%', COUNT_STAR, 0)),
     SUM(IF(DIGEST_TEXT LIKE 'SELECT%', COUNT_STAR, 0)),
     SUM(COUNT_STAR)
   FROM performance_schema.events_statements_summary_by_digest WHERE SCHEMA_NAME='shadowfit'"
}

cache_gets() {
  curl -s "$MGMT/actuator/prometheus" | grep '^cache_gets_total' \
    | sed -E 's/.*cache="([^"]+)".*result="([^"]+)".*\} ([0-9.]+)/\1.\2=\3/' | tr '\n' ' '
}

# ── 준비: 계정 310개 + 관리자 1개를 한 번 만든다 ──
if [ "$(sql "SELECT COUNT(*) FROM users WHERE email LIKE 'k6cache%@loadtest.local'")" -lt 311 ]; then
  echo "== 계정 준비"
  boot ON prepare || exit 1
  BASE=$BASE MODE=prepare "$K6" run -q "$JS" > "$OUT/k6-prepare.txt" 2>&1 || { echo "🔴 준비 실패 — $OUT/k6-prepare.txt"; stop; exit 1; }
  sql "UPDATE users SET role='ADMIN' WHERE email='k6cacheadmin@loadtest.local'"
  stop
fi

printf "arm\tblock\ttpl_p50\ttpl_p95\ttpl_p99\tstart_p50\tstart_p95\tstart_p99\tref_p50\tref_p95\tref_p99\titerations\tfailed\tq_exercises\tq_references\tq_templates\tq_select\tq_all\n" > "$OUT/cells.tsv"
b=0
for arm in $BLOCKS; do
  b=$((b+1))
  echo "== 블록 $b ($arm)"
  close_sessions
  boot "$arm" "$arm-$b" || exit 1
  ARM=warm BLOCK=$b DUR=20s "$K6" run -q "$JS" > "$OUT/k6-warm-$b.txt" 2>&1   # 버림
  close_sessions
  sql "TRUNCATE performance_schema.events_statements_summary_by_digest"
  g0=$(cache_gets)
  ARM=$arm BLOCK=$b "$K6" run -q "$JS" > "$OUT/k6-$arm-$b.txt" 2>&1
  sleep 5
  q=$(digest_counts)
  g1=$(cache_gets)
  # 어느 문장이 몇 번 돌았나 — 캐시가 «안 걸린» 길도 여기서 보인다(테이블별 합계만으로는 출처를 모른다)
  sql "SELECT COUNT_STAR, LEFT(DIGEST_TEXT, 160) FROM performance_schema.events_statements_summary_by_digest
       WHERE SCHEMA_NAME='shadowfit' ORDER BY COUNT_STAR DESC LIMIT 25" > "$OUT/digests-$arm-$b.tsv"
  row=$(grep '^ROW' "$OUT/k6-$arm-$b.txt" | cut -f2-)
  printf "%s\t%s\n" "$row" "$q" >> "$OUT/cells.tsv"
  printf "%s\t%s\tbefore\t%s\n%s\t%s\tafter\t%s\n" "$arm" "$b" "$g0" "$arm" "$b" "$g1" >> "$OUT/cache-gets.txt"
  echo "   $row | 쿼리 $q"
  stop
done
close_sessions
echo "끝 — $OUT/cells.tsv"
