#!/usr/bin/env bash
# capture-state.sh 시험 — 리눅스에서 돈다. docker 는 가짜를 쓴다.   bash infra/host/diag/test-capture-state.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
W="$(mktemp -d)"; BG=()
trap 'for p in "${BG[@]}"; do kill "$p" 2>/dev/null; done; rm -rf "$W"' EXIT
mkdir "$W/bin"
PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then PASS=$((PASS+1)); echo "  ✓ $1"; else FAIL=$((FAIL+1)); echo "  ✗ $1: 기대 «$3» 실제 «$2»"; fi; }
has() { grep -rqF -- "$1" "$2" && echo 있음 || echo 없음; }

# 가짜 docker: ps 는 답하고, stats 는 실패한다. HANG 이 있으면 exec(DB)가 멈춰 버린다.
cat > "$W/bin/docker" <<'D'
#!/usr/bin/env bash
case "$1" in
  ps) [ "$2" = -aq ] && echo c1 || echo "$(printf 'a%.0s' {1..64}) shadowfit-mysql Up 3 minutes" ;;
  inspect) echo "/shadowfit-mysql 재시작=0" ;;
  exec) cat > "${SQL_OUT:-/dev/null}"; [ -z "${HANG:-}" ] || sleep 100 ;;
  *) echo "데몬이 답하지 않는다" >&2; exit 1 ;;
esac
D
chmod +x "$W/bin/docker"; export W
capture() { PATH="$W/bin:$PATH" CAPTURE_DIRS="$1" NEED_KB="${2:-1}" bash "$HERE/capture-state.sh" > "$W/out${3:-}" 2>&1; }

# 인자에 비밀번호가 든 프로세스와, 지운 큰 파일을 붙잡은 프로세스
bash -c 'exec -a "app --password=hunter2" sleep 300' & BG+=($!)
( exec 7> "$W/held"; head -c 30000000 /dev/zero >&7; rm "$W/held"; exec sleep 301 ) & BG+=($!)
sleep 2

mkdir -p "$W/c/keep-me"
for i in $(seq 10 25); do mkdir "$W/c/202601$i-000000-1"; done
# 서로 다른 폴더에 쓰므로 함께 돌린다.
capture "/dev/null/x $W/b" 1 .b & skip=$!
capture "$W/c" 1 .c & keep=$!
start=$SECONDS; HANG=1 SQL_OUT="$W/sql" capture "$W/a"; rc=$?; took=$((SECONDS - start))
D1="$(ls -d "$W"/a/*)"
check "DB 가 멈추고 docker stats 가 실패해도 끝까지 간다" "$rc" 0
check "2분 안에 끝난다(${took}초)" "$([ "$took" -lt 120 ] && echo 예)" 예
check "못 모은 것을 적는다" "$(grep -c '09-mysql.*10-docker-stats' "$D1/00-meta")" 1
check "멈춘 항목 뒤의 것도 있다" "$([ -s "$D1/11-big-files" ] && echo 예)" 예
check "메모리 상태" "$(has MemAvailable "$D1/01-memory-pressure")" 있음
check "프로세스 이름" "$(has sleep "$D1/02-processes")" 있음
check "지웠는데 열린 파일" "$(sed '1,/^== 지웠는데/d' "$D1/03-process-io" | grep -cE '^28 [0-9]+ sleep')" 1
check "컨테이너 이름" "$(has shadowfit-mysql "$D1/08-containers")" 있음
check "인자 속 비밀번호는 없다" "$(has hunter2 "$D1")" 없음
check "쿼리 원문(INFO)을 읽지 않는다" "$(grep -cE '\bINFO\b' "$W/sql")" 0
check "남이 못 읽는다" "$(stat -c %a "$D1")" 700

wait "$skip"; check "못 쓰는 곳은 건너뛴다" "$?:$(ls "$W/b" | wc -l)" 0:1
capture "$W/none" 999999999999; check "쓸 곳이 없으면 실패로 끝난다" "$?" 1

wait "$keep"
check "최근 10번만 남긴다" "$(ls "$W/c" | grep -c '^20')" 10
check "이번 것은 남는다" "$([ -d "$(sed -n 's/^저장: \(.*\) (.*/\1/p' "$W/out.c")" ] && echo 예)" 예
check "다른 폴더는 안 지운다" "$([ -d "$W/c/keep-me" ] && echo 예)" 예

echo "통과 $PASS · 실패 $FAIL"
[ "$FAIL" -eq 0 ]
