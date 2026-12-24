#!/usr/bin/env python3
"""jest 의 coverage-summary.json 을 읽어 GitHub 단계 요약(마크다운)을 만든다 — 보고만 한다, 실패시키지 않는다(§6-5).

사용: python3 .github/scripts/jest_coverage_summary.py frontend/coverage/coverage-summary.json frontend
출력: 앱 전체 줄·분기 커버리지 + 폴더별 표. 백엔드의 jacoco-summary.py 와 같은 모양이다.
보고서가 없으면(시험이 돌기 전에 실패 등) 그 사실만 적고 0 으로 끝난다.

node 로 도는 시험(*.test.cjs, lib/motion/run-tests.cjs)이 맡는 파일은 표에서 뺀다. jest 는 그 시험을 모르므로
그대로 두면 시험이 있는 파일이 0% 로 보인다. 뺀 파일 수는 적는다.
"""
from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path


def pct(covered: int, total: int) -> str:
    return "—" if total == 0 else f"{covered * 100 / total:.1f}%"


def tested_by_node(rel: Path, root: Path) -> bool:
    """옆에 같은 이름의 .test.cjs 가 있거나 3D 비교 라이브러리(lib/motion)면 node 시험 몫이다."""
    return rel.parts[:2] == ("lib", "motion") or (root / rel).with_name(f"{rel.stem}.test.cjs").exists()


def folder_of(rel: Path) -> str:
    return "/".join(rel.parts[:-1][:2]) or "."


def summarize(report: dict, root: Path) -> str:
    groups: dict[str, dict[str, list[int]]] = defaultdict(lambda: {"lines": [0, 0], "branches": [0, 0]})
    skipped = 0
    for name, counts in report.items():
        if name == "total":
            continue
        rel = Path(name).resolve().relative_to(root.resolve())
        if tested_by_node(rel, root):
            skipped += 1
            continue
        for kind, sums in groups[folder_of(rel)].items():
            sums[0] += counts[kind]["covered"]
            sums[1] += counts[kind]["total"]

    def total(kind: str) -> tuple[int, int]:
        return sum(g[kind][0] for g in groups.values()), sum(g[kind][1] for g in groups.values())

    lines, branches = total("lines"), total("branches")
    out = [
        "### 앱 커버리지 (jest) — 보고만, 기준 없음",
        "",
        f"전체 **줄 {pct(*lines)}** ({lines[0]:,} / {lines[1]:,}) · 분기 {pct(*branches)}",
        "",
        f"node 시험(`*.test.cjs`, `lib/motion`)이 맡는 파일 {skipped}개는 jest 가 재지 못해 뺐다.",
        "",
        "| 폴더 | 줄 | 분기 | 안 탄 줄 |",
        "|---|---:|---:|---:|",
    ]
    for name, g in sorted(groups.items(), key=lambda kv: kv[1]["lines"][0] - kv[1]["lines"][1]):
        missed = g["lines"][1] - g["lines"][0]
        out.append(f"| `{name}` | {pct(*g['lines'])} | {pct(*g['branches'])} | {missed:,} |")
    out += ["", "안 탄 줄이 많은 순."]
    return "\n".join(out)


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # 로컬 Windows(cp949)에서도 한글·대시가 깨지지 않게
    path, root = Path(sys.argv[1]), Path(sys.argv[2])
    if not path.exists():
        print("### 앱 커버리지 (jest)\n\n보고서가 없습니다 — 시험이 돌기 전에 실패했을 가능성이 큽니다.")
        return 0
    print(summarize(json.loads(path.read_text(encoding="utf-8")), root))
    return 0


if __name__ == "__main__":
    sys.exit(main())
