"""조회 결과를 «답에 필요한 칸만» 남긴 모양으로 바꾼다 (#1683).

빼는 칸을 고르지 않고 **남기는 칸을 고른다** — API 에 칸이 늘어도 저절로 새지 않는다.
회원 이메일·이름·번호, 세션 번호, 관리자 이메일은 어디에서도 남기지 않는다.
"""
import re
from collections import Counter

from ops_client import OpsError

# 실패 원인은 자유로운 글이라 값이 섞일 수 있다. 예외 종류로 보이는 이름만 남긴다.
ERROR_NAME = re.compile(r"\b(?:[A-Z][A-Za-z0-9]*(?:Exception|Error)|[A-Z]+(?:_[A-Z]+)+|UNAVAILABLE|INTERNAL|UNAUTHENTICATED)\b")
PAGE = 100
MAX_PAGES = 10


def between(name, value, low, high):
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise OpsError(f"{name} 는 {low}~{high} 사이의 정수여야 한다")
    return value


def day(value):
    """백엔드는 날짜를 [2026, 12, 31, 9, 0] 처럼 준다. 모델이 헷갈리지 않게 2026-12-31T09:00 으로 바꾼다."""
    if not isinstance(value, list) or len(value) < 3:
        return value
    date, time = "-".join(f"{n:02d}" for n in value[:3]), ":".join(f"{n:02d}" for n in value[3:6])
    return f"{date}T{time}" if time else date


def keep(row, *fields):
    return {f: day(row.get(f)) for f in fields}


def all_pages(client, name, **params):
    """(행들, 전체 건수). 다 못 읽으면 전체 건수가 행 수보다 크다 — 부르는 쪽이 그 사실을 같이 돌려준다."""
    rows, total = [], 0
    for page in range(MAX_PAGES):
        body = client.admin(name, page=page, size=PAGE, **params)
        rows += body["content"]
        total = body["totalElements"]
        if not body["content"] or len(rows) >= total:
            break
    return rows, total


def error_name(text):
    found = ERROR_NAME.search(text or "")
    return found.group(0) if found else "알 수 없음"


def today_overview(client):
    return keep(client.admin("overview"), "baseDate", "todaySessionCount", "sessionCountByStatus", "todayAverageSyncRate",
                "todayNewMemberCount", "activeMemberCount", "activeMemberWindowDays")


def session_trend(client, days):
    rows = client.admin("daily", days=between("days", days, 1, 90))
    return [keep(r, "date", "sessionCount", "completedCount", "averageSyncRate", "newMemberCount") for r in rows]


def failed_outbox(client):
    rows, total = all_pages(client, "outbox_failed")
    groups = {}
    for r in rows:
        g = groups.setdefault((r["eventType"], error_name(r.get("lastError"))), {"count": 0, "oldest": None, "newest": None})
        g["count"] += 1
        created = day(r["createdAt"])
        g["oldest"] = min(filter(None, (g["oldest"], created)))
        g["newest"] = max(filter(None, (g["newest"], created)))
    return {"total": total, "read": len(rows),
            "groups": [{"eventType": t, "error": e, **g} for (t, e), g in sorted(groups.items())]}


def nightly_jobs(client, days):
    rows = client.admin("daily_jobs", days=between("days", days, 1, 30))
    return [{**keep(r, "jobName", "label"),
             "days": [{**keep(d, "date", "status", "attempts", "affectedCount"),
                       "error": error_name(d["error"]) if d.get("error") else None} for d in r["days"]]} for r in rows]


def data_delivery(client, days):
    return keep(client.admin("delivery", days=between("days", days, 1, 90)),
                "days", "ok", "lost", "unknown", "phoneToAi", "aiToBackend", "backendToDb")


def weekly_report_fallback(client, days):
    between("days", days, 1, 3)  # 지표는 7일만 보관한다(docker-compose.yml) — 앞 기간까지 있어야 비교가 된다
    now, before = client.metric("fallback_now", days), client.metric("fallback_before", days)
    if not now and not before:
        raise OpsError("폴백 지표가 없다. 지표 서버가 최근에 켜졌거나 폴백이 한 번도 없었다 — 0건이라고 답하지 말 것")
    return {"days": days, "note": "지표의 증가량이라 재시작이 있으면 실제보다 적을 수 있다",
            "reasons": [{"reason": r, "recent": round(now.get(r, 0), 1), "before": round(before.get(r, 0), 1)}
                        for r in sorted({*now, *before})]}


def new_member_activation(client, weeks):
    rows = client.admin("activation", weeks=between("weeks", weeks, 1, 26))
    return [keep(r, "weekStart", "joinedCount", "startedCount", "completedCount", "returnDueCount", "returnedCount") for r in rows]


def workout_funnel(client, days):
    body = client.admin("exercise_funnel", days=between("days", days, 1, 365))
    return {**keep(body, "from", "to", "agreedMembers"),
            "note": "attempts 는 그 단계가 가장 멀리 간 곳인 횟수다. 누적이 아니라서 뒤 단계가 앞 단계보다 클 수 있다. 합계가 연 횟수다.",
            "stages": [keep(s, "stage", "attempts") for s in body["stages"]]}


def judgement_changes(client):
    """누가 바꿨는지(관리자 이메일)와 자유롭게 적는 이유는 돌려주지 않는다 — 이유가 적혀 있는지만."""
    body = client.admin("changes", page=0, size=20)
    return {"total": body["totalElements"],
            "recent": [{**keep(r, "changedAt", "exerciseId", "summary"), "hasReason": bool(r.get("reason"))} for r in body["content"]]}


def open_verdict_reports(client):
    rows, total = all_pages(client, "verdict_reports", status="OPEN")
    counts = Counter((r["exerciseName"], r["reason"]) for r in rows)
    return {"total": total, "read": len(rows),
            "groups": [{"exercise": e, "reason": r, "count": c} for (e, r), c in sorted(counts.items())]}
