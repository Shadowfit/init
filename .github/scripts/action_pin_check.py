#!/usr/bin/env python3
"""워크플로가 외부 액션을 커밋 SHA 가 아닌 태그·브랜치로 부르면 실패한다(#1390).

태그는 주인이 다른 커밋으로 옮길 수 있다. 쓰는 모양: `uses: 주인/저장소@<40자리 SHA> # v1.2.3`
버전 주석은 사람이 읽고, Dependabot 이 SHA 를 올릴 때 함께 고친다. 그래서 주석이 없어도 실패다.
저장소 안의 액션(`./…`)은 그 커밋의 파일이라 검사하지 않는다. `docker://` 이미지는 `@sha256:` 다이제스트를 요구한다.

검사: python .github/scripts/action_pin_check.py
시험: python .github/scripts/test_action_pin_check.py
"""
import re
import sys
from pathlib import Path

USES = re.compile(r"""^\s*(?:-\s+)?uses\s*:\s*(['"]?)([^'"\s#]+)\1\s*(#.*)?$""")
PINNED = re.compile(r"@[0-9a-f]{40}$")
DIGEST = re.compile(r"@sha256:[0-9a-f]{64}$")
VERSION_NOTE = re.compile(r"#\s*v\d+")


def problems(text):
    """(줄 번호, 이유) 목록."""
    found = []
    for number, line in enumerate(text.splitlines(), 1):
        match = USES.match(line)
        if not match:
            continue
        target, note = match.group(2), match.group(3) or ""
        if target.startswith("./"):
            continue
        if target.startswith("docker://"):
            if not DIGEST.search(target):
                found.append((number, f"{target} — 이미지를 @sha256: 다이제스트로 고정한다"))
        elif not PINNED.search(target):
            found.append((number, f"{target} — 커밋 SHA 40자리로 고정한다"))
        elif not VERSION_NOTE.search(note):
            found.append((number, f"{target} — 뒤에 버전 주석(# v1.2.3)을 단다"))
    return found


def main(root=Path(".github")):
    files = sorted([*root.glob("workflows/*.yml"), *root.glob("workflows/*.yaml"),
                    *root.glob("actions/**/action.yml"), *root.glob("actions/**/action.yaml")])
    if not files:
        print(f"::error::{root} 에서 워크플로를 찾지 못했다")
        return 1
    failed = 0
    for path in files:
        for number, reason in problems(path.read_text(encoding="utf-8")):
            print(f"::error file={path.as_posix()},line={number}::{reason}")
            failed += 1
    if failed:
        print(f"고정하지 않은 액션 {failed}곳")
        return 1
    print(f"워크플로 {len(files)}개의 외부 액션이 모두 고정돼 있다")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
