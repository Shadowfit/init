#!/usr/bin/env python3
"""앱 번들 크기(§6-14) — `expo export` 결과를 재고, 저장해 둔 main 의 값과 비교한다.

    bundle_size.py --dist frontend/dist --out size.json [--base base.json]

js 는 앱이 켜질 때 읽는 Hermes 바이트코드, assets 는 그림·글꼴 등. 알리기만 하고 막지 않는다.
⚠️ Claude 선택(사용자 미확정, 2026-12-23): 5% 넘게 늘면 경고. 재서 정한 값이 아니다.
"""
import argparse
import json
import os
import sys
from pathlib import Path

WARN_RATIO = 0.05


def measure(dist: Path):
    js = assets = 0
    for f in dist.rglob("*"):
        if not f.is_file():
            continue
        if f.suffix in (".hbc", ".js", ".bundle"):
            js += f.stat().st_size
        elif f.name != "metadata.json" and f.suffix != ".map":
            assets += f.stat().st_size
    return {"js": js, "assets": assets}


def report(now, base):
    kb = lambda n: f"{n / 1024:,.0f} KB"
    lines = ["## 앱 번들 크기 (android)", "", "| | main | 이번 | 차이 |", "|---|---|---|---|"]
    warns = []
    for key, label in (("js", "코드"), ("assets", "그림·글꼴")):
        if not base:
            lines.append(f"| {label} | — | {kb(now[key])} | 비교할 main 값이 아직 없다 |")
            continue
        diff = now[key] - base[key]
        ratio = diff / base[key] if base[key] else (1.0 if diff else 0.0)
        lines.append(f"| {label} | {kb(base[key])} | {kb(now[key])} | {'+' if diff >= 0 else '-'}{kb(abs(diff))} ({ratio:+.1%}) |")
        if ratio > WARN_RATIO:
            warns.append(f"앱 {label} 크기가 main 보다 {ratio:.1%} 늘었다 ({kb(base[key])} → {kb(now[key])})")
    return "\n".join(lines) + "\n", warns


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--dist", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--base", type=Path)
    a = ap.parse_args()
    now = measure(a.dist)
    if not now["js"]:
        print(f"::error::{a.dist} 에 번들이 없다 — expo export 결과 구조가 바뀌었으면 이 스크립트를 고칠 것")
        return 1
    base = json.loads(a.base.read_text(encoding="utf-8")) if a.base and a.base.exists() else None
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(json.dumps(now), encoding="utf-8")
    text, warns = report(now, base)
    print(text)
    if p := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(p, "a", encoding="utf-8") as f:
            f.write(text)
    for w in warns:
        print(f"::warning title=앱 번들 크기::{w}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
