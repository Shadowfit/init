#!/usr/bin/env bash
# 서버(Amazon Linux 2023)의 보안 업데이트를 받고, 바뀐 것이 있으면 재부팅한다. shadowfit-os-patch.timer 가 매주 부른다.
# docs/decisions/automation-and-data-pipeline-candidates.md §1-1
#
# 왜 --releasever=latest 인가: AL2023 은 저장소가 «처음 깔린 날의 버전» 에 묶여 있다. 그냥 dnf upgrade 는 새 패치를 못 본다.
# 왜 보안 업데이트만인가: 매주 저절로 바뀌는 범위를 줄인다. 기능 업데이트는 사람이 한다. (Claude 선택, 사용자 미확정)
# 왜 재부팅인가: 커널만이 아니라 openssl·glibc 도 이미 떠 있는 프로세스는 옛것을 쥐고 있다. 재부팅하면 API 가 44~54초
#   끊기고 스스로 돌아온다(loadtest/results/ops-lab-e6-reboot-2026-12-27).
# 컨테이너 이미지 안의 패키지는 여기서 안 바뀐다 — 이미지는 Dependabot 과 image-scan-weekly.yml 이 맡는다.
#
# 끝까지 성공하면 os-patched.at 에 시각을 남긴다. 호스트 지표가 지난 날수를 올리고, 15일이 되면 os-patch-stale 알람이 운다.
# 실패가 아니라 «성공이 없음» 을 보므로 아예 안 돈 것도 잡힌다.
#
# 시험용 환경 변수: STATE_DIR · LOCK · LOCK_WAIT · BOOT_ID_FILE · REBOOT (test-os-patch.sh)
set -euo pipefail

STATE_DIR="${STATE_DIR:-/var/lib/shadowfit}"
LOCK="${LOCK:-/opt/shadowfit/deploy.lock}"
LOCK_WAIT="${LOCK_WAIT:-1800}"
BOOT_ID_FILE="${BOOT_ID_FILE:-/proc/sys/kernel/random/boot_id}"
REBOOT="${REBOOT:-systemctl reboot}"

log() { echo "[os-patch] $*"; }

mkdir -p "$STATE_DIR"
# 배포와 같은 잠금 — 배포 도중에 재부팅하지 않는다. 우리가 쥔 동안 시작한 배포는 «진행 중» 으로 바로 끝난다.
exec 9>"$LOCK"
flock -w "$LOCK_WAIT" 9 || { log "배포가 끝나지 않아 이번 주는 건너뛴다" >&2; exit 1; }

boot="$(cat "$BOOT_ID_FILE")"
pending="$STATE_DIR/os-reboot-pending"   # 패키지를 바꾼 부팅의 ID. 지금 부팅과 같으면 아직 재부팅을 안 한 것이다

before="$(rpm -qa | sort)"
rc=0
dnf -y --releasever=latest --security upgrade || rc=$?
after="$(rpm -qa | sort)"
if [ "$before" != "$after" ]; then
  # dnf 가 실패했어도 바뀐 것이 있으면 적어 둔다 — 다음 주에 바꿀 것이 없더라도 재부팅은 한다.
  echo "$boot" > "$pending"
  log "바뀐 패키지:"
  comm -13 <(echo "$before") <(echo "$after") | sed 's/^/  /'
fi
if [ "$rc" -ne 0 ]; then
  log "dnf 가 실패했다(종료 코드 $rc) — 재부팅하지 않는다" >&2
  exit 1
fi
dnf -q clean packages || true

date +%s > "$STATE_DIR/os-patched.at"
if [ "$(cat "$pending" 2>/dev/null || true)" = "$boot" ]; then
  log "재부팅한다"
  # shellcheck disable=SC2086 # 명령과 인자로 펼친다
  $REBOOT
else
  rm -f "$pending"
  log "바뀐 것이 없다 — 재부팅하지 않는다"
fi
