#!/bin/bash
# 로컬에서 실행 — launch.sh 가 띄운 서버의 콘솔 로그에서 결과를 꺼내고 해시를 대조한다. 인자: 인스턴스 ID, 저장할 폴더
set -euo pipefail
export MSYS_NO_PATHCONV=1
ID=${1:?인스턴스 ID}; OUT=${2:?저장할 폴더}; mkdir -p "$OUT"
LOG=$(mktemp)
for _ in $(seq 1 24); do
  aws ec2 get-console-output --instance-id "$ID" --latest --query Output --output text 2>/dev/null | tr -d '\r' > "$LOG" || true
  grep -q '@@exit' "$LOG" && break
  sleep 10
done
grep -o '@@exit.*\|@@log.*' "$LOG" || { echo "끝났다는 표시가 없다" >&2; exit 1; }
for f in $(grep -o '@@fps[0-9]* ' "$LOG" | tr -d '@ ' | sort -u); do
  grep -o "@@$f .*" "$LOG" | cut -d' ' -f2 | base64 -d | gunzip > "$OUT/$f.json"
  want=$(grep -o "@@sum .* $f.json" "$LOG" | cut -d' ' -f2)
  [ "$(sha256sum < "$OUT/$f.json" | cut -d' ' -f1)" = "$want" ] && echo "$f 해시 일치" || { echo "$f 해시 불일치" >&2; exit 1; }
done
