#!/usr/bin/env bash
# os-patch.sh 회귀 시험 — 가짜 dnf·rpm 과 임시 폴더로 돈다. 실제 dnf·systemd 로는 infra/host/systemd/test-units.sh 가 본다.
#
#   bash infra/host/patch/test-os-patch.sh
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
W="$(mktemp -d)"
trap 'rm -rf "$W"' EXIT
mkdir -p "$W/bin"
# 가짜 dnf: upgrade 면 next 를 설치된 목록으로 옮기고(있을 때) dnf_rc 로 끝난다.
cat > "$W/bin/dnf" <<'FAKE'
#!/usr/bin/env bash
echo "$*" >> "$W/dnf.log"
case "$*" in *upgrade*) [ -f "$W/next" ] && mv "$W/next" "$W/rpms"; exit "$(cat "$W/dnf_rc" 2>/dev/null || echo 0)" ;; esac
FAKE
printf '#!/usr/bin/env bash\ncat "$W/rpms"\n' > "$W/bin/rpm"
printf '#!/usr/bin/env bash\necho x >> "$W/reboots"\n' > "$W/bin/fake-reboot"
chmod +x "$W/bin/"*

export W
run() { PATH="$W/bin:$PATH" STATE_DIR="$W/state" LOCK="$W/lock" LOCK_WAIT="${WAIT:-5}" BOOT_ID_FILE="$W/boot" REBOOT=fake-reboot \
  bash "$HERE/os-patch.sh" >"$W/out" 2>&1; }
reboots() { [ -f "$W/reboots" ] && wc -l < "$W/reboots" | tr -d ' ' || echo 0; }
stamped() { [ -f "$W/state/os-patched.at" ] && echo 예 || echo 아니오; }
PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then PASS=$((PASS+1)); echo "  ✓ $1"; else FAIL=$((FAIL+1)); echo "  ✗ $1: 기대 «$3» 실제 «$2»"; sed 's/^/      /' "$W/out"; fi; }

echo boot-1 > "$W/boot"; echo "openssl-1" > "$W/rpms"

run; check "바뀐 것이 없으면 성공" $? 0
check "재부팅하지 않는다" "$(reboots)" 0
check "성공 시각을 남긴다" "$(stamped)" 예
check "최신 저장소의 보안 업데이트만 받는다" "$(grep -c -- '--releasever=latest --security upgrade' "$W/dnf.log")" 1

echo "openssl-2" > "$W/next"; run; check "바뀌었으면 성공" $? 0
check "재부팅한다" "$(reboots)" 1
check "무엇이 바뀌었는지 남긴다" "$(grep -c 'openssl-2' "$W/out")" 1

run; check "재부팅이 안 됐으면 다음에 다시 재부팅한다" "$(reboots)" 2
echo boot-2 > "$W/boot"; run
check "재부팅한 뒤에는 다시 하지 않는다" "$(reboots)" 2

rm "$W/state/os-patched.at"; echo 1 > "$W/dnf_rc"; echo "openssl-3" > "$W/next"; run
check "dnf 가 실패하면 실패로 끝난다" $? 1
check "실패하면 재부팅하지 않는다" "$(reboots)" 2
check "실패하면 성공 시각을 안 남긴다" "$(stamped)" 아니오
rm "$W/dnf_rc"; run
check "다음 성공 때, 실패하며 바뀐 것 때문에 재부팅한다" "$(reboots)" 3

rm "$W/state/os-patched.at"; : > "$W/dnf.log"
exec 8>"$W/lock"; flock 8
WAIT=1 run; check "배포 중이면 실패로 끝난다" $? 1
check "배포 중이면 dnf 를 부르지 않는다" "$(wc -l < "$W/dnf.log" | tr -d ' ')" 0
exec 8>&-

echo "통과 $PASS · 실패 $FAIL"
[ "$FAIL" -eq 0 ]
