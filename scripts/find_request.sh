#!/usr/bin/env bash
# 문의 번호(응답의 X-Request-Id, 로그의 cid) 하나로 백엔드·AI 로그를 시간순으로 모은다 (#1506).
#
#   scripts/find_request.sh <문의번호>                      # 서버(또는 로컬)의 docker compose 로그
#   scripts/find_request.sh <문의번호> -f docker-compose.prod.yml   # 뒤 인자는 docker compose 로 넘긴다
#
# 운영 컨테이너 로그는 14일만 남는다(infra/README.md). 그보다 오래된 문의는 로그로 확인할 수 없다.
# 앱이 AI 서버로 바로 보낸 요청(좌표 전송)은 AI 가 번호를 따로 매겨 이 번호로는 안 나온다.
set -euo pipefail

id="${1:-}"
if [[ ! "$id" =~ ^[A-Za-z0-9_-]{6,64}$ ]]; then
  echo "사용법: $0 <문의번호> [docker compose 옵션…]" >&2
  exit 2
fi
shift

logs=$(docker compose "$@" logs --no-color --no-log-prefix -t shadowfit-backend shadowfit-ai)
if ! grep -F -- "$id" <<<"$logs" | sort; then
  echo "이 번호의 로그가 없습니다. 14일이 지났거나 번호가 잘못됐을 수 있습니다." >&2
  exit 1
fi
