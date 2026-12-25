#!/usr/bin/env python3
"""같은 커밋에서 구워지는 backend·ai-server 이미지를 함께 배포하게 한다 (자동화 후보 §1-16). deploy.yml 이 부른다.

    deploy_pair.py <커밋 SHA> <이 배포를 부른 CD 이름>    → 표준 출력에 backend=… / ai=… (GITHUB_OUTPUT 형식)

proto 를 바꾼 커밋은 두 CD 가 다 돈다. 끝나는 대로 따로 배포하면 그 사이 새 backend 와 옛 ai-server 가 섞여 돈다.
그래서 짝이 아직 굽는 중이면 끝날 때까지 기다렸다가 둘을 한 번에 넘긴다. 짝의 배포는 뒤이어 같은 태그로 한 번 더 돌지만
compose 가 바뀐 것이 없다고 보고 컨테이너를 그대로 두므로 중단은 한 번이다.
- 짝이 없으면(한쪽만 바뀐 커밋) 바로 넘긴다. admin-web 은 앞뒤 호환 문제가 없어 기다리지 않는다.
- 짝 이미지가 main 에서 이미 더 새것으로 나갔으면(그 사이 뒤 커밋이 그 서비스를 배포) 짝은 넘기지 않는다 — 넘기면 옛것으로
  되돌아간다(2026-12-25). 이 배포를 부른 쪽의 태그는 그대로 넘긴다.
- 짝이 실패하면 성공한 쪽만 배포하고 경고한다 — 예전 동작과 같다.
⚠️ Claude 선택(사용자 미확정, 2026-12-24): 최대 40분 대기(백엔드 CD 가 약 25~30분). 넘으면 경고하고 있는 쪽만 배포한다.
환경: GITHUB_REPOSITORY, GH_TOKEN(actions: read). 표준 라이브러리 + gh.
"""
import json
import os
import subprocess
import sys
import time

CD = {"CD — backend 이미지": "backend", "CD — ai-server 이미지": "ai"}
FILE = {"CD — backend 이미지": "cd-backend.yml", "CD — ai-server 이미지": "cd-ai-server.yml"}
LIMIT, INTERVAL = 40 * 60, 30


def runs(sha):
    out = subprocess.run(["gh", "api", f"repos/{os.environ['GITHUB_REPOSITORY']}/actions/runs?head_sha={sha}&per_page=100"],
                         check=True, stdout=subprocess.PIPE, encoding="utf-8").stdout
    latest = {}
    for r in json.loads(out)["workflow_runs"]:   # 다시 돌린 CD 는 나중 것이 답이다
        if r["name"] in CD and (r["name"] not in latest or r["id"] > latest[r["name"]]["id"]):
            latest[r["name"]] = r
    return latest


def newest_success(name):
    """main 에서 마지막으로 성공한 그 CD 의 커밋. 실행 번호로 고른다 — 옛 커밋을 다시 돌려도 번호는 그대로다."""
    out = subprocess.run(["gh", "api", f"repos/{os.environ['GITHUB_REPOSITORY']}/actions/workflows/{FILE[name]}/runs"
                                       "?branch=main&status=success&per_page=20"],
                         check=True, stdout=subprocess.PIPE, encoding="utf-8").stdout
    done = json.loads(out)["workflow_runs"]
    return max(done, key=lambda r: r["run_number"])["head_sha"] if done else None


def pair(sha, trigger, fetch=runs, sleep=time.sleep, limit=LIMIT, newest=newest_success):
    """({서비스: 태그}, 경고 또는 None)"""
    mine = CD.get(trigger)
    if not mine:
        return {}, None
    waited = 0
    while True:
        other = next((r for name, r in fetch(sha).items() if name != trigger), None)
        if other is None:
            return {mine: f"sha-{sha}"}, None
        name = CD[other["name"]]
        if other["status"] == "completed":
            if other["conclusion"] == "success":
                latest = newest(other["name"])
                if latest and latest != sha:
                    return {mine: f"sha-{sha}"}, f"{name} 은 더 새 이미지(sha-{latest[:8]})가 있다 — {mine} 만 배포한다"
                return {mine: f"sha-{sha}", name: f"sha-{sha}"}, None
            return {mine: f"sha-{sha}"}, f"같은 커밋의 {name} 이미지가 {other['conclusion']} — {mine} 만 배포한다(버전이 섞인다)"
        if waited >= limit:
            return {mine: f"sha-{sha}"}, f"같은 커밋의 {name} 이미지를 {limit // 60}분 기다려도 안 끝났다 — {mine} 만 배포한다"
        print(f"{name} 이미지가 끝나기를 기다린다({waited}초)", file=sys.stderr)
        sleep(INTERVAL)
        waited += INTERVAL


if __name__ == "__main__":
    tags, warning = pair(sys.argv[1], sys.argv[2])
    if warning:
        print(f"::warning::{warning}", file=sys.stderr)
    for key, tag in tags.items():
        print(f"{key}={tag}")
