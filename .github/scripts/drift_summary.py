#!/usr/bin/env python3
"""terraform show -json 결과에서 «무엇이 어긋났나» 만 뽑아 알림 글로 (.github/workflows/terraform-drift.yml).

저장소가 공개다 — 실행 로그·알림에 **값**(IP·ARN·태그 등)을 남기지 않는다. 리소스 주소(코드에 이미 있는 이름)와
동작(생성·변경·삭제·교체)만 쓴다. 그래서 plan 원문은 어디에도 출력하지 않는다.

두 가지를 나눠 보인다:
  resource_drift   — Terraform 밖에서(콘솔·CLI) 바뀐 것. 상태 파일과 실제가 다르다.
  resource_changes — 지금 apply 하면 바뀔 것. 위 드리프트를 되돌리는 것 + «머지됐는데 apply 안 된 코드».

입력: 표준 입력의 plan JSON. 출력: 표준 출력의 JSON 한 줄 {"kind": "drift", "text": ..., "count": N}.
count 가 0 이면 어긋남이 없다(워크플로가 알림을 안 보낸다). 표준 라이브러리만.
"""
import json
import os
import sys

MAX_LINES = 15

ACTION = {
    ("create",): "생성",
    ("update",): "변경",
    ("delete",): "삭제",
    ("delete", "create"): "교체(지우고 다시 만듦)",
    ("create", "delete"): "교체(만들고 지움)",
}


def label(actions) -> str:
    return ACTION.get(tuple(actions), "/".join(actions))


def pick(items):
    """관리 리소스 중 실제로 뭔가 하는 것만 (주소, 동작)."""
    out = []
    for rc in items or []:
        if rc.get("mode") == "data":
            continue
        actions = rc.get("change", {}).get("actions", [])
        if not actions or actions in (["no-op"], ["read"]):
            continue
        out.append((rc.get("address", "?"), label(actions)))
    return sorted(out)


def lines_for(title, pairs):
    if not pairs:
        return []
    lines = [f"{title} ({len(pairs)}개):"]
    lines += [f"• `{addr}` — {act}" for addr, act in pairs[:MAX_LINES]]
    if len(pairs) > MAX_LINES:
        lines.append(f"• … 외 {len(pairs) - MAX_LINES}개")
    return lines


def build(plan: dict, run_url: str = "") -> dict:
    drift = pick(plan.get("resource_drift"))
    changes = pick(plan.get("resource_changes"))
    count = len(changes) + len(drift)
    if count == 0:
        return {"kind": "drift", "count": 0, "text": "🟢 Terraform 코드와 AWS 가 같다"}
    lines = ["🟠 Terraform 코드와 실제 AWS 가 어긋났다 — 고치지는 않았다(apply 는 사람이)"]
    lines += lines_for("Terraform 밖에서 바뀐 것", drift)
    lines += lines_for("apply 하면 바뀔 것", changes)
    if changes and not drift:
        lines.append("밖에서 바뀐 건 없다 — 머지된 코드가 아직 apply 안 됐을 가능성이 크다.")
    lines.append("자세히 보기: infra/terraform 에서 terraform plan (값은 공개 로그에 남기지 않는다)")
    if run_url:
        lines.append(f"실행: {run_url}")
    return {"kind": "drift", "count": count, "text": "\n".join(lines)}


if __name__ == "__main__":
    json.dump(build(json.load(sys.stdin), os.environ.get("RUN_URL", "")), sys.stdout, ensure_ascii=False)
