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

머지 큐(merge_group)에서
main 규칙셋의 머지 큐가 PR 을 «최신 main + 이 PR» 커밋(gh-readonly-queue/…)으로 만들면 이 관문이 그 커밋에서 돈다.
큐에서는 GitHub 가 워크플로의 `paths` 필터를 적용하지 않는다 — 그대로 두면 문서만 고친 PR 도 모든 검사를 돌린다.
그래서 관문이 직접 고른다:
  1. base…head 사이 바뀐 파일을 compare API 로 받는다
  2. QUEUE_WORKFLOWS 의 각 워크플로 파일에서 `on.pull_request.paths`/`paths-ignore` 를 읽어 PR 때와 같은 규칙으로 맞춘다
     (경로 목록은 워크플로 파일 한곳에만 있다 — 여기 따로 적지 않는다)
  3. 걸린 워크플로를 그 큐 브랜치로 workflow_dispatch 한다
  4. 그 실행들(event=workflow_dispatch, 같은 head_sha)을 위와 같은 판정으로 기다린다. 부른 것이 다 보일 때까지 대기한다
큐에서 다시 돌리지 않는 것: 차이(diff)만 보는 검사(API 깨짐·마이그레이션 위험·비밀값 스캔·CodeQL) — PR 에서 본 결과가
그대로 유효하다. 배포(cd-*)는 당연히 안 부른다.

⚠️ Claude 선택(사용자 미확정, 2026-12-19): QUEUE_WORKFLOWS 목록 — «코드를 실제로 돌려 보는 검사» 만 넣었다.
   두 PR 이 각자는 초록인데 합치면 깨지는 경우(같은 마이그레이션 번호, 바뀐 함수 이름 등)를 잡는 것이 큐의 목적이라서다.

규칙셋 «main 머지 관문» 의 머지 큐 설정(2026-12-19 켬)
  머지 방식 merge 커밋 · 모두 초록일 때만(ALLGREEN) · 동시에 만드는 항목 2 · 한 번에 머지 최대 5 · 최소 1개·1분 대기 ·
  검사 응답 제한 60분(관문 timeout-minutes 와 같게)
  ⚠️ Claude 선택(사용자 미확정): 위 숫자들 — 하루 머지 8건 안팎(2026-12-10~18 76건)에 백엔드 테스트 약 20분을 보고 골랐다.
  되돌리기: 규칙셋에서 merge_queue 규칙만 지우면 예전(PR 초록이면 바로 머지)으로 돌아간다.

시험: python .github/scripts/test_merge_gate.py
"""
import json
import os
import re
import sys
import time
import urllib.request
from pathlib import Path

PASS = {"success", "skipped", "neutral"}

# 머지 큐에서 다시 돌릴 워크플로(파일 이름). 각 파일에 `workflow_dispatch:` 트리거가 있어야 한다.
QUEUE_WORKFLOWS = [
    "action-pin-check.yml",
    "admin-web-test.yml",
    "ai-server-test.yml",
    "app-e2e.yml",
    "backend-test.yml",
    "backup-scripts-test.yml",
    "data-dictionary-check.yml",
    "docs-check.yml",
    "exposure-check.yml",
    "frontend-test.yml",
    "host-firewall-test.yml",
    "host-units-test.yml",
    "infra-validate.yml",
    "native-camera-test.yml",
    "ops-mcp-test.yml",
    "prod-compose-check.yml",
    "shell-syntax-check.yml",
]
# compare API 는 파일을 300개까지만 준다. 그보다 많으면 고르지 않고 다 돌린다.
COMPARE_FILE_LIMIT = 300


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


def glob_regex(pattern):
    """GitHub Actions `paths` 글롭 → 정규식. ** 는 / 를 넘고, * 와 ? 는 넘지 않는다."""
    out, i = [], 0
    while i < len(pattern):
        if pattern.startswith("**/", i):
            out.append("(?:.*/)?")
            i += 3
        elif pattern.startswith("**", i):
            out.append(".*")
            i += 2
        elif pattern[i] == "*":
            out.append("[^/]*")
            i += 1
        elif pattern[i] == "?":
            out.append("[^/]")
            i += 1
        else:
            out.append(re.escape(pattern[i]))
            i += 1
    return re.compile("".join(out) + r"\Z")


def _matches(patterns, path):
    """GitHub 규칙: 위에서부터 차례로, `!` 로 시작하는 줄은 앞에서 걸린 것을 다시 뺀다."""
    hit = False
    for p in patterns:
        neg = p.startswith("!")
        if glob_regex(p[1:] if neg else p).match(path):
            hit = not neg
    return hit


def triggered(filters, files):
    """PR 이었다면 이 워크플로가 돌았을까. filters=None 은 pull_request 트리거가 없다는 뜻."""
    if filters is None:
        return False
    paths, ignore = filters
    if files is None:          # 바뀐 파일 목록을 다 못 받았다 → 안전하게 돌린다
        return True
    if paths is not None:
        return any(_matches(paths, f) for f in files)
    if ignore is not None:
        return any(not _matches(ignore, f) for f in files)
    return True                # 경로 필터 없음 → 늘 돈다


def pr_filters(workflow_text):
    """워크플로 YAML 에서 (paths, paths-ignore). pull_request 트리거가 없으면 None."""
    import yaml  # 러너(ubuntu-latest)에 기본으로 있다(cloud-init 의존성)
    doc = yaml.safe_load(workflow_text) or {}
    on = doc.get("on", doc.get(True))   # PyYAML 은 키 on 을 True 로 읽는다
    if isinstance(on, str):
        on = {on: None}
    elif isinstance(on, list):
        on = {k: None for k in on}
    if not isinstance(on, dict) or "pull_request" not in on:
        return None
    pr = on["pull_request"] or {}
    return pr.get("paths"), pr.get("paths-ignore")


def queue_targets(files, workflows_dir):
    """머지 큐에서 부를 워크플로 파일 이름 목록."""
    out = []
    for name in QUEUE_WORKFLOWS:
        text = (Path(workflows_dir) / name).read_text(encoding="utf-8")
        if triggered(pr_filters(text), files):
            out.append(name)
    return out


def _api(method, url, token, body=None):
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body else None, headers={
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    })
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read()
        return json.loads(raw) if raw else None


def changed_files(repo, base, head, token):
    files = _api("GET", f"https://api.github.com/repos/{repo}/compare/{base}...{head}", token).get("files", [])
    if len(files) >= COMPARE_FILE_LIMIT:
        return None
    names = []
    for f in files:
        names.append(f["filename"])
        if f.get("previous_filename"):      # 이름 바꾼 파일은 옛 경로도 본다(PR 필터와 같게)
            names.append(f["previous_filename"])
    return names


def dispatch(repo, workflow, ref, token):
    _api("POST", f"https://api.github.com/repos/{repo}/actions/workflows/{workflow}/dispatches", token, {"ref": ref})


def fetch(repo, sha, token, event="pull_request"):
    url = f"https://api.github.com/repos/{repo}/actions/runs?head_sha={sha}&event={event}&per_page=100"
    return _api("GET", url, token)["workflow_runs"]


def missing(runs, expected):
    """부른 워크플로 중 아직 실행이 안 보이는 것."""
    seen = {r.get("path", "").split("@")[0] for r in runs}
    return sorted(e for e in expected if f".github/workflows/{e}" not in seen)


def main():
    repo, sha, token = os.environ["REPO"], os.environ["SHA"], os.environ["GH_TOKEN"]
    self_path = os.environ.get("SELF_PATH", ".github/workflows/merge-gate.yml")
    interval = int(os.environ.get("INTERVAL", "30"))
    event, expected = "pull_request", []
    if os.environ.get("EVENT") == "merge_group":
        files = changed_files(repo, os.environ["BASE_SHA"], sha, token)
        expected = queue_targets(files, os.environ.get("WORKFLOWS_DIR", ".github/workflows"))
        print(f"바뀐 파일 {'300개 이상(전부 돌림)' if files is None else str(len(files)) + '개'} → 다시 돌릴 검사: "
              + (", ".join(expected) or "없음"), flush=True)
        for wf in expected:
            dispatch(repo, wf, os.environ["REF"], token)
        event = "workflow_dispatch"
    # 같은 이벤트로 생기는 다른 실행이 API 에 보일 때까지 잠깐 기다린다.
    time.sleep(int(os.environ.get("SETTLE", "20")))

    prev = None
    while True:
        runs = latest_per_workflow(fetch(repo, sha, token, event), self_path)
        state, items = verdict(runs)
        snap = snapshot(runs)
        gone = missing(runs, expected)
        if state == "pending":
            print(f"대기 중 {len(items)}개: " + ", ".join(r["name"] for r in items), flush=True)
        elif gone:
            state = "pending"
            print("부른 검사가 아직 안 보임: " + ", ".join(gone), flush=True)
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
