#!/usr/bin/env python3
"""테스트가 «조용히» 빠지는 것을 잡는다 — 실행 수가 기준보다 적거나, 건너뛴 수가 기준보다 많으면 실패.

자동화 문서 §6-7. 이 레포는 같은 사고를 두 번 겪었다. 둘 다 실패가 아니라 침묵이었다.
  - race.mysql 프로퍼티가 테스트 JVM 에 안 넘어가 테스트가 스킵됐는데 결과는 BUILD SUCCESSFUL (backend/build.gradle 주석)
  - ai-server 가 unittest 로 돌 때 138판 중 88판만 실행 — 빠진 8판이 #134 보안 회귀를 막는 테스트였다 (#465)

기준값은 .github/test-count-baseline.json 에 있다.
  min_executed  실제로 돈 수(전체 - 건너뜀)의 바닥. 테스트를 **지울 때만** 같은 PR 에서 낮춘다.
  max_skipped   건너뛴 수의 천장. 조건부로만 도는 테스트를 **더할 때만** 같은 PR 에서 올린다.
테스트가 늘어나는 것은 실패가 아니다. 대신 바닥보다 많이 늘면 «올려 두라» 고 알린다 — 바닥이 낮게 남아 있으면
나중에 그만큼 빠져도 못 잡는다.

읽는 것:
  --junit 경로…     JUnit XML 파일 또는 폴더(그 안의 *.xml). Gradle·pytest(--junitxml) 출력
  --jest-json 파일  jest --json --outputFile 출력

예:  python3 .github/scripts/test_count_guard.py backend --junit backend/build/test-results/test
"""
import argparse
import glob
import json
import os
import sys
import xml.etree.ElementTree as ET

BASELINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'test-count-baseline.json')

# 바닥보다 이만큼 이상 늘면 기준을 올리라고 알린다. 판정이 아니라 안내라서 정확한 값일 필요는 없다.
RAISE_HINT_AT = 20


def junit_counts(paths):
    files = []
    for p in paths:
        files += sorted(glob.glob(os.path.join(p, '*.xml'))) if os.path.isdir(p) else [p]
    total = skipped = 0
    for f in files:
        root = ET.parse(f).getroot()
        # Gradle 은 파일마다 <testsuite>, pytest 는 <testsuites><testsuite>. 둘 다 testsuite 의 속성을 더한다.
        suites = [root] if root.tag == 'testsuite' else root.iter('testsuite')
        for s in suites:
            total += int(s.get('tests', 0))
            skipped += int(s.get('skipped', 0))
    return total, skipped, len(files)


def jest_counts(path):
    with open(path, encoding='utf-8') as fh:
        d = json.load(fh)
    return d['numTotalTests'], d.get('numPendingTests', 0) + d.get('numTodoTests', 0), 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('suite', help='기준 파일의 키 (backend, ai-server, frontend-jest)')
    ap.add_argument('--junit', nargs='+')
    ap.add_argument('--jest-json')
    a = ap.parse_args()

    with open(BASELINE, encoding='utf-8') as fh:
        base = json.load(fh)[a.suite]

    if a.junit:
        total, skipped, nfiles = junit_counts(a.junit)
    elif a.jest_json:
        total, skipped, nfiles = jest_counts(a.jest_json)
    else:
        ap.error('--junit 또는 --jest-json 이 필요하다')

    executed = total - skipped
    lo, hi = base['min_executed'], base['max_skipped']

    lines = [
        f'## 테스트 수 검사 — {a.suite}',
        '',
        '| | 이번 | 기준 |',
        '|---|---|---|',
        f'| 실행 | {executed} | ≥ {lo} |',
        f'| 건너뜀 | {skipped} | ≤ {hi} |',
        '',
        f'리포트 파일 {nfiles}개, 기준: `.github/test-count-baseline.json`',
    ]
    errors = []
    if executed < lo:
        errors.append(
            f'{a.suite}: 실행된 테스트가 {executed}개로 기준 {lo}개보다 {lo - executed}개 적다. '
            '테스트가 조용히 빠졌을 수 있다(러너·프로퍼티·수집 규칙). 일부러 지웠다면 같은 PR 에서 min_executed 를 낮춘다.')
    if skipped > hi:
        errors.append(
            f'{a.suite}: 건너뛴 테스트가 {skipped}개로 기준 {hi}개보다 많다. '
            '조건(프로퍼티·파일 존재)이 CI 에서 안 맞아 빠진 것일 수 있다. 일부러 더했다면 같은 PR 에서 max_skipped 를 올린다.')

    summary = os.environ.get('GITHUB_STEP_SUMMARY')
    if summary:
        with open(summary, 'a', encoding='utf-8') as fh:
            fh.write('\n'.join(lines) + '\n')
    print('\n'.join(lines))

    for e in errors:
        print(f'::error::{e}')
    if not errors and executed - lo >= RAISE_HINT_AT:
        print(f'::notice::{a.suite}: 실행 {executed}개가 기준 {lo}개보다 {executed - lo}개 많다. '
              f'min_executed 를 {executed} 로 올려 두면 이후 그만큼 빠지는 것도 잡힌다.')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
