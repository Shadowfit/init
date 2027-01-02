#!/usr/bin/env bash
# 관리자 웹 브라우저 시험(#1462) — 시험 전용 MySQL 컨테이너와 백엔드를 띄우고 Playwright 를 돌린 뒤 지운다.
#   bash admin-web/e2e/run.sh                      한 번
#   bash admin-web/e2e/run.sh --repeat-each=20     간헐 실패 확인
# 전제: Docker, JDK 21(기본 java 가 낮으면 E2E_JAVA 로 경로를 준다), admin-web 에서 npm ci 와 npx playwright install chromium.
# 개발 스택(shadowfit-mysql · 8080)과 겹치지 않는 이름과 포트를 쓴다. 그쪽 데이터는 건드리지 않는다.
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT="$PWD"

export E2E_MYSQL_CONTAINER="${E2E_MYSQL_CONTAINER:-shadowfit-e2e-mysql}"
export E2E_DB_PASSWORD="e2e-$RANDOM$RANDOM"
export E2E_API="http://127.0.0.1:${E2E_API_PORT:-18462}"
DB_PORT="${E2E_DB_PORT:-13462}"
LOG="${E2E_BACKEND_LOG:-$ROOT/admin-web/e2e-backend.log}"
BACKEND_PID=""

cleanup() {
  [ -n "$BACKEND_PID" ] && kill "$BACKEND_PID" 2>/dev/null || true
  docker rm -f "$E2E_MYSQL_CONTAINER" >/dev/null 2>&1 || true
}
if docker inspect "$E2E_MYSQL_CONTAINER" >/dev/null 2>&1; then
  echo "컨테이너 $E2E_MYSQL_CONTAINER 가 이미 있다 — 다른 시험이 돌고 있거나 남은 것이다. 확인하고 지운 뒤 다시." >&2
  exit 1
fi
trap cleanup EXIT

docker run -d --name "$E2E_MYSQL_CONTAINER" -p "127.0.0.1:$DB_PORT:3306" \
  -e MYSQL_ROOT_PASSWORD="$E2E_DB_PASSWORD" -e MYSQL_DATABASE=shadowfit -e TZ=Asia/Seoul \
  mysql:8.4.13 >/dev/null
# 처음 뜰 때는 임시 서버가 한 번 떴다 내려간다 — TCP 로 붙는지 본다
for _ in $(seq 1 90); do
  docker exec "$E2E_MYSQL_CONTAINER" mysqladmin ping -h127.0.0.1 -uroot -p"$E2E_DB_PASSWORD" >/dev/null 2>&1 && break
  sleep 2
done

(cd backend && ./gradlew bootJar -q)
JAR="$(ls backend/build/libs/*.jar | grep -v plain | head -1)"

DB_HOST=127.0.0.1 DB_PORT="$DB_PORT" DB_USERNAME=root DB_PASSWORD="$E2E_DB_PASSWORD" \
JWT_SECRET="$(openssl rand -base64 48 | tr -d '\n')" INTERNAL_API_TOKEN="$(openssl rand -hex 24)" \
AUTH_RATE_LIMIT_ENABLED=false CORS_ALLOWED_ORIGINS=http://127.0.0.1:5262 SERVER_PORT="${E2E_API_PORT:-18462}" MANAGEMENT_SERVER_PORT="${E2E_MANAGEMENT_PORT:-19462}" \
AI_SERVER_BASE_URL=http://127.0.0.1:1 AI_SERVER_HOST=127.0.0.1 \
  "${E2E_JAVA:-java}" -jar "$JAR" > "$LOG" 2>&1 &
BACKEND_PID=$!

ready=""
for _ in $(seq 1 90); do
  if curl -fs "http://127.0.0.1:${E2E_MANAGEMENT_PORT:-19462}/actuator/health" >/dev/null 2>&1; then ready=1; break; fi
  kill -0 "$BACKEND_PID" 2>/dev/null || break
  sleep 2
done
[ -n "$ready" ] || { echo "백엔드가 뜨지 않았다:"; tail -50 "$LOG"; exit 1; }

cd admin-web
npx playwright test "$@"
