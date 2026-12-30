#!/usr/bin/env python3
"""배포할 태그(sha-<커밋>)에 CD 가 그 이미지를 올릴 때 남긴 다이제스트를 붙인다(#1390). deploy.yml 이 부른다.

    image_digest.py --require backend=sha-<40자> ai= admin=     → 표준 출력에 backend=sha-…@sha256:… (GITHUB_OUTPUT 형식)

- 태그는 레지스트리에서 다른 이미지로 옮길 수 있지만 다이제스트는 내용이 정해져 있다. 호스트는 이 값을 state.env 에 남겨 롤백에도 쓴다.
- 비었거나, 이미 다이제스트가 있거나, sha-<40자> 모양이 아닌 태그는 그대로 둔다.
- 다이제스트를 못 찾으면: --require(자동 배포)면 실패한다. 없으면(손으로 넣은 태그) 경고하고 태그 그대로 둔다 —
  이 기능 전에 만든 이미지나 아티팩트 보존 기간(90일)이 지난 이미지로도 되돌릴 수 있어야 한다.
환경: GITHUB_REPOSITORY, GH_TOKEN(actions: read). 표준 라이브러리 + gh. 시험: test_image_digest.py
"""
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

WORKFLOW = {"backend": "cd-backend.yml", "ai": "cd-ai-server.yml", "admin": "cd-admin-web.yml"}
SHA_TAG = re.compile(r"^sha-([0-9a-f]{40})$")
DIGEST = re.compile(r"^sha256:[0-9a-f]{64}$")


def gh(*args):
    return subprocess.run(["gh", *args], check=True, stdout=subprocess.PIPE, encoding="utf-8").stdout


def lookup(service, sha):
    """그 커밋의 성공한 CD 실행 중 가장 늦은 것의 다이제스트. 없으면 None."""
    repo = os.environ["GITHUB_REPOSITORY"]
    runs = json.loads(gh("api", f"repos/{repo}/actions/workflows/{WORKFLOW[service]}/runs?head_sha={sha}&status=success"))
    ids = sorted((r["id"] for r in runs["workflow_runs"] if r["event"] != "pull_request"), reverse=True)
    for run_id in ids:
        with tempfile.TemporaryDirectory() as d:
            try:
                gh("run", "download", str(run_id), "-n", "image-digest", "-D", d)
            except subprocess.CalledProcessError:
                continue
            found = Path(d, "image-digest.txt").read_text(encoding="utf-8").strip()
            if DIGEST.match(found):
                return found
    return None


def resolve(tags, require, find=lookup):
    """({서비스: 태그}, 경고 목록, 실패 여부)"""
    out, warnings, failed = {}, [], False
    for service, tag in tags.items():
        m = SHA_TAG.match(tag)
        out[service] = tag
        if not m:
            continue
        digest = find(service, m.group(1))
        if digest:
            out[service] = f"{tag}@{digest}"
        else:
            warnings.append(f"{service} {tag[:11]}: CD 가 남긴 다이제스트가 없다")
            failed = failed or require
    return out, warnings, failed


def main(argv):
    require = "--require" in argv
    tags = dict(a.split("=", 1) for a in argv if a != "--require")
    out, warnings, failed = resolve(tags, require)
    for w in warnings:
        print(f"::{'error' if require else 'warning'}::{w}", file=sys.stderr)
    for service, tag in out.items():
        print(f"{service}={tag}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
