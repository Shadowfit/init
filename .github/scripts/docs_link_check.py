#!/usr/bin/env python3
"""문서 검사(§6-15) — 깨진 상대 링크와 색인에 없는 decisions 문서를 찾는다.

    python .github/scripts/docs_link_check.py          # 문제 있으면 종료 코드 1
    python .github/scripts/docs_link_check.py --list   # 찾은 것을 전부 나열(정리할 때)

검사하는 것
- docs/ 아래 모든 .md 의 인라인 링크 `[글](대상)` 와 `<img src="대상">` 중 **상대 경로**가 실제로 있는지.
  `http(s)://`·`mailto:`·`#앵커` 만 있는 링크는 건너뛴다(외부 URL 은 불안정해서 PR 을 막지 않는다).
  `/` 로 시작하면 레포 루트 기준(GitHub 과 같다). `#앵커`·`?쿼리` 는 떼고 파일만 본다.
  코드 블록(``` … ```)과 인라인 코드(` … `) 안의 링크 모양은 예시라서 세지 않는다.
- docs/decisions/*.md 가 docs/decisions/README.md 색인에 링크돼 있는지. 색인을 손으로 관리해서
  새 문서를 넣고 색인을 잊는 일이 반복됐다(2026-12-09 기준 28개).

외부 패키지 없이 표준 라이브러리만 쓴다 — CI 에서 설치 단계가 필요 없다.
"""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs"
DECISIONS = DOCS / "decisions"
INDEX = DECISIONS / "README.md"

FENCE = re.compile(r"^\s*(```|~~~)")
INLINE_CODE = re.compile(r"`[^`\n]*`")
# [글](대상) — 대상 안의 괄호 한 겹까지 허용하고, 뒤의 "제목" 은 뗀다. 이미지 ![..](..) 도 같은 모양이다.
LINK = re.compile(r"\[(?:[^\[\]]|\[[^\]]*\])*\]\(\s*<?([^()\s>]+(?:\([^()]*\)[^()\s>]*)*)>?(?:\s+[\"'][^)]*[\"'])?\s*\)")
IMG_SRC = re.compile(r"<img\s[^>]*src=[\"']([^\"']+)[\"']", re.IGNORECASE)
SKIP_SCHEMES = ("http://", "https://", "mailto:", "tel:", "data:", "ftp://")


def links_in(text: str):
    """(줄 번호, 대상) — 코드 블록과 인라인 코드는 뺀다."""
    in_fence = False
    for no, line in enumerate(text.splitlines(), 1):
        if FENCE.match(line):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        line = INLINE_CODE.sub("", line)
        for m in LINK.finditer(line):
            yield no, m.group(1)
        for m in IMG_SRC.finditer(line):
            yield no, m.group(1)


def resolve(md: Path, target: str) -> Path | None:
    """확인할 파일 경로. 검사 대상이 아니면 None."""
    target = target.strip()
    if not target or target.startswith("#") or target.lower().startswith(SKIP_SCHEMES):
        return None
    path = unquote(re.split(r"[#?]", target, maxsplit=1)[0])
    if not path:
        return None
    if path.startswith("/"):
        return ROOT / path.lstrip("/")
    return (md.parent / path)


_LISTING: dict[str, set[str]] = {}


def exists_exact(p: Path) -> bool:
    """대소문자까지 같은 파일이 있는가. Windows·macOS 는 대소문자를 무시해서 `Exercise/` 도 «있다» 고 하지만,
    GitHub(리눅스)에서는 깨진 링크다 — 로컬에서 통과하고 CI 에서만 실패하는 일을 막는다(2026-12-10 실제로 2건)."""
    full = Path(os.path.normpath(p))
    try:
        rel = full.relative_to(ROOT)
    except ValueError:
        return full.exists()  # 레포 밖(../ 로 올라간 경우) — 대소문자까지는 보지 않는다
    cur = ROOT
    for part in rel.parts:
        key = str(cur)
        if key not in _LISTING:
            try:
                _LISTING[key] = set(os.listdir(cur))
            except OSError:
                return False
        if part not in _LISTING[key]:
            return False
        cur = cur / part
    return True


def broken_links(files: list[Path]) -> list[str]:
    out = []
    for md in files:
        text = md.read_text(encoding="utf-8", errors="replace")
        for no, target in links_in(text):
            p = resolve(md, target)
            if p is None:
                continue
            if not exists_exact(p):
                out.append(f"{md.relative_to(ROOT).as_posix()}:{no}: {target}")
    return out


def unindexed_decisions() -> list[str]:
    indexed = set()
    for _, target in links_in(INDEX.read_text(encoding="utf-8")):
        p = resolve(INDEX, target)
        if p is not None:
            indexed.add(os.path.normcase(os.path.normpath(p)))
    out = []
    for md in sorted(DECISIONS.glob("*.md")):
        if md.name == "README.md":
            continue
        if os.path.normcase(os.path.normpath(md)) not in indexed:
            out.append(md.relative_to(ROOT).as_posix())
    return out


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔(cp949)에서도 한글 경로가 깨지지 않게
    files = sorted(DOCS.rglob("*.md"))
    broken = broken_links(files)
    missing = unindexed_decisions()
    in_ci = os.environ.get("GITHUB_ACTIONS") == "true"

    print(f"문서 {len(files)}개 검사 — 깨진 상대 링크 {len(broken)}개, 색인에 없는 decisions 문서 {len(missing)}개")
    for b in broken:
        path, no, target = b.split(":", 2)
        print(f"::error file={path},line={no}::깨진 링크 {target.strip()}" if in_ci else f"  깨진 링크  {b}")
    for m in missing:
        print(f"::error file={m}::docs/decisions/README.md 색인에 없다 — 한 줄 추가" if in_ci else f"  색인 누락  {m}")
    return 1 if (broken or missing) else 0


if __name__ == "__main__":
    sys.exit(main())
