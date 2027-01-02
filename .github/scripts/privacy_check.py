#!/usr/bin/env python3
"""회원 정보 컬럼이나 바깥 주소가 늘었는데 처리방침 대조표에 없으면 실패한다 (#1511).

    python .github/scripts/privacy_check.py

- 컬럼: docs/data-dictionary.json 에서 등급이 «개인»·«민감» 인 표의 컬럼을 docs/legal/processing-map.md 3절과 비교한다.
  새 컬럼이 데이터 사전에 빠지는 것은 data_dictionary.py 가 막는다.
- 바깥 주소: 앱·서버·관리자 웹의 코드에 나오는 URL 의 호스트를 같은 문서 4절과 비교한다.
표준 라이브러리만 쓴다. 시험: python .github/scripts/test_privacy_check.py
"""
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MAP = "docs/legal/processing-map.md"
DICTIONARY = "docs/data-dictionary.json"
GRADES = ("개인", "민감")
SOURCES = ("frontend", "backend/src/main", "ai-server/app", "admin-web/src")
SUFFIXES = {".ts", ".tsx", ".js", ".cjs", ".mjs", ".java", ".kt", ".swift", ".py", ".yml", ".json", ".html"}
# 앱이 실행 중에 쓰지 않는 것: 설치한 패키지, 시험, 개발 도구, 생성된 파일과 네이티브 프로젝트.
SKIP_DIRS = {"node_modules", "__tests__", "__mocks__", "scripts", "test", "dist", "build", ".expo", "coverage"}
SKIP_FILES = re.compile(r"(package-lock\.json|licenses\.json|\.test\.\w+|\.gen\.ts)$")
URL = re.compile(r"(?:https?|wss?)://([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})(?![\w.-]*\$?\{)")
LOCAL = re.compile(r"(^|\.)(localhost|test|local|internal|example)$|(^|\.)example\.(com|org)$")


def section_rows(text, title):
    m = re.search(rf"^## \d+\. {re.escape(title)}\n(.*?)(?=^## |\Z)", text, re.S | re.M)
    if not m:
        raise SystemExit(f"{MAP} 에서 «{title}» 절을 못 찾았다")
    rows = [[c.strip() for c in l.strip().strip("|").split("|")] for l in m[1].splitlines() if l.startswith("| `")]
    if not rows:
        raise SystemExit(f"{MAP} 의 «{title}» 절에서 표를 못 읽었다")
    return rows


def documented_columns(text):
    return {(r[0].strip("`"), c) for r in section_rows(text, "회원 정보 컬럼") for c in re.findall(r"`([^`]+)`", r[1])}


def documented_hosts(text):
    return {r[0].strip("`") for r in section_rows(text, "외부 주소")}


def member_columns(dictionary):
    return {(name, c) for name, t in dictionary["tables"].items() if t.get("grade") in GRADES for c in t["columns"]}


def used_hosts(root):
    found = {}
    for source in SOURCES:
        for folder, dirs, files in os.walk(root / source):
            dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
            for name in sorted(files):
                path = Path(folder) / name
                if path.suffix not in SUFFIXES or SKIP_FILES.search(name):
                    continue
                for host in URL.findall(path.read_text(encoding="utf-8", errors="replace")):
                    if not LOCAL.search(host):
                        found.setdefault(host.lower(), path.relative_to(root).as_posix())
    return found


def problems(text, dictionary, hosts):
    out = []
    want, have = member_columns(dictionary), documented_columns(text)
    out += [f"회원 정보 컬럼이 늘었다: {t}.{c}" for t, c in sorted(want - have)]
    out += [f"없어진 컬럼이 대조표에 남았다: {t}.{c}" for t, c in sorted(have - want)]
    known = documented_hosts(text)
    out += [f"바깥 주소가 늘었다: {h} ({p})" for h, p in sorted(hosts.items()) if h not in known]
    out += [f"안 쓰는 주소가 대조표에 남았다: {h}" for h in sorted(known - set(hosts))]
    return out


def main():
    found = problems((ROOT / MAP).read_text(encoding="utf-8"),
                     json.loads((ROOT / DICTIONARY).read_text(encoding="utf-8")), used_hosts(ROOT))
    if not found:
        print("회원 정보 컬럼과 바깥 주소가 대조표와 같다")
        return 0
    for p in found:
        print(f"::error file={MAP}::{p}")
    print(f"\n개인정보 처리방침을 확인할 때다. {MAP} 6절대로 처리방침·대조표·스토어 자료를 함께 고친다.")
    return 1


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
