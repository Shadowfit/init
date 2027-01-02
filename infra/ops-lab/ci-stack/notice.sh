# 결과 줄을 작업의 주석으로도 남긴다 — 로그를 못 받아도 `gh api repos/<저장소>/check-runs/<작업 번호>/annotations` 로 읽는다.   <명령> | bash notice.sh <남길 줄의 정규식>
tee /tmp/notice.in; grep -E "$1" /tmp/notice.in | split -C 3500 -d - /tmp/notice.part.; for f in /tmp/notice.part.*; do echo "::notice::$(sed 's/%/%25/g' "$f" | awk '{printf "%s%%0A",$0}')"; done
