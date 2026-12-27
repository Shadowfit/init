#!/usr/bin/env python3
"""백엔드·ai-server 시험이 찍은 로그에 이메일·JWT·세션 nonce 가 있으면 실패한다(§1-21).

    log_pii_check.py --results backend/build/test-results/test
    log_pii_check.py --results ai-server            # pytest 를 -o junit_logging=all 로 돌린 뒤

시험이 지나간 로그만 본다 — 시험이 없는 경로의 로그는 못 잡는다. 찾은 값은 가려서 출력한다.
"""
import argparse
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

PATTERNS = {
    "이메일": re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}"),
    "JWT": re.compile(r"eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*"),
    # nonce 는 모양이 정해져 있지 않아 «이름 = 값» 으로 찍힌 것만 잡는다. nonce=None·nonce=있음 은 값이 아니다.
    "nonce": re.compile(r"nonce['\"]?\s*[=:]\s*['\"]?(?=[\w-]*\d)[\w-]{12,}", re.IGNORECASE),
}


def find(text):
    """[(종류, 가린 줄)]"""
    out = []
    for line in text.splitlines():
        for kind, pattern in PATTERNS.items():
            if pattern.search(line):
                masked = line
                for p in PATTERNS.values():
                    masked = p.sub("***", masked)
                out.append((kind, masked.strip()[:220]))
    return out


def scan(results: Path):
    """(읽은 줄 수, [(시험, 종류, 가린 줄)])"""
    lines, hits = 0, []
    for f in sorted(results.glob("*.xml")):
        root = ET.parse(f).getroot()
        for tag in ("system-out", "system-err"):
            for e in root.iter(tag):
                lines += len((e.text or "").splitlines())
                hits += [(f.stem.removeprefix("TEST-"), kind, line) for kind, line in find(e.text or "")]
    return lines, hits


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--results", type=Path, required=True)
    lines, hits = scan(ap.parse_args().results)
    if not lines:
        print("::error::시험 로그를 한 줄도 읽지 못했다 — 결과 폴더나 XML 형식이 바뀌었으면 이 스크립트를 고칠 것")
        return 1
    print(f"시험 로그 {lines}줄 — 이메일·JWT·nonce 가 찍힌 줄 {len(hits)}개")
    for test, kind, line in hits:
        print(f"::error title=로그에 {kind}::{test}: {line}")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
