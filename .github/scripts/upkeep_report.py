#!/usr/bin/env python3
"""월간 점검 — 지원이 끝나 가는 버전(§1-28)과 오래 열린 결정 문서(§6-18)를 찾아 마크다운으로 낸다.

    python .github/scripts/upkeep_report.py --out report.md          # 할 일이 있으면 종료 코드 10, 없으면 0
    python .github/scripts/upkeep_report.py --out report.md --today 2027-01-01

- 버전은 따로 적어 두지 않고 **실제 파일에서 읽는다**(Dockerfile·compose·build.gradle·package.json).
  목록을 손으로 관리하면 업그레이드 때마다 또 하나 고쳐야 할 곳이 생긴다. 못 읽으면 조용히 빼지 않고 보고서에 적는다.
- 지원 종료일은 https://endoflife.date/api/<제품>.json 에서 받는다(인증 없음, 보내는 것은 제품 이름뿐).
- 90일 넘은 측정을 인용하는 문서(§6-11, loadtest/results_meta.py)와 없어진 외부 링크(§6-15, external_links_check.py)도 함께 낸다.
- 결정 문서는 머리말의 «상태:» 줄이 열린 모양이고, 머리말에 적힌 가장 늦은 날짜가 STALE_DAYS 보다 오래된 것.

⚠️ Claude 선택(사용자 미확정, 2026-12-23): EOL 180일 전부터 알림, 결정 문서 90일 — 후보 문서 §1-28·§6-18 에 적힌 값 그대로다.
표준 라이브러리만 쓴다. 시험: python .github/scripts/test_upkeep_report.py
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(Path(__file__).parent), str(ROOT / "loadtest")]
import external_links_check  # noqa: E402
import results_meta  # noqa: E402

EOL_WITHIN_DAYS = 180
STALE_DAYS = 90

# (보이는 이름, endoflife.date 제품, 파일, 버전을 잡는 정규식 — 첫 그룹이 주기(cycle)로 쓰인다)
SOURCES = [
    ("Java (backend)", "eclipse-temurin", "backend/Dockerfile", r"^FROM eclipse-temurin:(\d+)"),
    ("Spring Boot", "spring-boot", "backend/build.gradle", r"org\.springframework\.boot'\s+version\s+'(\d+\.\d+)"),
    ("Python (ai-server)", "python", "ai-server/Dockerfile", r"^FROM python:(\d+\.\d+)"),
    ("Node (admin-web 빌드)", "nodejs", "admin-web/Dockerfile", r"^FROM node:(\d+)"),
    ("React Native", "react-native", "frontend/package.json", r'"react-native":\s*"[~^]?(\d+\.\d+)'),
    ("MySQL", "mysql", "docker-compose.prod.yml", r"image:\s*mysql:(\d+\.\d+)"),
    ("nginx", "nginx", "docker-compose.prod.yml", r"image:\s*nginx:(\d+\.\d+)"),
    ("Caddy (admin-web)", "caddy", "admin-web/Dockerfile", r"^FROM caddy:(\d+)"),
]

OPEN = re.compile(r"미확정|미결정|결정 전|결정 안|후보|분석/추천|분석·추천|제안|보류|진행 중|검토")
CLOSED = re.compile(r"CLOSED|✅|채택 확정|결정됨|구현 완료|구현됨|폐기|기각|종결|새 결정 없음|새로 확정한 것 없음")
# 상태의 **첫 마디**가 완료·확정이면 끝난 문서다. 뒤에 «잔여 미결정 4건» 처럼 붙는 글에 끌려가지 않게 앞만 본다.
CLOSED_LEAD = re.compile(r"^[^—.(]*(완료|확정)")
DATE = re.compile(r"(20\d\d)-(\d\d)-(\d\d)")


def read_versions(root: Path):
    """[(이름, 제품, 주기 또는 None, 파일)]"""
    out = []
    for name, product, rel, pattern in SOURCES:
        p = root / rel
        m = re.search(pattern, p.read_text(encoding="utf-8"), re.M) if p.exists() else None
        out.append((name, product, m.group(1) if m else None, rel))
    return out


def fetch_cycles(product: str):
    req = urllib.request.Request(
        f"https://endoflife.date/api/{product}.json", headers={"User-Agent": "upkeep-report/1.0"}
    )
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def eol_of(cycles, version: str):
    """지원 종료일(date) · True(이미 끝남) · False(정해진 날 없음) · None(그 주기를 못 찾음)"""
    for c in cycles:
        if str(c.get("cycle")) == version:
            eol = c.get("eol")
            return date.fromisoformat(eol) if isinstance(eol, str) else eol
    return None


def eol_rows(versions, today: date, fetch=fetch_cycles):
    """(알릴 줄, 확인하지 못한 줄)"""
    due, unknown = [], []
    for name, product, version, rel in versions:
        if version is None:
            unknown.append(f"{name}: `{rel}` 에서 버전을 못 읽었다 — SOURCES 의 정규식을 고칠 것")
            continue
        try:
            eol = eol_of(fetch(product), version)
        except (OSError, ValueError) as e:
            unknown.append(f"{name} {version}: endoflife.date 조회 실패({type(e).__name__})")
            continue
        if eol is None:
            unknown.append(f"{name} {version}: endoflife.date 에 이 버전이 없다")
        elif eol is True:
            due.append((name, version, "이미 끝남", rel))
        elif eol is not False and eol <= today + timedelta(days=EOL_WITHIN_DAYS):
            days = (eol - today).days
            due.append((name, version, f"{eol} ({'%d일 남음' % days if days >= 0 else '%d일 지남' % -days})", rel))
    return due, unknown


def stale_decisions(folder: Path, today: date):
    """[(파일 이름, 가장 늦은 날짜, 상태 줄)] — 오래된 것부터"""
    out = []
    for md in sorted(folder.glob("*.md")):
        if md.name == "README.md":
            continue
        head = md.read_text(encoding="utf-8", errors="replace").splitlines()[:15]
        status = next((l for l in head if re.match(r"[>\-*\s]*상태\**\s*:", l)), None)
        if not status:
            continue
        lead = re.sub(r"미확정", "", re.sub(r"^[>\-*\s]*상태\**\s*:", "", status))
        if CLOSED.search(status) or CLOSED_LEAD.search(lead) or not OPEN.search(status):
            continue
        dates = []
        for m in DATE.finditer("\n".join(head)):
            try:
                dates.append(date(*map(int, m.groups())))
            except ValueError:
                pass
        # 미래 날짜(예정일)는 «마지막으로 손댄 날» 이 아니다.
        dates = [d for d in dates if d <= today]
        if dates and (today - max(dates)).days > STALE_DAYS:
            text = re.sub(r"\s+", " ", re.sub(r"^[>\-*\s]*상태\**\s*:", "", status)).strip().replace("|", "\\|")
            out.append((md.name, max(dates), text[:120]))
    return sorted(out, key=lambda r: r[1])


def render(due, unknown, stale, measures=(), links=()) -> str:
    lines = []
    if due:
        lines += [f"## 지원이 끝났거나 {EOL_WITHIN_DAYS}일 안에 끝나는 것", "", "| 이름 | 버전 | 지원 종료 | 고칠 파일 |", "|---|---|---|---|"]
        lines += [f"| {n} | {v} | {e} | `{r}` |" for n, v, e, r in due] + [""]
    if unknown:
        lines += ["## 확인하지 못한 것", ""] + [f"- {u}" for u in unknown] + [""]
    if stale:
        lines += [f"## 상태가 열린 채 {STALE_DAYS}일 넘은 결정 문서", "",
                  "결정이 끝났으면 상태 줄을 고치고, 안 할 일이면 닫는다.", "", "| 문서 | 마지막 날짜 | 상태 |", "|---|---|---|"]
        lines += [f"| `docs/decisions/{n}` | {d} | {s} |" for n, d, s in stale] + [""]
    if measures:
        lines += ["## 90일 넘은 측정을 인용하는 문서", "",
                  "숫자를 지금도 근거로 쓰면 다시 재거나 «그때 값» 임을 적는다. 전체는 `python loadtest/results_meta.py stale`.", "",
                  "| 잰 날 | 측정 | 인용한 문서 수 |", "|---|---|---|"]
        docs = {}
        for doc, name, day in measures:
            docs.setdefault((day, name), []).append(doc)
        lines += [f"| {day} | {name} | {len(d)} |" for (day, name), d in list(docs.items())[:20]]
        lines += ["", f"오래된 것부터 20개만 적었다. 모두 {len(docs)}개."] if len(docs) > 20 else []
        lines += [""]
    if links:
        lines += ["## 없어진 외부 링크", "", "| 주소 | 이유 | 있는 곳 |", "|---|---|---|"]
        lines += [f"| {u} | {why} | {', '.join(f'`{w}`' for w in where[:3])}{' …' if len(where) > 3 else ''} |" for u, why, where in links] + [""]
    return "\n".join(lines) if lines else "점검할 것이 없다.\n"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--today", type=date.fromisoformat, default=date.today())
    a = ap.parse_args()
    due, unknown = eol_rows(read_versions(ROOT), a.today)
    stale = stale_decisions(ROOT / "docs" / "decisions", a.today)
    measures = results_meta.stale(ROOT, a.today)
    links, unsure, total = external_links_check.check(ROOT)
    Path(a.out).write_text(render(due, unknown, stale, measures, links), encoding="utf-8")
    print(f"외부 링크 {total}개 중 없어짐 {len(links)} · 확인 못 함 {unsure} / 오래된 측정 인용 {len(measures)}")
    print(f"EOL {len(due)} · 확인 못 함 {len(unknown)} · 오래 열린 결정 문서 {len(stale)}")
    return 10 if (due or unknown or stale or measures or links) else 0


if __name__ == "__main__":
    sys.exit(main())
