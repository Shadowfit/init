#!/usr/bin/env python3
"""앱 최소 버전을 정하고 지운다. 운영 서버에서 root 로 돌린다. 순서는 docs/48-maintenance.md.

    app_version.py set 1.2.0            # Android·iOS 둘 다
    app_version.py set android 1.2.0    # 한쪽만(다른 쪽 값은 그대로)
    app_version.py show
    app_version.py clear

이보다 낮은 앱은 업데이트 화면만 보인다. 새 버전이 스토어에 실제로 올라간 뒤에만 올린다.
파일(app-version.json)은 앞단(Caddy)이 그대로 내보낸다. 파일이 없으면 아무도 막지 않는다.
"""
import json
import os
import re
import sys
from pathlib import Path

FILE = Path(os.environ.get("STATUS_DIR", "/mnt/shadowfit/status")) / "app-version.json"
PLATFORMS = ("android", "ios")
# 앱(frontend/utils/appVersion.ts)이 읽는 형식과 같아야 한다
VERSION = re.compile(r"[0-9]+(\.[0-9]+){0,2}")


def read():
    return json.loads(FILE.read_text(encoding="utf-8")) if FILE.exists() else {}


def write(platforms, version):
    if not VERSION.fullmatch(version):
        raise SystemExit(f"버전은 1.2.0 꼴로 쓴다: {version}")
    body = read() | {p: version for p in platforms}
    FILE.parent.mkdir(parents=True, exist_ok=True)
    # 앱이 반쯤 쓰인 파일을 읽지 않게 옆에 쓰고 바꿔 끼운다
    tmp = FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(body), encoding="utf-8")
    tmp.chmod(0o644)
    tmp.replace(FILE)
    show()


def show():
    print(FILE.read_text(encoding="utf-8") if FILE.exists() else "최소 버전 없음")


def main(argv):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    match argv:
        case ["set", version]:
            write(PLATFORMS, version)
        case ["set", platform, version] if platform in PLATFORMS:
            write((platform,), version)
        case ["show"]:
            show()
        case ["clear"]:
            FILE.unlink(missing_ok=True)
            show()
        case _:
            raise SystemExit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
