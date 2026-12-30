#!/usr/bin/env bash
# api/openapi.json 의 모든 엔드포인트에 경계값·잘못된 입력을 보내 **5xx 가 나는 곳**을 찾는다 (자동화 후보 §2-11).
# «잘못된 요청은 4xx» 가 지켜지는지만 본다. 응답 모양이 명세와 같은지는 OpenApiContractTest 가 따로 지킨다.
#
# 🔴 데이터를 지우고 바꾼다(관리자 권한으로 삭제 API 까지 부른다). 버릴 스택에만 돌린다 — 그래서 로컬 주소가 아니면 멈춘다.
#
# 뺀 경로: SSE 스트림(응답이 안 끝난다), 로그아웃·재발급·탈퇴(시험 계정을 스스로 버려 그 뒤가 모두 401 이 된다).
# 환경: SPRING_URL · MYSQL_CONTAINER · DB_PASSWORD · ST(실행 파일) · ST_SEED(다시 해 보기) · ST_MAX_TIME(초)
# ⚠️ Claude 선택(사용자 미확정, 2026-12-24): 엔드포인트당 20개, 전체 10분 상한.
set -euo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash 가 «/» 로 시작하는 제외 규칙을 파일 경로로 바꿔 규칙이 안 먹는 것을 막는다
cd "$(dirname "$0")/../.."

SPRING_URL="${SPRING_URL:-http://127.0.0.1:8080}"
MYSQL_CONTAINER="${MYSQL_CONTAINER:-shadowfit-mysql}"
case "$SPRING_URL" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "로컬 스택에만 돌린다: $SPRING_URL" >&2; exit 2 ;; esac
read -r -a st <<< "${ST:-pipx run schemathesis==4.36.5}"

post() { curl -fsS -X POST "$SPRING_URL$1" -H 'Content-Type: application/json' -d "$2"; }
name="fuzz$RANDOM$RANDOM"; email="$name@fuzz.shadowfit.invalid"; pw='Fuzz1234!'
post /member/signup "{\"username\":\"$name\",\"email\":\"$email\",\"password\":\"$pw\",\"sex\":\"NONE\",\"birthDate\":\"2000-01-01\"}" >/dev/null
docker exec "$MYSQL_CONTAINER" mysql -ushadowfit -p"$DB_PASSWORD" shadowfit -e "UPDATE users SET role='ADMIN' WHERE email='$email'" 2>/dev/null
token="$(post /member/login "{\"email\":\"$email\",\"password\":\"$pw\"}" | sed -n 's/.*"accessToken" *: *"\([^"]*\)".*/\1/p')"
[ -n "$token" ] || { echo "관리자 토큰을 못 받았다" >&2; exit 2; }

mkdir -p contract-report
"${st[@]}" --config-file .github/scripts/schemathesis.toml --no-color run api/openapi.json --url "$SPRING_URL" \
  --header "Authorization: Bearer $token" \
  --checks not_a_server_error --phases coverage,fuzzing --max-examples 20 --max-time "${ST_MAX_TIME:-600}" \
  --exclude-path-regex '/stream$|^/member/(logout|reissue|\{email\})$' \
  --continue-on-failure --workers 2 --request-timeout 15 --suppress-health-check all \
  --report junit --report-junit-path contract-report/junit.xml ${ST_SEED:+--seed "$ST_SEED"}
