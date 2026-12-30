#!/usr/bin/env bash
# 장애 순간의 서버 상태를 파일로 남긴다. 재부팅하거나 컨테이너를 다시 띄우기 **전에** 돌린다 (#1438).
#
#   sudo /opt/shadowfit/bin/capture-state.sh        # 보통 30초 안, 길어도 2분쯤. 끝에 저장한 폴더를 찍는다
#
# - 먼저 사라지는 것부터 모은다. 항목마다 제한 시간이 있어 하나가 멈추거나 실패해도 나머지는 모은다.
# - 아무것도 고치거나 멈추지 않는다. 우선순위를 낮춰 돌고, 항목마다 크기를 자른다.
# - 비밀값·개인정보를 넣지 않는다: 프로세스는 이름만(인자에 비밀번호가 있을 수 있다), 쿼리는 값을 지운 모양만,
#   네트워크는 개수만(회원 IP 를 적지 않는다), 앱 로그는 모으지 않는다. 그래도 서버의 약점이 보일 수 있으니 공개 이슈에 붙이지 않는다.
# - 루트 디스크가 찼으면 데이터 디스크, 그것도 찼으면 메모리(/run)에 쓴다. /run 은 재부팅하면 사라진다.
#
# ⚠️ Claude 선택(사용자 미확정, 2026-12-30): 저장에 필요한 여유 5MB, 항목마다 100KB, 최근 10번만 보관.
# 시험: bash infra/host/diag/test-capture-state.sh
set -uo pipefail
export LC_ALL=C

NEED_KB="${NEED_KB:-5120}"
MAX_BYTES=100000
KEEP=10
MYSQL_CONTAINER="${MYSQL_CONTAINER:-shadowfit-mysql}"
read -r -a BASES <<< "${CAPTURE_DIRS:-/var/lib/shadowfit/state /mnt/shadowfit/state /run/shadowfit-state}"

renice -n 10 $$ >/dev/null 2>&1 || true
ionice -c 3 -p $$ >/dev/null 2>&1 || true
umask 077

# 쓸 곳: 여유가 있고 실제로 써지는 첫 폴더. 데이터 디스크가 안 붙었으면 그 자리는 루트 디스크라 건너뛴다.
OUT=""
for base in "${BASES[@]}"; do
  case "$base" in /mnt/shadowfit/*) mountpoint -q /mnt/shadowfit || continue ;; esac
  mkdir -p "$base" 2>/dev/null || continue
  free_kb="$(timeout 5 df -Pk "$base" 2>/dev/null | awk 'NR == 2 { print $4 }')"
  [ "${free_kb:-0}" -ge "$NEED_KB" ] 2>/dev/null || continue
  dir="$base/$(date +%Y%m%d-%H%M%S)-$$"
  if mkdir "$dir" 2>/dev/null && echo ok > "$dir/00-meta" 2>/dev/null; then OUT="$dir"; break; fi
done
[ -n "$OUT" ] || { echo "쓸 수 있는 곳이 없다: ${BASES[*]} — 화면에 보이는 것만이라도 옮겨 적을 것(free -m, df -h, ps)" >&2; exit 1; }

failed=()
# run <파일 이름> <제한 초> <bash 명령>
run() {
  local file="$OUT/$1" rc
  timeout -k 2 "$2" bash -c "$3" 2>&1 < /dev/null | head -c "$MAX_BYTES" > "$file"
  rc="${PIPESTATUS[0]}"
  # 141: 크기를 자르느라 끊은 것이라 실패가 아니다.
  if [ "$rc" != 0 ] && [ "$rc" != 141 ]; then
    echo "[끝까지 못 모음: 종료 코드 $rc, 제한 $2초]" >> "$file"
    failed+=("$1")
  fi
}

# ── 먼저 사라지는 것 ──────────────────────────────────────────────────────────
run 01-memory-pressure 3 'date -Is; uptime; echo; cat /proc/meminfo; for f in memory cpu io; do echo "== 기다린 시간: $f"; cat /proc/pressure/$f 2>/dev/null || echo "이 커널에는 없음"; done'
# 인자(args)를 넣지 않는다. cgroup 끝의 컨테이너 ID 로 어느 컨테이너인지 안다(08-containers 와 맞춘다).
run 02-processes 5 '
  printf "%-8s %-8s %-10s %10s %10s %6s %-5s %-14s %s\n" PID PPID USER RSS_KB SWAP_KB CPU% STAT CONTAINER NAME
  ps -eo pid=,ppid=,user:10=,rss=,pcpu=,stat=,comm= --sort=-rss | head -60 | while read -r pid ppid user rss cpu stat name; do
    swap="$(awk "/^VmSwap/ { print \$2 }" /proc/$pid/status 2>/dev/null)"
    cid="$(grep -oE "[0-9a-f]{64}" /proc/$pid/cgroup 2>/dev/null | tail -1 | cut -c1-12)"
    printf "%-8s %-8s %-10s %10s %10s %6s %-5s %-14s %s\n" "$pid" "$ppid" "$user" "$rss" "${swap:-0}" "$cpu" "$stat" "${cid:--}" "$name"
  done
  echo; echo "== 디스크 등을 기다리며 멈춘 프로세스(D)"; ps -eo pid=,stat=,wchan:30=,comm= | awk "\$2 ~ /^D/"'
run 03-process-io 8 '
  echo "프로세스가 지금까지 디스크에 쓴 양(MB), 많은 순"
  for d in /proc/[0-9]*; do
    w="$(awk "/^write_bytes/ { print int(\$2 / 1048576) }" $d/io 2>/dev/null)"
    [ "${w:-0}" -gt 0 ] && echo "$w ${d#/proc/} $(cat $d/comm 2>/dev/null)"
  done | sort -rn | head -30
  echo; echo "== 지웠는데 아직 열려 있어 자리를 차지하는 파일(MB PID 이름)"
  find /proc/[0-9]*/fd -maxdepth 1 -lname "*(deleted)" 2>/dev/null | head -500 | while read -r fd; do
    mb="$(( $(stat -Lc %s "$fd" 2>/dev/null || echo 0) / 1048576 ))"; pid="${fd#/proc/}"; pid="${pid%%/*}"
    [ "$mb" -gt 0 ] && echo "$mb $pid $(cat /proc/$pid/comm 2>/dev/null)"
  done | sort -rn | head -20'
run 04-vmstat 8 'vmstat 1 4'
run 05-network 5 'ss -s; echo; echo "== 상태별 TCP 연결 수"; ss -tan | awk "NR > 1 { n[\$1]++ } END { for (s in n) print n[s], s }" | sort -rn; echo; echo "== 듣는 포트와 밀린 연결"; ss -ltn; echo; cat /proc/sys/fs/file-nr'
run 06-kernel 10 'journalctl -k -o short-iso --no-pager --since "-60 min" | tail -n 300'

# ── 디스크·컨테이너·DB: 멈출 수 있는 것 ─────────────────────────────────────────
run 07-disk 5 'df -h; echo; df -i'
run 08-containers 10 'docker ps -a --no-trunc --format "{{.ID}} {{.Names}} {{.Status}}" | cut -c1-12,65-; echo; docker inspect --format "{{.Name}} 재시작={{.RestartCount}} OOM={{.State.OOMKilled}} 끝난코드={{.State.ExitCode}} 메모리한도={{.HostConfig.Memory}}" $(docker ps -aq)'
export MYSQL_CONTAINER
# 문장은 DIGEST_TEXT(값이 ? 로 지워진 모양)만 읽는다. INFO 에는 이메일 같은 값이 그대로 있다.
run 09-mysql 12 'docker exec -i "$MYSQL_CONTAINER" sh -c '\''MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -t --connect-timeout=5'\'' <<SQL
SELECT p.ID, p.USER, p.COMMAND, p.TIME, p.STATE, LEFT(s.DIGEST_TEXT, 200) AS query_shape
  FROM performance_schema.processlist p
  LEFT JOIN performance_schema.threads t ON t.PROCESSLIST_ID = p.ID
  LEFT JOIN performance_schema.events_statements_current s ON s.THREAD_ID = t.THREAD_ID AND s.NESTING_EVENT_ID IS NULL
 WHERE p.ID <> CONNECTION_ID() ORDER BY p.COMMAND = "Sleep", p.TIME DESC LIMIT 60;
SELECT trx_mysql_thread_id, trx_state, trx_started, trx_rows_locked, trx_rows_modified FROM information_schema.INNODB_TRX ORDER BY trx_started LIMIT 30;
SQL'
run 10-docker-stats 12 'docker stats --no-stream --format "{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}} io={{.BlockIO}} pids={{.PIDs}}"'

# ── 디스크를 뒤지는 것은 맨 뒤 ─────────────────────────────────────────────────
run 11-big-files 20 '
  echo "== 최근 2시간 안에 바뀐 50MB 넘는 파일(MB 경로)"
  for m in / /mnt/shadowfit; do find "$m" -xdev -type f -size +50M -mmin -120 -printf "%s %p\n" 2>/dev/null; done | sort -u | awk "{ s = \$1; \$1 = \"\"; printf \"%d%s\n\", s / 1048576, \$0 }" | sort -rn | head -30
  echo; echo "== 폴더 크기(MB)"
  du -xm --max-depth=1 /var/log /var/lib/docker /var/backups /mnt/shadowfit /tmp 2>/dev/null | sort -rn | head -30'

{ echo "수집 끝: $(date -Is)"; echo "끝까지 못 모은 것: ${failed[*]:-없음}"; } > "$OUT/00-meta" 2>/dev/null
sync -f "$OUT" 2>/dev/null || true

# 이 스크립트가 만든 폴더 이름만 지운다. 최근 것부터 $KEEP 개는 남긴다.
base="$(dirname "$OUT")"
find "$base" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended -regex '.*/[0-9]{8}-[0-9]{6}-[0-9]+' 2>/dev/null \
  | sort -r | tail -n +"$((KEEP + 1))" | while IFS= read -r old; do rm -rf -- "$old"; done

echo "저장: $OUT ($(du -sk "$OUT" | cut -f1)KB)"
[ "${#failed[@]}" = 0 ] || echo "끝까지 못 모은 것: ${failed[*]} — 나머지는 남아 있다"
case "$OUT" in /run/*) echo "⚠️ 디스크가 차서 메모리에 저장했다. 재부팅하면 사라지므로 먼저 옮길 것" ;; esac
echo "먼저 볼 것: 02-processes(메모리), 03-process-io·11-big-files(디스크), 06-kernel(커널이 죽인 것)"
