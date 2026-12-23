#!/usr/bin/env python3
"""이 PR 이 문서에 **새로 넣은** 참조를 본다(§6-16·§6-17).

- `파일.java:107` 인데 그 파일이 107줄보다 짧다 → 오류
- 레포에 없는 메모 이름 `[[이름]]` → 경고(막지 않는다)

이미 있던 것(2026-12 기준 [[ ]] 454개·끝을 넘는 줄 번호 20개)은 보지 않는다. 한꺼번에 고칠 수 없고, 늘지 않게만 하는 검사다.
같은 이름의 파일이 여럿이면 가장 긴 것을 기준으로 한다 — 확실히 틀린 것만 잡는다. 레포에 없는 파일 이름은 건너뛴다.

    python .github/scripts/docs_refs_check.py --base origin/main
"""
import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REF = re.compile(r"([\w./-]+\.(?:java|py|tsx?|sh|ya?ml|sql|tf|cjs|mjs|gradle|proto)):(\d+)(?:-(\d+))?")
WIKI = re.compile(r"\[\[([^\[\]]+)\]\]")
HUNK = re.compile(r"^@@ -\S+ \+(\d+)")


def added_lines(diff: str):
    """unified diff(-U0) → [(파일, 줄 번호, 글)]"""
    out, path, no = [], None, 0
    for line in diff.splitlines():
        if line.startswith("+++ "):
            path = line[6:] if line.startswith("+++ b/") else None
        elif m := HUNK.match(line):
            no = int(m.group(1))
        elif line.startswith("+") and path:
            out.append((path, no, line[1:]))
            no += 1
    return out


def check(lines, length_of):
    """length_of(적힌 경로) → 줄 수 또는 None(모르는 파일)"""
    errors, warnings = [], []
    for path, no, text in lines:
        for m in REF.finditer(text):
            size, last = length_of(m.group(1)), int(m.group(3) or m.group(2))
            if size is not None and last > size:
                errors.append((path, no, f"{m.group(0)} — 그 파일은 {size}줄이다"))
        for m in WIKI.finditer(re.sub(r"`[^`]*`", "", text)):
            warnings.append((path, no, f"[[{m.group(1)}]] 는 레포에 없는 메모 이름이다 — GitHub 에서 읽는 사람은 못 따라간다"))
    return errors, warnings


def git(*args):
    return subprocess.run(["git", "-c", "core.quotepath=false", *args], cwd=ROOT, check=True,
                          capture_output=True, encoding="utf-8", errors="replace").stdout


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="origin/main")
    a = ap.parse_args()

    tracked = git("ls-files").splitlines()

    def length_of(ref):
        ref = ref.lstrip("./")
        sizes = [len((ROOT / f).read_text(encoding="utf-8", errors="replace").splitlines())
                 for f in tracked if (f == ref or f.endswith("/" + ref)) and (ROOT / f).is_file()]
        return max(sizes, default=None)

    errors, warnings = check(added_lines(git("diff", "-U0", f"{a.base}...HEAD", "--", "docs/*.md")), length_of)
    print(f"새로 넣은 줄 — 파일 끝을 넘는 줄 번호 {len(errors)}개, [[ ]] 링크 {len(warnings)}개")
    for level, rows in (("error", errors), ("warning", warnings)):
        for path, no, msg in rows:
            print(f"::{level} file={path},line={no}::{msg}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
