#!/usr/bin/env python3
"""배포 결과를 사람이 읽는 몇 줄로 만든다 (decisions/automation-and-data-pipeline-candidates.md §1-13).

deploy.yml 의 notify job 이 부르고, 결과 JSON 을 SNS(알람과 같은 토픽)로 보낸다 → alert_forwarder Lambda → Discord.
2026-12-07~12-11 배포가 4일 동안 실패했는데 아무 알림이 없었다 — 결과가 Actions 실행 요약에만 남았기 때문이다.

입력은 환경 변수(워크플로가 채운다), 출력은 표준 출력의 JSON 한 줄 {"kind": "deploy", "text": "..."}.
  OUTCOME     success | rolled_back | rollback_failed | failed | cancelled | build_failed
  BACKEND·AI·ADMIN  배포한 이미지 태그(비면 «유지»)
  BUILD_NAME  build_failed 일 때 실패한 CD 워크플로 이름
  DOWNTIME    컨테이너를 바꾸는 동안 못 쓴 시간(§1-17). 없으면 뺀다.
  RECREATED   설정이 그대로인데 다시 만들어진 컨테이너(#1594). 없으면 뺀다.
  RUN_URL     이 배포 실행의 주소
  COMMITS     «#번호 제목» 줄들(직전 성공 배포 뒤 main 에 들어온 PR). 없으면 비운다.
표준 라이브러리만 쓴다.
"""
import json
import os
import sys

MAX_PRS = 10

HEAD = {
    "success": "🟢 배포 성공",
    "rolled_back": "🟠 배포 실패 — 직전 태그로 롤백됨 (이미지만, DB 스키마는 그대로)",
    "rollback_failed": "🔴 배포 실패 — 롤백도 실패, 수동 확인 필요",
    "failed": "🔴 배포 실패",
    "cancelled": "⚪ 배포 취소됨",
    "build_failed": "🔴 이미지 빌드 실패 또는 CRITICAL 취약점 — 배포하지 않았다",
}


def short(tag: str) -> str:
    """sha-<40자> 는 앞 7자만."""
    if tag.startswith("sha-") and len(tag) > 11:
        return tag[:11]
    return tag


def build(env: dict) -> dict:
    outcome = env.get("OUTCOME", "failed")
    lines = [HEAD.get(outcome, f"❔ 배포 결과 알 수 없음: {outcome}")]

    if outcome == "build_failed":
        lines.append(f"실패한 워크플로: {env.get('BUILD_NAME') or '?'}")
    else:
        tags = [(name, env.get(key, "")) for name, key in (("backend", "BACKEND"), ("ai-server", "AI"), ("admin-web", "ADMIN"))]
        changed = [f"{name} `{short(t)}`" for name, t in tags if t]
        lines.append("이미지: " + (", ".join(changed) if changed else "태그 변경 없음(설정만)"))

    if env.get("DOWNTIME"):
        lines.append(f"중단 시간: {env['DOWNTIME']}")
    if env.get("RECREATED"):
        lines.append(f"⚠️ 바꾸지 않았는데 다시 만들어진 컨테이너: {env['RECREATED']}")

    prs = [l.strip() for l in env.get("COMMITS", "").splitlines() if l.strip()]
    if prs:
        more = len(prs) - MAX_PRS
        lines.append("포함된 PR:")
        lines += [f"• {p}" for p in prs[:MAX_PRS]]
        if more > 0:
            lines.append(f"• … 외 {more}개")

    if env.get("RUN_URL"):
        lines.append(f"실행: {env['RUN_URL']}")
    return {"kind": "deploy", "text": "\n".join(lines)}


def outcome_of(job_result: str, host_detail: str) -> str:
    """deploy job 의 결과(success/failure/cancelled)와 호스트 출력에서 읽은 세부(rolled_back 등)를 하나로."""
    if job_result == "success":
        return "success"
    if job_result == "cancelled":
        return "cancelled"
    return host_detail if host_detail in ("rolled_back", "rollback_failed") else "failed"


if __name__ == "__main__":
    env = dict(os.environ)
    if "OUTCOME" not in env:
        env["OUTCOME"] = outcome_of(env.get("JOB_RESULT", ""), env.get("HOST_DETAIL", ""))
    json.dump(build(env), sys.stdout, ensure_ascii=False)
