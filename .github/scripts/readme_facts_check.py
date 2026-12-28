#!/usr/bin/env python3
"""README 에 적은 버전·종목·기본 워커 수가 코드와 같은지 본다(#1537).

코드에서 값을 읽어 README 의 문장을 만들고, 그 문장이 README 에 없으면 실패한다.
종목을 새로 더하면(analyzer_registry) 아래 EXERCISE_NAMES 에 한글 이름을 적고 README 도 고친다.

검사: python .github/scripts/readme_facts_check.py
시험: python .github/scripts/test_readme_facts_check.py
"""
import re
import sys
from pathlib import Path

# 분석기 키 → README 가 부르는 이름
EXERCISE_NAMES = {"squat": "스쿼트", "lunge": "런지"}


def find(pattern, text, source):
    match = re.search(pattern, text, re.MULTILINE)
    if not match:
        raise SystemExit(f"::error::{source} 에서 값을 읽지 못했다(패턴 {pattern}). 검사 스크립트를 고친다")
    return match.group(1)


def expected(read):
    """(README 에 있어야 할 문구, 그 값을 읽은 파일) 목록. read(path) 는 파일 내용을 돌려준다."""
    gradle = read("backend/build.gradle")
    compose = read("docker-compose.yml")
    registry = read("ai-server/app/core/analyzer_registry.py")
    facts = [
        ("Spring Boot " + find(r"id 'org\.springframework\.boot' version '(\d+\.\d+)", gradle, "backend/build.gradle"),
         "backend/build.gradle"),
        ("Java " + find(r"JavaLanguageVersion\.of\((\d+)\)", gradle, "backend/build.gradle"), "backend/build.gradle"),
        ("MySQL " + find(r"image:\s*mysql:(\d+\.\d+)", compose, "docker-compose.yml"), "docker-compose.yml"),
        (f"워커 {find(r'AI_WORKER_COUNT:-(\d+)', compose, 'docker-compose.yml')}개(기본값)", "docker-compose.yml"),
    ]
    table = find(r"(?s)^_?[A-Z_]*RULES[^=\n]*=\s*\{(.*?)^\}", registry, "analyzer_registry.py")
    keys = re.findall(r'^\s*"(\w+)"\s*:\s*ExerciseRule', table, re.MULTILINE)
    if not keys:
        raise SystemExit("::error::analyzer_registry.py 에서 종목을 읽지 못했다. 검사 스크립트를 고친다")
    for key in keys:
        if key not in EXERCISE_NAMES:
            raise SystemExit(f"::error::새 종목 {key} — EXERCISE_NAMES 에 이름을 더하고 README 를 고친다")
        facts.append((EXERCISE_NAMES[key], "ai-server/app/core/analyzer_registry.py"))
    return facts


def missing(readme, read):
    return [(phrase, source) for phrase, source in expected(read) if phrase not in readme]


def main(root=Path(".")):
    def read(path):
        return (root / path).read_text(encoding="utf-8")

    found = missing(read("README.md"), read)
    for phrase, source in found:
        print(f"::error file=README.md::«{phrase}» 가 README 에 없다 — {source} 와 맞춘다")
    if found:
        return 1
    print("README 의 버전·종목·워커 수가 코드와 같다")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
