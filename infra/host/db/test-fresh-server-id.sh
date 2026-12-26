#!/usr/bin/env bash
# fresh-server-id.sh 와 ship-binlogs.sh 의 디스크 확인을 임시 폴더와 가짜 docker 로 시험한다. AWS·MySQL 없이 돈다.
#   bash infra/host/db/test-fresh-server-id.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
FAIL=0
ok() { echo "  ✓ $1"; }
bad() { echo "  ✗ $1"; FAIL=1; }
mkdir -p "$W/bin"
printf '#!/usr/bin/env bash\n[ -f "$FAKE/running" ] || exit 1\ncat "$FAKE/running"\n' > "$W/bin/docker"
printf '#!/usr/bin/env bash\necho "$*" >> "$FAKE/aws.log"\n' > "$W/bin/aws"
chmod +x "$W/bin"/*
# setup <적어 둔 번호|-> <컨테이너 true|false|-> <반출 기록 y|-> <auto.cnf y|->
setup() {
  rm -rf "$W/data" "$W/state" "$W/running" "$W/aws.log"; mkdir -p "$W/data" "$W/state"
  [ "$1" = - ] || echo "$1" > "$W/state/data-disk.id"
  [ "$2" = - ] || echo "$2" > "$W/running"
  [ "$3" = - ] || { echo "binlog.000001 10" > "$W/state/binlog-ship.uploaded"; echo "binlog.000002 157" > "$W/state/binlog-ship.flushed"; }
  [ "$4" = - ] || printf '[auto]\nserver-uuid=11111111-2222-3333-4444-555555555555\n' > "$W/data/auto.cnf"
}
run() { FAKE="$W" PATH="$W/bin:$PATH" MYSQL_DATA_DIR="$W/data" STATE_DIR="$W/state" DISK_ID="$1" bash "$HERE/fresh-server-id.sh" > "$W/out" 2>&1; }
moved() { [ ! -f "$W/data/auto.cnf" ] && ls "$W/data"/auto.cnf.old-* >/dev/null 2>&1; }
kept()  { [ -f "$W/data/auto.cnf" ]; }

setup - - - y;            run volA && moved && [ "$(cat "$W/state/data-disk.id")" = volA ] && ok "새 호스트 + 데이터 든 디스크 → 번호를 치운다" || bad "새 호스트: $(cat "$W/out")"
setup volA false y y;     run volB && moved && [ ! -e "$W/state/binlog-ship.uploaded" ] && ok "같은 호스트에서 디스크만 바뀜 → 번호와 반출 기록을 치운다" || bad "디스크 교체: $(cat "$W/out")"
setup volA true y y;      ! run volB && kept && [ "$(cat "$W/state/data-disk.id")" = volA ] && ok "바뀐 디스크로 이미 떠 있으면 실패하고 안 건드린다" || bad "실행 중 교체: $(cat "$W/out")"
setup volA true y y;      run volA && kept && [ -e "$W/state/binlog-ship.uploaded" ] && ok "평소 배포 → 그대로" || bad "평소: $(cat "$W/out")"
setup - true y y;         run volA && kept && [ "$(cat "$W/state/data-disk.id")" = volA ] && ok "이 기능 도입 전부터 돌던 호스트 → 번호는 두고 디스크만 적는다" || bad "첫 도입: $(cat "$W/out")"
setup - - y y;            run volA && kept && ok "컨테이너만 지운 기존 호스트 → 그대로" || bad "compose down: $(cat "$W/out")"
setup - - - -;            run volA && ok "빈 디스크의 첫 배포 → 할 일 없음" || bad "첫 배포: $(cat "$W/out")"
setup volA false y y;     run "" && kept && [ "$(cat "$W/state/data-disk.id")" = volA ] && ok "디스크 번호를 못 읽으면 건드리지 않는다" || bad "번호 없음: $(cat "$W/out")"

# 재부팅만으로 MySQL 이 바뀐 디스크로 떠 버린 경우(deploy.sh 를 안 거침) — 반출이 멈춰야 한다
setup volA true y y; : > "$W/data/binlog.index"
if FAKE="$W" PATH="$W/bin:$PATH" BACKUP_S3_URI=s3://b/mysql MYSQL_DATA_DIR="$W/data" STATE_DIR="$W/state" DISK_ID=volB bash "$HERE/ship-binlogs.sh" > "$W/out" 2>&1; then
  bad "바뀐 디스크인데 반출했다"
elif grep -q "디스크가 바뀌었다" "$W/out" && [ ! -e "$W/aws.log" ]; then ok "바뀐 디스크면 binlog 를 올리지 않는다"
else bad "다른 이유로 실패: $(cat "$W/out")"; fi

[ "$FAIL" -eq 0 ] && echo "모두 통과"; exit "$FAIL"
