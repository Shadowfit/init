#!/usr/bin/env python3
"""운영 배포 지표 네 가지를 한 달치로 낸다(#1391). 월간 점검(monthly-upkeep.yml)이 부른다.

    python .github/scripts/deploy_metrics.py --out metrics.md                               # 지난달(한국 시간)
    python .github/scripts/deploy_metrics.py --out metrics.md --since 2026-12-01 --until 2026-12-31

셈에 넣는 것
- 배포 빈도: «호스트에 반영» 잡이 성공한 실행 수. 설정만 바꾼 배포도 넣는다. 릴리스 수는 쓰지 않는다(2026-12-24 에 생겨 그 전이 빠진다).
- 배포 실패율: 그 잡이 실패한 실행 / (실패 + 성공). 롤백에 성공한 것도 실패다.
- 복구 시간: 실패한 배포가 끝난 때부터 다음에 성공한 배포 잡이 끝난 때까지. 이어진 실패는 첫 실패부터 센다.
- 병합부터 반영까지: 이미지 태그는 prod-* 릴리스에서만 알 수 있다. 직전 릴리스의 이미지와 새 이미지 사이에 main 에 들어온 그 서비스의 커밋마다, 커밋 시각 → 릴리스 시각.

셈에서 빼는 것(수만 적는다)
- 서버를 꺼 둬서(DEPLOY_ENABLED) 건너뛴 실행, 취소된 실행, 이미지 빌드 실패로 배포하지 않은 실행.

한계: 같은 커밋의 짝 배포(deploy_pair.py)는 두 번째 실행도 성공 1회로 센다. 실행을 다시 돌리면 마지막 시도만 보인다. 서버를 꺼 둔 동안 병합한 커밋은 켠 뒤의 배포까지 기다린 시간이 그대로 잡힌다.
⚠️ Claude 선택(사용자 미확정, 2026-12-30): 위의 지표 정의와 «지난달» 창.
표준 라이브러리 + gh + git(이력 전체 필요). 환경: GITHUB_REPOSITORY, GH_TOKEN(actions: read). 시험: test_deploy_metrics.py
"""
from __future__ import annotations

import argparse
import json
import os
import re
import statistics
import subprocess
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

KST = timezone(timedelta(hours=9))
DEPLOY_JOB = "호스트에 반영"
NOTIFY_JOB = "결과 알림"
TEST_JOB_PREFIX = "테스트 게이트"
BUILD_JOB = "이미지 빌드·푸시"

# 릴리스 본문의 이름 → (CD 워크플로 파일, 그 이미지를 바꾸는 경로)
SERVICES = {
    "backend": ("cd-backend.yml", ["backend", "proto"]),
    "ai-server": ("cd-ai-server.yml", ["ai-server", "proto"]),
    "admin-web": ("cd-admin-web.yml", ["admin-web"]),
}
TAG_LINE = re.compile(r"^- (backend|ai-server|admin-web): `sha-([0-9a-f]{40})(?:@sha256:[0-9a-f]{64})?`", re.M)


def at(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def last_month(today: date) -> tuple[date, date]:
    until = today.replace(day=1) - timedelta(days=1)
    return until.replace(day=1), until


def span(human_seconds: float) -> str:
    s = int(round(human_seconds))
    if s < 60:
        return f"{s}초"
    if s < 3600:
        return f"{s // 60}분 {s % 60}초"
    if s < 86400:
        return f"{s // 3600}시간 {s % 3600 // 60}분"
    return f"{s // 86400}일 {s % 86400 // 3600}시간"


# ── GitHub·git 에서 읽기 ──────────────────────────────────────────────────────

def gh_lines(path: str, jq: str) -> list:
    repo = os.environ["GITHUB_REPOSITORY"]
    out = subprocess.run(["gh", "api", "--paginate", f"repos/{repo}/{path}", "--jq", jq],
                         check=True, stdout=subprocess.PIPE, encoding="utf-8").stdout
    return [json.loads(line) for line in out.splitlines() if line.strip()]


def jobs_of(run_id: int) -> list:
    return gh_lines(f"actions/runs/{run_id}/jobs?filter=latest&per_page=100",
                    ".jobs[] | {name, conclusion, started_at, completed_at}")


def commits_between(prev: str | None, new: str, paths: list) -> list:
    """[(sha, 커밋 시각)] — prev 가 없으면(첫 릴리스) 이미지 커밋 하나만"""
    rng = [f"{prev}..{new}"] if prev else ["-1", new]
    cmd = ["git", "log", "--first-parent", "--format=%H %cI", *rng]
    if prev:
        cmd += ["--", *paths]
    out = subprocess.run(cmd, check=True, stdout=subprocess.PIPE, encoding="utf-8").stdout
    return [(sha, at(t)) for sha, t in (line.split() for line in out.splitlines())]


# ── 계산 ──────────────────────────────────────────────────────────────────────

def classify(run: dict, jobs: list) -> tuple[str, dict | None]:
    """('success'|'failure'|'cancelled'|'build_failed'|'skipped', 배포 잡)"""
    if run["conclusion"] == "skipped":
        return "skipped", None
    job = next((j for j in jobs if j["name"] == DEPLOY_JOB), None)
    if job is None or job["conclusion"] == "skipped":
        notified = any(j["name"] == NOTIFY_JOB and j["conclusion"] != "skipped" for j in jobs)
        return ("build_failed" if notified else "skipped"), None
    if job["conclusion"] in ("success", "cancelled"):
        return job["conclusion"], job
    return "failure", job


def recoveries(outcomes: list) -> tuple[list, int]:
    """outcomes: [(배포 잡이 끝난 시각, 'success'|'failure')] → (복구에 걸린 초 목록, 아직 복구 안 된 장애 수)"""
    done, since = [], None
    for when, outcome in sorted(outcomes):
        if outcome == "failure":
            since = since or when
        elif since:
            done.append((when - since).total_seconds())
            since = None
    return done, 1 if since else 0


def changes_of(releases: list, commits=commits_between) -> list:
    """releases: 오래된 것부터 [{tag, at, body}] → [{release, service, image_sha, sha, lead}] 모든 릴리스에 대해"""
    deployed, out = {}, []
    for r in releases:
        for service, image_sha in TAG_LINE.findall(r["body"].replace("\r", "")):
            prev = deployed.get(service)
            if prev == image_sha:
                continue
            for sha, when in commits(prev, image_sha, SERVICES[service][1]):
                out.append({"release": r["tag"], "service": service, "image_sha": image_sha,
                            "sha": sha, "lead": (r["at"] - when).total_seconds()})
            deployed[service] = image_sha
    return out


def segments(cd_jobs: list, deploy_job: dict, merged: datetime) -> dict | None:
    """병합 → 배포 끝을 시험·이미지 빌드·대기·배포 넷으로 나눈다. 잡 시각이 없으면 None."""
    def seconds(jobs):
        jobs = [j for j in jobs if j.get("started_at") and j.get("completed_at") and j["conclusion"] != "skipped"]
        if not jobs:
            return None
        return (max(at(j["completed_at"]) for j in jobs) - min(at(j["started_at"]) for j in jobs)).total_seconds()

    test = seconds([j for j in cd_jobs if j["name"].startswith(TEST_JOB_PREFIX)])
    build = seconds([j for j in cd_jobs if j["name"] == BUILD_JOB])
    deploy = seconds([deploy_job])
    if build is None or deploy is None:
        return None
    total = (at(deploy_job["completed_at"]) - merged).total_seconds()
    test = test or 0
    return {"시험": test, "이미지 빌드": build, "대기": max(0, total - test - build - deploy), "배포": deploy}


def render(since: date, until: date, releases: list, outcomes: list, excluded: dict, changes: list, parts: list) -> str:
    fails = sum(1 for _, o in outcomes if o == "failure")
    attempts = len(outcomes)
    fixed, open_ = recoveries(outcomes)
    days = (until - since).days + 1
    lead = "—"
    if changes:
        lead = f"{span(statistics.median([c['lead'] for c in changes]))} (커밋 {len(changes)}개, 릴리스 {len(releases)}건)"
    lines = [f"## 배포 지표 {since} ~ {until}", "", "| 지표 | 값 |", "|---|---|",
             f"| 배포 빈도 | {attempts - fails}회 / {days}일 |",
             f"| 병합부터 반영까지(중앙값) | {lead} |",
             f"| 배포 실패율 | {f'{fails}/{attempts} ({fails / attempts:.0%})' if attempts else '—'} |"]
    if fixed or open_:
        value = f"{span(statistics.median(fixed))} (중앙값, {len(fixed)}건)" if fixed else "—"
        value += " · 아직 복구 안 됨 1건" if open_ else ""
    else:
        value = "— (실패 없음)"
    lines += [f"| 실패 뒤 복구 시간 | {value} |", ""]

    if parts:
        medians = {k: statistics.median(p[k] for p in parts) for k in parts[0]}
        slowest = max(medians.items(), key=lambda kv: kv[1])[0]
        lines += [f"구간별 중앙값(이미지 {len(parts)}개): " + " · ".join(f"{k} {span(v)}" for k, v in medians.items())
                  + f". 가장 긴 구간은 **{slowest}**.", ""]

    lines += [f"뺀 실행: 건너뜀 {excluded.get('skipped', 0)} · 취소 {excluded.get('cancelled', 0)} · "
              f"이미지 빌드 실패 {excluded.get('build_failed', 0)}", ""]
    if releases:
        lines += ["<details><summary>병합부터 반영까지를 계산한 릴리스</summary>", ""]
        lines += [f"- {r['tag']}" for r in releases] + ["", "</details>", ""]
    return "\n".join(lines)


def collect(since: date, until: date) -> str:
    """창 안에 배포 시도가 하나도 없으면 빈 문자열."""
    start = datetime.combine(since, datetime.min.time(), KST)
    end = datetime.combine(until + timedelta(days=1), datetime.min.time(), KST)
    window = f"{start.astimezone(timezone.utc):%Y-%m-%dT%H:%M:%SZ}..{end.astimezone(timezone.utc):%Y-%m-%dT%H:%M:%SZ}"

    outcomes, excluded, deploy_jobs = [], {}, []
    for run in gh_lines(f"actions/workflows/deploy.yml/runs?created={window}&per_page=100",
                        ".workflow_runs[] | {id, conclusion}"):
        if run["conclusion"] is None:
            continue
        kind, job = classify(run, [] if run["conclusion"] == "skipped" else jobs_of(run["id"]))
        if kind in ("success", "failure"):
            outcomes.append((at(job["completed_at"]), kind))
            if kind == "success":
                deploy_jobs.append(job)
        else:
            excluded[kind] = excluded.get(kind, 0) + 1

    everything = sorted(
        ({"tag": r["tag_name"], "at": at(r["published_at"]), "body": r["body"] or ""}
         for r in gh_lines("releases?per_page=100", ".[] | {tag_name, published_at, body}")
         if r["tag_name"].startswith("prod-") and r["published_at"]),
        key=lambda r: r["at"])
    releases = [r for r in everything if start <= r["at"] < end]
    if not releases and not outcomes:
        return ""

    tags = {r["tag"] for r in releases}
    changes = [c for c in changes_of(everything) if c["release"] in tags]

    parts = []
    published = {r["tag"]: r["at"] for r in releases}
    for release, service, image_sha in sorted({(c["release"], c["service"], c["image_sha"]) for c in changes}):
        runs = gh_lines(f"actions/workflows/{SERVICES[service][0]}/runs?head_sha={image_sha}&status=success",
                        ".workflow_runs[] | {id}")
        # 그 릴리스를 만든 배포 잡 = 릴리스보다 먼저 끝난 성공 배포 중 가장 늦은 것
        before = [j for j in deploy_jobs if at(j["completed_at"]) <= published[release]]
        if not runs or not before:
            continue
        merged = commits_between(None, image_sha, [])[0][1]
        deploy_job = max(before, key=lambda j: at(j["completed_at"]))
        part = segments(jobs_of(runs[0]["id"]), deploy_job, merged)
        if part:
            parts.append(part)
    return render(since, until, releases, outcomes, excluded, changes, parts)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--since", type=date.fromisoformat)
    ap.add_argument("--until", type=date.fromisoformat)
    a = ap.parse_args()
    since, until = last_month(datetime.now(KST).date())
    text = collect(a.since or since, a.until or until)
    Path(a.out).write_text(text, encoding="utf-8")
    print(text or "창 안에 배포 시도가 없다.")


if __name__ == "__main__":
    main()
