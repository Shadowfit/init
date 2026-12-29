#!/usr/bin/env bash
# 운영 서버가 표준(docs/32-server-standard.md)을 지키는지 한 번에 본다. 아무것도 바꾸지 않는다.
#
#   sudo bash check-server.sh [예외 파일]        예외 파일 기본값: /opt/shadowfit/standard-exceptions.tsv
#
# 한 줄에 하나씩 «지킴 / 어김 / 예외» 를 찍는다. 필수를 하나라도 어기면 종료 코드 1, 예외 파일이 잘못되면 2.
# 확인 명령이 실패하면 «지킴» 으로 치지 않는다.
# 결과에는 서버의 약점이 담길 수 있다 — 공개 이슈·PR·문서에 붙이지 않는다(#1489).
#
# 시험용 환경 변수: ROOT · STATE_DIR · BACKUP_DIR · TODAY · NOW (test-check-server.sh)
set -uo pipefail

ROOT="${ROOT:-/opt/shadowfit}"
STATE_DIR="${STATE_DIR:-/var/lib/shadowfit}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/shadowfit}"
EXCEPTIONS="${1:-$ROOT/standard-exceptions.tsv}"
TODAY="${TODAY:-$(date -u +%F)}"
NOW="${NOW:-$(date +%s)}"

IDS="A1 A2 P1 P2 P3 T1 T2 L1 B1 B2 B3 U1 M1 M2 D1 D2 R1 R2 S1 N1"

# ── 예외 파일: ID<탭>이유<탭>책임자<탭>끝나는 날(YYYY-MM-DD). # 로 시작하면 주석 ──
declare -A EXC_END EXC_NOTE
if [ -f "$EXCEPTIONS" ]; then
  while IFS=$'\t' read -r id reason owner end rest || [ -n "${id:-}" ]; do
    end="${end%$'\r'}"
    case "${id:-}" in ''|'#'*) continue ;; esac
    if [ -z "${reason:-}" ] || [ -z "${owner:-}" ] || ! [[ "${end:-}" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || [[ " $IDS " != *" $id "* ]]; then
      echo "예외 파일이 잘못됐다($id): ID·이유·책임자·끝나는 날을 탭으로 나눠 적는다" >&2
      exit 2
    fi
    EXC_END[$id]="$end"
    EXC_NOTE[$id]="$reason · $owner · ${end}까지"
  done < "$EXCEPTIONS"
fi

kept=0 broken=0 excepted=0 advised=0
# report ID 필수|권장 제목 문제(비면 지킴)
report() {
  local id="$1" level="$2" title="$3" problem="$4"
  if [ -z "$problem" ]; then
    kept=$((kept + 1)); printf '지킴  %s [%s] %s\n' "$id" "$level" "$title"
  elif [ -n "${EXC_END[$id]:-}" ] && [[ ! "${EXC_END[$id]}" < "$TODAY" ]]; then
    excepted=$((excepted + 1)); printf '예외  %s [%s] %s — %s (%s)\n' "$id" "$level" "$title" "$problem" "${EXC_NOTE[$id]}"
  else
    [ -n "${EXC_END[$id]:-}" ] && problem="$problem (예외 기한 ${EXC_END[$id]} 지남)"
    if [ "$level" = 필수 ]; then broken=$((broken + 1)); else advised=$((advised + 1)); fi
    printf '어김  %s [%s] %s — %s\n' "$id" "$level" "$title" "$problem"
  fi
}
join() { tr '\n' ' ' | sed 's/ *$//'; }
timers() { # 켜져 있지 않은 타이머 이름
  local t
  for t in "$@"; do
    { systemctl is-enabled --quiet "shadowfit-$t.timer" && systemctl is-active --quiet "shadowfit-$t.timer"; } || echo "$t"
  done | join
}
age_days() { # 파일에 적힌 시각이 며칠 전인지. 없으면 빈 값
  local at; at="$(cat "$1" 2>/dev/null)"
  [[ "$at" =~ ^[0-9]+$ ]] && echo $(( (NOW - at) / 86400 ))
}

# ── 접속 ──
if out="$(ss -ltnH)"; then
  p="$(echo "$out" | awk '{print $4}' | grep -vE '^(127\.|\[::1\]|\[::ffff:127\.)' | sed 's/.*://' | grep -vxE '22|80|443' | sort -un | join)"
  p="${p:+바깥에 듣는 포트 $p}"
else p="ss 를 못 돌렸다"; fi
report A1 필수 "바깥에 듣는 포트는 80·443(·22)뿐" "$p"

code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://169.254.169.254/latest/meta-data/)"
p=; [ "$code" = 401 ] || p="토큰 없는 요청의 응답이 ${code:-없음} (401 이어야 한다)"
report A2 필수 "인스턴스 메타데이터는 토큰(IMDSv2)만 받는다" "$p"

# ── 권한 ──
mode="$(stat -c %a "$ROOT/host.env" 2>/dev/null)"
p=; [ "$mode" = 600 ] || p="host.env 권한 ${mode:-없음}"
open="$(find "$ROOT/releases" -maxdepth 3 -name '.env*' 2>/dev/null | while read -r f; do
  m="$(stat -c %a "$f")"; [[ "$m" == *00 ]] || echo "$f($m)"; done | join)"
report P1 필수 "비밀값 파일은 소유자만 읽는다" "$p${open:+ 남이 읽는 .env: $open}"

p=; "$ROOT/firewall/imds-guard.sh" status >/dev/null 2>&1 || p="imds-guard 규칙이 없다"
report P2 필수 "백엔드 밖의 컨테이너는 호스트 자격 증명을 못 받는다" "$p"

# 컨테이너 한 줄: 이름|privileged|CapDrop|SecurityOpt|로그 드라이버|재시작 정책|메모리 상한|compose 프로젝트
FMT='{{.Name}}|{{.HostConfig.Privileged}}|{{.HostConfig.CapDrop}}|{{.HostConfig.SecurityOpt}}|{{.HostConfig.LogConfig.Type}}|{{.HostConfig.RestartPolicy.Name}}|{{.HostConfig.Memory}}|{{index .Config.Labels "com.docker.compose.project"}}'
containers=; no_containers=
if ids="$(docker ps -q)" && [ -n "$ids" ]; then
  # shellcheck disable=SC2086 # ID 여러 개를 펼친다
  containers="$(docker inspect -f "$FMT" $ids)" || no_containers="docker inspect 를 못 돌렸다"
else
  no_containers="도는 컨테이너를 확인하지 못했다"
fi
bad() { # bad <awk 조건> — 조건에 걸리는 컨테이너 이름
  if [ -n "$no_containers" ]; then echo "$no_containers"; return; fi
  echo "$containers" | awk -F'|' "$1"' { sub("^/", "", $1); print $1 }' | join
}
report P3 필수 "컨테이너는 특권 없이, 권한을 모두 버리고 돈다" "$(bad '$2 != "false" || $3 !~ /ALL/ || $4 !~ /no-new-privileges/')"

# ── 시각 ──
p=; [ "$(timedatectl show -p NTPSynchronized --value)" = yes ] || p="시각 동기화 안 됨"
report T1 필수 "시각을 동기화한다" "$p"
zone="$(timedatectl show -p Timezone --value)"
p=; case "$zone" in UTC|Etc/UTC) ;; *) p="시간대 ${zone:-알 수 없음}" ;; esac
report T2 필수 "서버 시간대는 UTC (타이머 시각이 UTC 기준)" "$p"

# ── 로그 ──
report L1 필수 "컨테이너 로그는 CloudWatch 로 보낸다" "$(bad '$5 != "awslogs"')"

# ── 백업 ──
off="$(timers backup files-backup binlog-ship erasure-export restore-verify)"
report B1 필수 "백업·반출·복원 확인 타이머가 켜져 있다" "${off:+꺼진 타이머: $off}"
days="$(age_days "$STATE_DIR/restore-verified.at")"
p=; if [ -z "$days" ]; then p="기록이 없다"; elif [ "$days" -ge 8 ]; then p="${days}일 전"; fi
report B2 필수 "덤프 복원 확인이 8일 안에 성공했다" "$p"
p=; [ -n "$(find "$BACKUP_DIR" -maxdepth 1 -name '*.sql.gz' -mmin -1560 2>/dev/null)" ] || p="26시간 안의 덤프가 없다"
report B3 필수 "26시간 안에 만든 DB 덤프가 있다" "$p"

# ── 패치 ──
p="$(timers os-patch)"; p="${p:+타이머가 꺼져 있다}"
days="$(age_days "$STATE_DIR/os-patched.at")"
if [ -z "$days" ]; then p="${p:+$p, }성공 기록이 없다"; elif [ "$days" -ge 15 ]; then p="${p:+$p, }마지막 성공 ${days}일 전"; fi
report U1 필수 "OS 보안 업데이트가 15일 안에 성공했다" "$p"

# ── 감시 ──
off="$(timers host-metric outbox-metric)"
report M1 필수 "호스트·outbox 지표를 올린다" "${off:+꺼진 타이머: $off}"
if failed="$(systemctl list-units 'shadowfit-*' --state=failed --no-legend --plain)"; then
  p="$(echo "$failed" | awk 'NF {print $1}' | join)"; p="${p:+실패한 유닛: $p}"
else p="systemctl 을 못 돌렸다"; fi
report M2 필수 "실패한 shadowfit 유닛이 없다" "$p"

# ── 디스크 ──
data="$(findmnt -no SOURCE --mountpoint /mnt/shadowfit)"
p=; [ -n "$data" ] && [ "$data" != "$(findmnt -no SOURCE --mountpoint /)" ] || p="/mnt/shadowfit 이 따로 붙어 있지 않다"
report D1 필수 "데이터는 루트와 다른 디스크에 둔다" "$p"
p=
for m in / /mnt/shadowfit; do
  used="$(df --output=pcent "$m" 2>/dev/null | tail -1 | tr -dc 0-9)"
  if [ -z "$used" ]; then p="$p $m 확인 못 함"; elif [ "$used" -gt 85 ]; then p="$p $m ${used}%"; fi
done
report D2 필수 "디스크 사용률 85% 이하" "${p# }"

# ── 자원·이름 ──
report R1 필수 "컨테이너는 죽으면 다시 뜬다(unless-stopped)" "$(bad '$6 != "unless-stopped"')"
report R2 권장 "모든 컨테이너에 메모리 상한이 있다" "$(bad '$7 == 0')"
p=; systemctl is-active --quiet sshd && p="sshd 가 돌고 있다"
report S1 권장 "sshd 를 돌리지 않는다(접속은 SSM)" "$p"
report N1 권장 "컨테이너는 shadowfit compose 프로젝트로만 띄운다" "$(bad '$8 != "shadowfit"')"

printf '\n지킴 %d · 필수 어김 %d · 권장 어김 %d · 예외 %d\n' "$kept" "$broken" "$advised" "$excepted"
[ "$broken" -eq 0 ]
