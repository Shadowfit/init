#!/usr/bin/env python3
"""에러 코드 enum 과 문서 대조(§2-10) — ErrorCode.java 와 docs/17-error-codes.md 의 표가 같은지 본다.

앱이 응답의 `code` 로 분기하므로, 코드를 더하고 문서를 잊으면 앱 쪽이 그 코드를 모른다.
코드·이름·HTTP 상태를 비교하고, 문구는 보지 않는다(문구는 바뀌어도 되는 값이다).

    python .github/scripts/error_code_docs_check.py        # 다르면 종료 코드 1
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ENUM = ROOT / "backend/src/main/java/com/shadowfit/global/error/ErrorCode.java"
DOC = ROOT / "docs/17-error-codes.md"

ENUM_ROW = re.compile(r"^\s*([A-Z][A-Z0-9_]*)\(\s*(\d{3})\s*,\s*\"([A-Z]+\d+)\"", re.M)
DOC_ROW = re.compile(r"^\|\s*`([A-Z]+\d+)`\s*`([A-Z][A-Z0-9_]*)`\s*\|\s*\**(\d{3})\**\s*\|", re.M)  # 상태는 **503** 처럼 굵게도 쓴다


def from_enum(text):
    return {code: (name, status) for name, status, code in ENUM_ROW.findall(text)}


def from_doc(text):
    return {code: (name, status) for code, name, status in DOC_ROW.findall(text)}


def compare(enum, doc):
    out = [f"{c} {enum[c][0]}: enum 에는 있는데 문서 표에 없다" for c in sorted(enum.keys() - doc.keys())]
    out += [f"{c} {doc[c][0]}: 문서 표에는 있는데 enum 에 없다" for c in sorted(doc.keys() - enum.keys())]
    out += [f"{c}: enum {enum[c]} ≠ 문서 {doc[c]}" for c in sorted(enum.keys() & doc.keys()) if enum[c] != doc[c]]
    return out


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    enum, doc = from_enum(ENUM.read_text(encoding="utf-8")), from_doc(DOC.read_text(encoding="utf-8"))
    if not enum or not doc:
        print(f"::error::읽은 코드가 없다(enum {len(enum)}, 문서 {len(doc)}) — 표기가 바뀌었으면 이 스크립트를 고칠 것")
        return 1
    problems = compare(enum, doc)
    print(f"에러 코드 enum {len(enum)}개 · 문서 {len(doc)}개 — 다른 것 {len(problems)}개")
    for p in problems:
        print(f"::error file=docs/17-error-codes.md::{p}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
