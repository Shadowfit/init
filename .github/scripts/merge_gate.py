#!/usr/bin/env python3
"""머지 관문 — 같은 PR 커밋에서 돈 워크플로를 전부 기다렸다가 하나라도 실패면 실패한다.

main 규칙셋은 이 판정(잡 이름 merge-gate) **하나만** 필수 검사로 요구한다. 왜 하나인가:
이 저장소의 워크플로 대부분은 `paths` 필터로 «관련 파일이 바뀐 PR» 에서만 돈다. 그런 워크플로를
필수 검사로 직접 걸면, 문서만 고친 PR 에서는 그 검사가 아예 생기지 않아 «결과 대기» 로 영원히
막힌다. 여기서는 **실제로 돈 것만** 본다 — 안 돈 워크플로는 이 PR 과 관계없다는 뜻이다.
새 워크플로를 추가해도 규칙셋을 고칠 필요가 없다.

판정
- 워크플로마다 가장 최근 실행(재실행 포함)만 본다.
- success·skipped·neutral 은 통과, 그 밖의 완료 상태(failure·cancelled·timed_out·…)는 실패.
- 전부 끝나고, 연달아 두 번 본 목록이 같을 때 판정한다 — 늦게 생긴 실행을 놓치지 않으려고.

알아 둘 것: 실패한 검사를 «다시 실행» 해서 통과시켰다면 이 관문도 다시 실행해야 한다.
관문은 판정을 내린 순간의 결과라서, 뒤늦은 재실행을 스스로 알지 못한다.

시험: python .github/scripts/test_merge_gate.py
"""
import json
import os
import sys
import time
import urllib.request

PASS = {"success", "skipped", "neutral"}


def latest_per_workflow(runs, self_path):
    """워크플로마다 가장 최근 실행 하나. 관문 자신은 뺀다."""
    latest = {}
    for r in runs:
        if r.get("path", "").split("@")[0] == self_path:
            continue
        cur = latest.get(r["workflow_id"])
        if cur is None or r["id"] > cur["id"]:
            latest[r["workflow_id"]] = r
    return sorted(latest.values(), key=lambda r: r["name"])


def verdict(runs):
    """('pending' | 'pass' | 'fail', 실패·대기 중인 실행 목록)"""
    waiting = [r for r in runs if r["status"] != "completed"]
    if waiting:
        return "pending", waiting
    bad = [r for r in runs if r.get("conclusion") not in PASS]
    return ("fail", bad) if bad else ("pass", [])


def snapshot(runs):
    return tuple((r["workflow_id"], r["id"], r["status"], r.get("conclusion")) for r in runs)


def report(runs):
    lines = ["| 워크플로 | 결과 |", "|---|---|"]
    for r in runs:
        mark = "✅" if r.get("conclusion") in PASS else "❌"
        lines.append(f"| [{r['name']}]({r['html_url']}) | {mark} {r.get('conclusion') or r['status']} |")
    if not runs:
        lines.append("| (이 커밋에서 돈 검사 없음) | ✅ |")
    return "\n".join(lines)


def fetch(repo, sha, token):
    url = f"https://api.github.com/repos/{repo}/actions/runs?head_sha={sha}&event=pull_request&per_page=100"
    req = urllib.request.Request(url, headers={
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    })
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.load(resp)["workflow_runs"]


def main():
    repo, sha, token = os.environ["REPO"], os.environ["SHA"], os.environ["GH_TOKEN"]
    self_path = os.environ.get("SELF_PATH", ".github/workflows/merge-gate.yml")
    interval = int(os.environ.get("INTERVAL", "30"))
    # 같은 이벤트로 생기는 다른 실행이 API 에 보일 때까지 잠깐 기다린다.
    time.sleep(int(os.environ.get("SETTLE", "20")))

    prev = None
    while True:
        runs = latest_per_workflow(fetch(repo, sha, token), self_path)
        state, items = verdict(runs)
        snap = snapshot(runs)
        if state == "pending":
            print(f"대기 중 {len(items)}개: " + ", ".join(r["name"] for r in items), flush=True)
        elif snap == prev:
            break
        prev = snap if state != "pending" else None
        time.sleep(interval)

    table = report(runs)
    print(table)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write("## 머지 관문\n\n" + table + "\n")
    if state == "fail":
        for r in items:
            print(f"::error::{r['name']} — {r.get('conclusion')} ({r['html_url']})")
        return 1
    print(f"✅ {len(runs)}개 검사 모두 통과")
    return 0


if __name__ == "__main__":
    sys.exit(main())
