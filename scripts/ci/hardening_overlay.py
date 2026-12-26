#!/usr/bin/env python3
"""운영 compose 의 «컨테이너 권한» 설정만 뽑아 dev compose 에 덮을 파일을 만든다.

전체 스택 시험(full-stack-daily.yml)은 소스에서 바로 빌드하려고 dev compose 로 띄운다. 그대로 두면 운영에만 있는 권한 제한이
실제 컨테이너에서 한 번도 시험되지 않는다. 설정을 두 파일에 적으면 어긋나므로 운영 파일에서 뽑아 쓴다.

사용법:  python3 scripts/ci/hardening_overlay.py > hardening.yml   (JSON 이지만 compose 가 그대로 읽는다)
"""
import json
import re
import sys
import tempfile
from pathlib import Path

import check_prod_compose as prod

KEYS = ("cap_drop", "cap_add", "security_opt", "read_only", "tmpfs")
SERVICES = ("mysql", "shadowfit-backend", "shadowfit-ai", "ai-nginx")   # 전체 스택 시험이 띄우는 것


def main():
    text = Path(prod.COMPOSE).read_text(encoding="utf-8")
    prod.REFERENCED.update(re.findall(r"\$\{([A-Z][A-Z0-9_]*)", text))
    with tempfile.TemporaryDirectory() as tmp:
        empty = Path(tmp, "empty.env")
        empty.touch()
        rc, out, err = prod.run_config({n: prod.dummy(n) for n in prod.required_vars(text)}, str(empty))
    if rc != 0:
        sys.exit(f"운영 compose 를 해석하지 못했다: {err.strip()[:300]}")
    services = json.loads(out)["services"]
    overlay = {s: {k: services[s][k] for k in KEYS if services[s].get(k)} for s in SERVICES}
    empty_services = [s for s, v in overlay.items() if not v.get("cap_drop")]
    if empty_services:
        sys.exit(f"권한 설정이 없다: {empty_services} — 덮을 것이 없으면 시험이 의미가 없다")
    json.dump({"services": overlay}, sys.stdout, indent=2)


if __name__ == "__main__":
    main()
