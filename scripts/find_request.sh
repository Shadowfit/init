#!/usr/bin/env bash
# 문의 번호(응답의 X-Request-Id, 로그의 cid) 하나로 백엔드·AI 로그를 시간순으로 모은다 (#1506).
#
#   sudo /opt/shadowfit/bin/find_request.sh <문의번호>   # 운영 서버
#   scripts/find_request.sh <문의번호>                   # 로컬
#
# compose 가 아니라 컨테이너 이름으로 읽는다 — 서버의 compose 는 .env·덮어쓰기 파일·프로젝트 이름이 있어야 돌아간다.
# 여벌 백엔드(shadowfit-backend-surge)는 배포 중에만 있어, 있으면 같이 본다.
# 여기서 보이는 것은 지금 떠 있는 컨테이너의 로그뿐이다. 배포로 컨테이너가 바뀌기 전 것은 CloudWatch(14일)에서 찾는다.
# 앱이 AI 서버로 바로 보낸 요청(좌표 전송)은 AI 가 번호를 따로 매겨 이 번호로는 안 나온다.
set -euo pipefail

id="${1:-}"
# 백엔드가 그대로 받아 주는 형식과 같다(CorrelationIds.SAFE_ID).
if [[ ! "$id" =~ ^[A-Za-z0-9_.:-]{1,64}$ ]]; then
  echo "사용법: $0 <문의번호>" >&2
  exit 2
fi

logs=""
read_any=""
for c in shadowfit-backend shadowfit-backend-surge shadowfit-ai; do
  docker inspect "$c" >/dev/null 2>&1 || continue
  read_any=1
  logs+="$(docker logs -t "$c" 2>&1 | sed "s/^/$c /")"$'\n'
done
if [ -z "$read_any" ]; then
  echo "읽을 컨테이너가 없습니다. docker 를 쓸 권한이 있는지(sudo) 확인하세요." >&2
  exit 3
fi

if ! grep -F -- "$id" <<<"$logs" | sort -k2; then
  echo "이 컨테이너들에는 없습니다. 배포 전 로그는 CloudWatch «cid 로 요청 따라가기» 로 찾습니다(14일)." >&2
  exit 1
fi
