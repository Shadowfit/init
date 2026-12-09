#!/usr/bin/env python3
"""JaCoCo XML 을 읽어 GitHub 단계 요약(마크다운)을 만든다 — 보고만 한다, 실패시키지 않는다.

사용: python3 .github/scripts/jacoco-summary.py backend/build/reports/jacoco/test/jacocoTestReport.xml
출력: 전체 줄·분기 커버리지 + com.shadowfit 아래 1단계 패키지(controller·service·…)별 표.
보고서가 없으면(컴파일 실패 등) 그 사실만 적고 0 으로 끝난다.
"""
import re
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path


def pct(covered: int, missed: int) -> str:
    total = covered + missed
    return "—" if total == 0 else f"{covered * 100 / total:.1f}%"


def counters(el):
    out = {}
    for c in el.findall("counter"):
        out[c.get("type")] = (int(c.get("covered")), int(c.get("missed")))
    return out


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # 로컬 Windows(cp949)에서도 한글·대시가 깨지지 않게
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("backend/build/reports/jacoco/test/jacocoTestReport.xml")
    if not path.exists():
        print("### 커버리지 (JaCoCo)\n\n보고서가 없습니다 — 테스트가 돌기 전에 실패했을 가능성이 큽니다.")
        return 0

    # JaCoCo XML 은 DOCTYPE 을 단다 — 외부 DTD 를 읽지 않도록 떼고 파싱한다.
    # 보고서는 줄바꿈 없는 한 줄이라 줄 단위가 아니라 정규식으로 뗀다.
    text = path.read_text(encoding="utf-8")
    text = re.sub(r"^\s*<\?xml[^>]*\?>", "", text)
    text = re.sub(r"<!DOCTYPE[^>]*>", "", text, count=1)
    root = ET.fromstring(text)

    total = counters(root)
    groups = defaultdict(lambda: defaultdict(lambda: [0, 0]))
    for pkg in root.findall("package"):
        parts = pkg.get("name").split("/")
        key = parts[2] if len(parts) > 2 and parts[:2] == ["com", "shadowfit"] else pkg.get("name")
        for typ, (cov, mis) in counters(pkg).items():
            groups[key][typ][0] += cov
            groups[key][typ][1] += mis

    line_c, line_m = total.get("LINE", (0, 0))
    br_c, br_m = total.get("BRANCH", (0, 0))
    print("### 커버리지 (JaCoCo) — 보고만, 기준 없음\n")
    print(f"전체 **줄 {pct(line_c, line_m)}** ({line_c:,} / {line_c + line_m:,}) · 분기 {pct(br_c, br_m)} · "
          "생성 코드(gRPC·QueryDSL Q 클래스) 제외\n")
    print("| 패키지 | 줄 | 분기 | 안 탄 줄 |")
    print("|---|---:|---:|---:|")
    rows = sorted(groups.items(), key=lambda kv: -kv[1]["LINE"][1])
    for name, c in rows:
        lc, lm = c["LINE"]
        bc, bm = c["BRANCH"]
        print(f"| `{name}` | {pct(lc, lm)} | {pct(bc, bm)} | {lm:,} |")
    print("\n안 탄 줄이 많은 순. 자세한 것은 아티팩트 `backend-test-report` 의 `jacoco/index.html`.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
