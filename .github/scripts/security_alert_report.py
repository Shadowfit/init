#!/usr/bin/env python3
"""열린 Dependabot 보안 경고를 알림 글로 (.github/workflows/security-alerts.yml, 후보 문서 §1-25).

    python security_alert_report.py alerts.json --since 2026-12-24T00:10:00Z --out message.json [--weekly]

- 매일: --since 뒤에 생긴 치명·높음만. 없으면 count 0 (워크플로가 안 보낸다).
- 매주(--weekly): 열린 경고 전부의 개수와 치명·높음 목록. 0건이어도 보낸다 — 안 오면 길이 끊긴 것이다.

🔴 저장소가 공개다. 고치기 전의 경고 목록은 공격할 곳을 알려 주는 셈이라 이슈·실행 요약·로그에 남기지 않는다.
   글은 --out 파일로만 쓰고(→ SNS → Discord), 표준 출력에는 개수만 낸다.

같은 취약점이 여러 파일에 걸리면(requirements.txt·requirements-dev.txt) 한 줄로 묶는다.
⚠️ Claude 선택(사용자 미확정, 2026-12-24): 바로 알리는 등급은 치명·높음, 목록은 최대 12줄.
표준 라이브러리만. 시험: python .github/scripts/test_security_alert_report.py
"""
from __future__ import annotations

import argparse
import json
import re
from datetime import datetime, timezone
from pathlib import Path

ORDER = ["critical", "high", "medium", "low"]
NAME = {"critical": "치명", "high": "높음", "medium": "보통", "low": "낮음"}
MARK = {"critical": "🔴", "high": "🟠"}
URGENT = ("critical", "high")
MAX_LINES = 12
MAX_CHARS = 1800   # alert_forwarder 가 1900자에서 자른다 — 끝의 링크가 잘리지 않게 그보다 짧게


def when(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def clean(text: str, limit: int) -> str:
    """권고문은 남이 쓴 글이다 — Discord 전체 호출(@everyone)·링크 문법이 살아나지 않게 한다."""
    text = re.sub(r"\s+", " ", text or "").replace("@", "＠")
    text = re.sub(r"[`*_\[\]<>|]", "", text).strip()
    return text if len(text) <= limit else text[: limit - 1] + "…"


def group(alerts: list[dict]) -> list[dict]:
    """(취약점, 패키지) 하나에 한 줄. 치명부터, 같은 등급은 오래된 것부터."""
    found: dict[tuple, dict] = {}
    for a in alerts:
        advisory, dep = a["security_advisory"], a["dependency"]
        severity = (a.get("security_vulnerability") or {}).get("severity") or advisory["severity"]
        row = found.setdefault((advisory["ghsa_id"], dep["package"]["name"]), {
            "severity": severity, "package": dep["package"]["name"], "summary": advisory["summary"],
            "fix": None, "areas": set(), "created": when(a["created_at"]), "dev": True,
        })
        fixed = (a.get("security_vulnerability") or {}).get("first_patched_version") or {}
        row["fix"] = row["fix"] or fixed.get("identifier")
        row["areas"].add(dep["manifest_path"].split("/")[0])
        # 가장 늦게 생긴 쪽 기준 — 다른 파일에 새로 걸린 것도 새 경고다.
        row["created"] = max(row["created"], when(a["created_at"]))
        # scope 를 모르는 것(gradle)은 운영으로 본다.
        row["dev"] = row["dev"] and (dep.get("scope") == "development" or "requirements-dev" in dep["manifest_path"])
    return sorted(found.values(), key=lambda r: (ORDER.index(r["severity"]), r["created"], r["package"]))


def line(row: dict, now: datetime, since: datetime | None) -> str:
    fix = f"{clean(row['fix'], 30)} 에서 고쳐짐" if row["fix"] else "고친 판 없음"
    new = "🆕 " if since and row["created"] > since else ""
    where = ", ".join(sorted(row["areas"])) + (" · 개발용" if row["dev"] else "")
    return (f"{MARK[row['severity']]} {new}{clean(row['package'], 60)} ({where}) — {clean(row['summary'], 90)}"
            f" · {fix} · {(now - row['created']).days}일째")


def build(alerts: list[dict], since: datetime, now: datetime, weekly: bool, repo: str) -> dict:
    rows = group(alerts)
    urgent = [r for r in rows if r["severity"] in URGENT]
    fresh = [r for r in urgent if r["created"] > since]
    shown = urgent if weekly else fresh
    if weekly:
        counts = " · ".join(f"{NAME[s]} {n}" for s in ORDER if (n := sum(r["severity"] == s for r in rows)))
        title = f"🛡️ 주간 보안 경고 — 열린 것 {len(rows)}건" + (f" ({counts})" if counts else "")
    else:
        title = f"🛡️ 새 보안 경고 {len(fresh)}건 (치명·높음)"

    tail = f"확인: https://github.com/{repo}/security/dependabot — 안 쓰는 기능이면 이유를 적고 닫는다."
    body: list[str] = []
    for r in shown[:MAX_LINES]:
        text = line(r, now, since if weekly else None)
        if len("\n".join([title, *body, text, "… 외 000건", tail])) > MAX_CHARS:
            break
        body.append(text)
    if len(body) < len(shown):
        body.append(f"… 외 {len(shown) - len(body)}건")
    return {"kind": "security", "count": len(shown), "new": len(fresh), "open": len(rows),
            "text": "\n".join([title, *body, tail])}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("alerts")
    ap.add_argument("--since", required=True, type=when)
    ap.add_argument("--out", required=True)
    ap.add_argument("--repo", default="Shadowfit/init")
    ap.add_argument("--weekly", action="store_true")
    ap.add_argument("--now", type=when, default=datetime.now(timezone.utc))
    a = ap.parse_args()
    pages = json.loads(Path(a.alerts).read_text(encoding="utf-8"))
    # gh api --paginate --slurp 는 쪽마다 배열 하나 — 한 겹 편다.
    alerts = [x for p in pages for x in (p if isinstance(p, list) else [p])]
    out = build(alerts, a.since, a.now, a.weekly, a.repo)
    Path(a.out).write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    print(f"열린 경고 {out['open']}건 · 새 치명·높음 {out['new']}건")


if __name__ == "__main__":
    main()
