#!/usr/bin/env bash
# check-server.sh 시험 — 서버 명령을 가짜로 바꿔 끼운다(도커·systemd 없이).   bash infra/host/standard/test-check-server.sh
# 못 보는 것: 실제 Amazon Linux 의 ss·docker·systemctl 출력 모양.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then PASS=$((PASS+1)); echo "  ✓ $1"; else FAIL=$((FAIL+1)); echo "  ✗ $1: 기대 «$3» 실제 «$2»"; fi; }

mkdir -p "$W/bin" "$W/root/firewall" "$W/root/releases/r1" "$W/state" "$W/backup"
fake() { printf '#!/usr/bin/env bash\n%s\n' "$2" > "$W/bin/$1"; chmod +x "$W/bin/$1"; }
fake ss 'cat "$W/ss"'
fake curl 'printf 401'
fake timedatectl 'case "$*" in *Timezone*) cat "$W/zone";; *) echo yes;; esac'
fake stat 'echo 600'
fake findmnt 'case "$*" in *"/mnt/shadowfit") echo /dev/nvme1n1;; *) echo /dev/nvme0n1p1;; esac'
fake df 'printf "Use%%\n 40%%\n"'
fake docker 'if [ "$1" = ps ]; then echo c1; else cat "$W/containers"; fi'
fake systemctl 'case "$*" in *sshd*) exit 3;; list-units*) ;; *) ! grep -qF "${@: -1}" "$W/off" 2>/dev/null;; esac'
printf '#!/usr/bin/env bash\nexit 0\n' > "$W/root/firewall/imds-guard.sh"; chmod +x "$W/root/firewall/imds-guard.sh"
: > "$W/root/releases/r1/.env"

NOW="$(date +%s)"
good() {
  printf 'LISTEN 0 4096 0.0.0.0:80 0.0.0.0:*\nLISTEN 0 4096 [::]:443 [::]:*\nLISTEN 0 4096 127.0.0.1:8080 0.0.0.0:*\n' > "$W/ss"
  echo UTC > "$W/zone"; : > "$W/off"
  echo '/shadowfit-mysql|false|[ALL]|[no-new-privileges:true]|awslogs|unless-stopped|1073741824|shadowfit' > "$W/containers"
  echo "$NOW" > "$W/state/restore-verified.at"; echo "$NOW" > "$W/state/os-patched.at"
  : > "$W/backup/shadowfit-new.sql.gz"; : > "$W/exc.tsv"
}
run() {
  out="$(W="$W" PATH="$W/bin:$PATH" ROOT="$W/root" STATE_DIR="$W/state" BACKUP_DIR="$W/backup" TODAY=2027-01-10 NOW="$NOW" \
    bash "$HERE/check-server.sh" "$W/exc.tsv" 2>&1)"
  rc=$?
}
ids() { echo "$out" | awk -v s="$1" '$1 == s {print $2}' | tr '\n' ' ' | sed 's/ $//'; }

echo "1. 모두 지킨 서버"
good; run
check "종료 코드" "$rc" 0
check "어김 없음" "$(ids 어김)" ""

echo "2. 일부러 세 개를 어긴다 (3306 노출 · 시간대 · 특권 컨테이너)"
good
echo 'LISTEN 0 4096 0.0.0.0:3306 0.0.0.0:*' >> "$W/ss"
echo Asia/Seoul > "$W/zone"
sed -i 's/|false|/|true|/' "$W/containers"
run
check "종료 코드" "$rc" 1
check "어긴 셋만 찾는다" "$(ids 어김)" "A1 P3 T2"

echo "3. 예외: 기한 안이면 예외, 지나면 어김"
good; echo Asia/Seoul > "$W/zone"
printf 'T2\t시험\t담당\t2027-01-10\n' > "$W/exc.tsv"; run
check "기한 마지막 날은 예외" "$(ids 예외) $rc" "T2 0"
printf 'T2\t시험\t담당\t2027-01-09\n' > "$W/exc.tsv"; run
check "지난 예외는 어김" "$(ids 어김) $rc" "T2 1"
printf 'T2\t시험\t\t2027-02-01\n' > "$W/exc.tsv"; run
check "책임자 없는 예외는 거절" "$rc" 2

echo "4. 오래된 기록 · 꺼진 타이머"
good
echo $((NOW - 8 * 86400)) > "$W/state/restore-verified.at"
echo $((NOW - 15 * 86400)) > "$W/state/os-patched.at"
touch -d '27 hours ago' "$W/backup/shadowfit-new.sql.gz"
echo shadowfit-host-metric.timer > "$W/off"
run
check "B2 B3 U1 M1" "$(ids 어김)" "B2 B3 U1 M1"

echo "5. 권장만 어기면 성공으로 끝난다"
good; sed -i 's/|1073741824|/|0|/' "$W/containers"; run
check "R2 는 어김이지만 종료 코드 0" "$(ids 어김) $rc" "R2 0"

echo "6. 확인 명령이 실패하면 지킴으로 치지 않는다"
good; : > "$W/containers"
fake docker 'exit 1'; run
check "컨테이너 항목이 모두 어김" "$(ids 어김)" "P3 L1 R1 R2 N1"

echo
echo "통과 $PASS · 실패 $FAIL"
[ "$FAIL" -eq 0 ]
