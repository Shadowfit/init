#!/usr/bin/env python3
"""운영 compose 의 «컨테이너 권한»과 네트워크 분리 설정만 뽑아 dev compose 에 덮을 파일을 만든다.

전체 스택 시험(full-stack-daily.yml)은 소스에서 바로 빌드하려고 dev compose 로 띄운다. 그대로 두면 운영에만 있는 제한이
실제 컨테이너에서 한 번도 시험되지 않는다. 설정을 두 파일에 적으면 어긋나므로 운영 파일에서 뽑아 쓴다.

사용법:  python3 scripts/ci/hardening_overlay.py > hardening.yml   (JSON 모양에 compose 의 !override 표시만 더한 것)
"""
import json
import re
import sys
import tempfile
from pathlib import Path

import check_prod_compose as prod

KEYS = ("cap_drop", "cap_add", "security_opt", "read_only", "tmpfs")
# 전체 스택 시험이 띄우는 dev 서비스 → 설정을 뽑아 올 운영 서비스. 운영에서는 앞단(edge)이 ai-nginx 일까지 한다.
SERVICES = {"mysql": "mysql", "shadowfit-backend": "shadowfit-backend", "shadowfit-ai": "shadowfit-ai", "ai-nginx": "edge"}


def main():
    text = Path(prod.COMPOSE).read_text(encoding="utf-8")
    prod.REFERENCED.update(re.findall(r"\$\{([A-Z][A-Z0-9_]*)", text))
    with tempfile.TemporaryDirectory() as tmp:
        empty = Path(tmp, "empty.env")
        empty.touch()
        rc, out, err = prod.run_config({n: prod.dummy(n) for n in prod.required_vars(text)}, str(empty))
    if rc != 0:
        sys.exit(f"운영 compose 를 해석하지 못했다: {err.strip()[:300]}")
    cfg = json.loads(out)
    services = cfg["services"]
    overlay = {s: {k: services[src][k] for k in KEYS if services[src].get(k)} for s, src in SERVICES.items()}
    empty_services = [s for s, v in overlay.items() if not v.get("cap_drop")]
    if empty_services:
        sys.exit(f"권한 설정이 없다: {empty_services} — 덮을 것이 없으면 시험이 의미가 없다")
    # 네트워크는 이름과 internal 만 옮긴다. 그대로 덮으면 dev 의 네트워크가 «추가로» 남아 나뉘지 않으므로 서비스 쪽은 통째로 바꾼다.
    for name, body in overlay.items():
        body["networks"] = {n: None for n in services[SERVICES[name]]["networks"]}
    networks = {n: {"internal": bool(v.get("internal"))} for n, v in cfg["networks"].items()}
    text = json.dumps({"services": overlay}, indent=2).replace('"networks": {', '"networks": !override {')
    print(text[:text.rindex("}")].rstrip() + ',\n  "networks": ' + json.dumps(networks) + "\n}")


if __name__ == "__main__":
    main()
