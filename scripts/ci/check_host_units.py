#!/usr/bin/env python3
"""호스트의 systemd 작업(infra/host/systemd/*.service)이 모두 격리 설정·제한 시간·실패 알림을 갖고 있는지 본다 — docs/19-deployment.md §5-2·§6.3.

실제로 그 설정에서 작업이 도는지는 infra/host/systemd/test-units.sh 가 본다. 여기는 빠뜨린 것만 빨리 잡는다.
사용법:  python3 scripts/ci/check_host_units.py [폴더]
"""
import re
import sys
from pathlib import Path

UNITS = Path(sys.argv[1] if len(sys.argv) > 1 else "infra/host/systemd")
REQUIRED = {
    "NoNewPrivileges": "yes", "ProtectSystem": "strict", "ProtectHome": "tmpfs", "PrivateTmp": "yes", "PrivateDevices": "yes",
    "ProtectKernelTunables": "yes", "ProtectKernelModules": "yes", "ProtectKernelLogs": "yes", "ProtectControlGroups": "yes",
    "ProtectClock": "yes", "ProtectHostname": "yes", "RestrictNamespaces": "yes", "RestrictRealtime": "yes",
    "RestrictSUIDSGID": "yes", "LockPersonality": "yes", "RestrictAddressFamilies": "AF_UNIX AF_INET AF_INET6 AF_NETLINK",
    "SystemCallArchitectures": "native", "SystemCallFilter": "@system-service", "SystemCallErrorNumber": "EPERM", "UMask": "0077",
}
# 작업마다 허용한 리눅스 권한과 쓰기 폴더. 여기 없는 작업은 권한 0개·쓰기 폴더 없음이어야 한다. 늘리려면 이유를 확인하고 여기도 고친다.
CAPS = {"binlog-ship": "CAP_DAC_READ_SEARCH", "slowlog-rotate": "CAP_DAC_OVERRIDE", "imds-guard": "CAP_NET_ADMIN"}
WRITABLE = {"backup": "/var/backups/shadowfit", "slowlog-rotate": "/mnt/shadowfit/mysql"}


# 격리하지 않는 작업. os-patch 는 /usr·/boot·/etc 를 바꾸는 것이 일이라 읽기 전용으로는 돌 수 없다. 여기에 더하기 전에 정말 그런지 본다.
UNCONFINED = {"os-patch"}

# 실패를 CloudWatch 알람이 잡는 작업과 그 알람(infra/terraform 의 이름). 이 작업들은 OnFailure 를 걸지 않는다 — 같은 일로 두 번 울린다.
# 여기 없는 작업은 OnFailure=shadowfit-job-failed@%N.service 가 있어야 한다.
ALARMS = {"backup": "backup-missing", "binlog-ship": "binlog-ship-missing", "files-backup": "files-backup-missing",
          "restore-verify": "restore-verify-stale", "os-patch": "os-patch-stale", "outbox-metric": "outbox-metric-missing"}
NOTIFIER = "job-failed@"   # 알림 자신. 여기에 OnFailure 를 걸면 알림이 알림을 부른다
ALARM_FILES = Path("infra/terraform")


def section(path, wanted="Service"):
    out, inside = {}, False
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line.startswith("["):
            inside = line == f"[{wanted}]"
        elif inside and "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            out.setdefault(key, []).append(value)
    return out


def problems(path):
    name = path.stem.removeprefix("shadowfit-")
    have = section(path)
    # oneshot 은 적지 않으면 제한이 없다 — 한 번 멈추면 다음 타이머도 영영 안 돈다. 0 도 «제한 없음» 이다.
    if not re.fullmatch(r"[1-9]\d*(min|h)", "".join(have.get("TimeoutStartSec", []))):
        yield f"TimeoutStartSec 를 분(min)이나 시간(h)으로 적는다(지금 {have.get('TimeoutStartSec') or '없음'})"
    on_failure = section(path, "Unit").get("OnFailure")
    want = None if name in ALARMS or name == NOTIFIER else ["shadowfit-job-failed@%N.service"]
    if on_failure != want:
        yield f"OnFailure 는 {want[0] if want else "없음"} 이어야 한다(지금 {on_failure or '없음'})"
    if name in ALARMS and f'"${{var.name}}-{ALARMS[name]}"' not in "".join(
            p.read_text(encoding="utf-8") for p in ALARM_FILES.glob("*.tf")):
        yield f"알람 {ALARMS[name]} 이 {ALARM_FILES} 에 없다"
    if name in UNCONFINED:
        return
    for key, want in REQUIRED.items():
        if have.get(key) != [want]:
            yield f"{key}={want} 이어야 한다(지금 {have.get(key) or '없음'})"
    for key, table in (("CapabilityBoundingSet", CAPS), ("ReadWritePaths", WRITABLE)):
        want = [table[name]] if name in table else ([""] if key == "CapabilityBoundingSet" else None)
        if have.get(key) != want:
            yield f"{key} 가 허용 목록과 다르다: {have.get(key) or '없음'} · 기대 {want or '없음'}"


def main():
    units = sorted(UNITS.glob("shadowfit-*.service"))
    if not units:
        sys.exit(f"{UNITS} 에 유닛이 없다")
    failed = 0
    for path in units:
        found = list(problems(path))
        failed += bool(found)
        note = " (격리 안 함 — 허용 목록)" if path.stem.removeprefix("shadowfit-") in UNCONFINED else ""
        print(f"  {'✗' if found else '✓'} {path.name}{note}" + "".join(f"\n      {p}" for p in found))
    if failed:
        sys.exit(f"실패 {failed}개")
    print("통과")


if __name__ == "__main__":
    main()
