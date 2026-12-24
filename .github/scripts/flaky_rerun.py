#!/usr/bin/env python3
"""실패한 백엔드 시험을 한 번만 더 돌려 «다시 돌리니 통과» 한 것을 기록한다(§6-10).

결과를 바꾸지 않는다 — 잡은 이미 실패했고 그대로 실패로 남는다. 코드가 틀린 것인지 시험이 불안정한 것인지만 알려 준다.

    flaky_rerun.py --results backend/build/test-results/test      # 요약은 GITHUB_STEP_SUMMARY 로도 나간다

실패가 MAX 개를 넘으면 돌리지 않는다: 불안정이 아니라 어딘가 크게 깨진 것이다.
⚠️ Claude 선택(사용자 미확정, 2026-12-23): MAX = 10. 근거가 되는 측정은 없다.
"""
import argparse
import os
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

MAX = 10


def failed(results: Path):
    """실패한 {(클래스, 메서드)}. 매개변수 시험의 «[1] …» 표시는 떼어 메서드로 묶는다."""
    out = set()
    for f in results.glob("*.xml"):
        for case in ET.parse(f).getroot().iter("testcase"):
            if case.find("failure") is not None or case.find("error") is not None:
                name = case.get("name", "").split("(")[0].split("[")[0].strip()
                out.add((case.get("classname", ""), name))
    return out


def summary(before, after):
    flaky = sorted(before - after)
    lines = ["## 실패한 시험을 한 번 더 돌린 결과", "", "| 시험 | 다시 돌리니 |", "|---|---|"]
    lines += [f"| `{c}.{m}` | {'⚠️ 통과 — 불안정한 시험' if (c, m) in flaky else '또 실패'} |" for c, m in sorted(before)]
    return "\n".join(lines) + "\n", flaky


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--results", type=Path, required=True)
    a = ap.parse_args()
    before = failed(a.results)
    if not before or len(before) > MAX:
        print(f"실패 {len(before)}개 — 다시 돌리지 않는다(1~{MAX}개일 때만)")
        return 0
    # 표시 이름(@DisplayName)이 XML 에 들어오는 시험이 있어 메서드가 아니라 클래스로 고른다.
    classes = sorted({c for c, _ in before})
    cmd = ["./gradlew", ":backend:test", "-x", "jacocoTestReport"] + [x for c in classes for x in ("--tests", c)]
    subprocess.run(cmd, check=False)
    ran = {f.stem.removeprefix("TEST-") for f in a.results.glob("*.xml")}
    if not set(classes) <= ran:
        print("::warning::다시 돌린 결과 파일이 없다 — 불안정 여부를 판단하지 못했다")
        return 0
    text, flaky = summary(before, failed(a.results))
    print(text)
    if p := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(p, "a", encoding="utf-8") as f:
            f.write("\n" + text)
    for c, m in flaky:
        print(f"::warning title=불안정한 시험::{c}.{m} — 실패했다가 다시 돌리니 통과했다")
    return 0


if __name__ == "__main__":
    sys.exit(main())
