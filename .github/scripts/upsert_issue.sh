#!/usr/bin/env bash
# 같은 제목의 열린 이슈가 있으면 본문을 새 내용으로 바꾸고, 없으면 만든다. 예약 점검이 이슈를 쌓지 않게 하려는 것.
#   upsert_issue.sh <제목> <본문 파일>      (GH_TOKEN 필요, issues: write)
# 할 일이 없어졌으면:  upsert_issue.sh --close <제목>
set -euo pipefail

find_issue() {  # 제목이 «정확히» 같은 것만 — 검색은 부분 일치라 다른 이슈를 덮어쓸 수 있다
  gh issue list --state open --limit 200 --search "\"$1\" in:title" --json number,title \
    | jq -r --arg t "$1" '[.[] | select(.title == $t)][0].number // empty'
}

if [ "${1:-}" = "--close" ]; then
  num="$(find_issue "$2")"
  if [ -n "$num" ]; then gh issue close "$num" --comment "이번 점검에서는 해당하는 것이 없어 닫는다."; fi
  exit 0
fi

num="$(find_issue "$1")"
if [ -n "$num" ]; then
  gh issue edit "$num" --body-file "$2"
else
  gh issue create --title "$1" --body-file "$2"
fi
