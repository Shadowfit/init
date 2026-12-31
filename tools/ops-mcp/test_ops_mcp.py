"""python -m pytest tools/ops-mcp -q — 가짜 백엔드와 지표 서버로 돈다."""
import asyncio
import json
import re
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import answers  # noqa: E402
import ops_client  # noqa: E402
import server  # noqa: E402

SECRET = "leak-me@example.com"
MEMBER_ID = 987654321
PAGE = {"page": 0, "size": 100, "totalPages": 1}
ADMIN = {
    "/admin/stats/overview": {"baseDate": "2026-12-31", "todaySessionCount": 3, "sessionCountByStatus": {"COMPLETED": 2},
                              "todayAverageSyncRate": 71.5, "todayNewMemberCount": 1, "activeMemberCount": 4,
                              "activeMemberWindowDays": 7, "email": SECRET},
    "/admin/stats/daily": [{"date": "2026-12-31", "sessionCount": 3, "completedCount": 2, "averageSyncRate": 71.5,
                            "newMemberCount": 1, "username": SECRET}],
    "/admin/stats/activation": [{"weekStart": "2026-12-28", "joinedCount": 5, "startedCount": 3, "completedCount": 2,
                                 "returnDueCount": 1, "returnedCount": 1, "memberId": MEMBER_ID}],
    "/admin/stats/exercise-funnel": {"from": "2026-12-01", "to": "2026-12-31", "agreedMembers": 2,
                                     "stages": [{"stage": "OPENED", "attempts": 4, "memberId": MEMBER_ID}]},
    "/admin/outbox/failed": {**PAGE, "totalElements": 3, "content": [
        {"id": 1, "eventType": "STOP_ANALYSIS", "aggregateId": MEMBER_ID, "lastError": f"StatusRuntimeException: UNAVAILABLE {SECRET}",
         "createdAt": "2026-12-30T01:00:00", "lastRequeuedBy": SECRET},
        {"id": 2, "eventType": "STOP_ANALYSIS", "aggregateId": MEMBER_ID, "lastError": "StatusRuntimeException: 10.0.0.1",
         "createdAt": [2026, 12, 29, 1, 0], "lastRequeuedBy": None},
        {"id": 3, "eventType": "SEND_PUSH", "aggregateId": MEMBER_ID, "lastError": f"회원 {SECRET} 에게 못 보냄",
         "createdAt": "2026-12-28T01:00:00", "lastRequeuedBy": None}]},
    "/admin/daily-jobs": [{"jobName": "OUTBOX_CLEANUP", "label": "아웃박스 정리", "days": [
        {"date": "2026-12-31", "status": "FAILED", "attempts": 1, "affectedCount": None, "error": "DataAccessException"}]}],
    "/admin/sessions/delivery": {"days": 7, "ok": 5, "lost": 1, "unknown": 0, "phoneToAi": 1, "aiToBackend": 0, "backendToDb": 0,
                                 "recent": [{"sessionId": MEMBER_ID}]},
    "/admin/changes": {**PAGE, "totalElements": 1, "content": [
        {"id": 1, "changedAt": "2026-12-30T10:00:00", "changedBy": SECRET, "exerciseId": 1, "summary": "정석 80 → 78", "reason": SECRET}]},
    "/admin/verdict-reports": {**PAGE, "totalElements": 1, "content": [
        {"id": 1, "sessionId": MEMBER_ID, "exerciseName": "스쿼트", "reason": "NOT_COUNTED", "reviewedBy": SECRET}]},
}


class Fake(BaseHTTPRequestHandler):
    seen, status, location, metrics = [], 200, None, {}

    def do_GET(self):
        url = urlsplit(self.path)
        Fake.seen.append((self.command, url.path, parse_qs(url.query)))
        if url.path == "/api/v1/query":
            rows = Fake.metrics["before" if "offset+6d" in self.path else "now"]
            body = {"data": {"result": [{"metric": {"reason": r}, "value": [0, v]} for r, v in rows]}}
        else:
            body = ADMIN.get(url.path)
        self.send_response(Fake.status)
        if Fake.location:
            self.send_header("Location", Fake.location)
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())

    def log_message(self, *args):
        pass


@pytest.fixture
def fake(monkeypatch, tmp_path):
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=lambda: httpd.serve_forever(0.02), daemon=True).start()
    Fake.seen, Fake.status, Fake.location = [], 200, None
    Fake.metrics = {"now": [("rejected", "8")], "before": [("rejected", "1")]}
    (tmp_path / "token").write_text("test-token\n", encoding="utf-8")
    url = f"http://127.0.0.1:{httpd.server_port}"
    for key, value in {"OPS_BASE_URL": url, "OPS_PROMETHEUS_URL": url, "OPS_TOKEN_FILE": str(tmp_path / "token"),
                       "OPS_AUDIT_FILE": str(tmp_path / "logs" / "audit.jsonl")}.items():
        monkeypatch.setenv(key, value)
    yield tmp_path
    httpd.shutdown()


def audit(tmp_path):
    return [json.loads(line) for line in (tmp_path / "logs" / "audit.jsonl").read_text(encoding="utf-8").splitlines()]


def tools():
    return asyncio.run(server.server.list_tools())


def test_every_tool_answers_without_identifying_anyone(fake):
    for tool in tools():
        result = getattr(server, tool.name)()
        text = json.dumps(result, ensure_ascii=False)
        assert result["ok"], (tool.name, text)
        assert not [s for s in (SECRET, str(MEMBER_ID), "@", "10.0.0.1") if s in text], tool.name


def test_all_ten_tools_are_marked_read_only():
    found = [t.model_dump(by_alias=True)["annotations"] for t in tools()]
    assert len(found) == 10
    assert all(a["readOnlyHint"] is True and a["destructiveHint"] is False for a in found)


def test_only_get_is_ever_sent(fake):
    for tool in tools():
        getattr(server, tool.name)()
    assert {method for method, *_ in Fake.seen} == {"GET"}
    source = Path(ops_client.__file__).read_text(encoding="utf-8")
    assert re.findall(r'method="(\w+)"', source) == ["GET"] and "data=" not in source


@pytest.mark.parametrize("name", ["requeue", "../admin/members", "members", "/admin/members"])
def test_unknown_address_has_no_way_in(fake, name):
    with pytest.raises(KeyError):
        server.client().admin(name)
    assert Fake.seen == []


@pytest.mark.parametrize("days", [0, 91, -1, "7", "7&page=1", 1.5, True, None])
def test_bad_arguments_never_reach_the_server(fake, days):
    assert server.session_trend(days)["ok"] is False
    assert Fake.seen == []


@pytest.mark.parametrize("status, word", [(401, "토큰"), (403, "권한"), (500, "500")])
def test_refusals_are_explained_and_audited(fake, status, word):
    Fake.status = status
    result = server.today_overview()
    assert result["ok"] is False and word in result["error"]
    assert audit(fake)[-1]["outcome"].startswith("refused")


def test_redirect_does_not_carry_the_token_away(fake):
    Fake.status, Fake.location = 302, "/admin/members"
    assert server.today_overview()["ok"] is False
    assert [path for _, path, _ in Fake.seen] == ["/admin/stats/overview"]


def test_audit_has_start_and_end_but_no_token_or_answer(fake):
    server.session_trend(5)
    lines = audit(fake)
    assert [(l["tool"], l["args"], l["outcome"]) for l in lines] == [
        ("session_trend", {"days": 5}, "start"), ("session_trend", {"days": 5}, "ok")]
    assert "test-token" not in json.dumps(lines) and "71.5" not in json.dumps(lines)


def test_no_audit_no_answer(fake, monkeypatch):
    (fake / "blocked").write_text("", encoding="utf-8")
    monkeypatch.setenv("OPS_AUDIT_FILE", str(fake / "blocked" / "audit.jsonl"))
    assert server.today_overview() == {"ok": False, "error": "감사 기록을 쓸 수 없어 조회하지 않았다"}
    assert Fake.seen == []


@pytest.mark.parametrize("url", ["https://api.example.com", "http://127.0.0.1.example.com", "http://10.0.0.5:8080",
                                 "http://localhost@evil.example", "file:///etc/passwd", ""])
def test_only_this_computer(url):
    with pytest.raises(SystemExit):
        ops_client.require_loopback(url)


def test_missing_metric_is_not_zero(fake):
    Fake.metrics = {"now": [], "before": []}
    assert server.weekly_report_fallback()["ok"] is False


def test_grouping(fake):
    groups = server.failed_outbox()["data"]["groups"]
    assert [(g["eventType"], g["error"], g["count"]) for g in groups] == [
        ("SEND_PUSH", "알 수 없음", 1), ("STOP_ANALYSIS", "StatusRuntimeException", 2)]
    assert groups[1]["oldest"] == "2026-12-29T01:00"
    assert server.weekly_report_fallback()["data"]["reasons"] == [{"reason": "rejected", "recent": 8.0, "before": 1.0}]
    assert answers.judgement_changes(server.client())["recent"][0]["hasReason"] is True


def test_dates_become_text():
    assert [answers.day(v) for v in ([2026, 1, 2], [2026, 1, 2, 9, 5, 7, 123], "2026-01-02", None)] == [
        "2026-01-02", "2026-01-02T09:05:07", "2026-01-02", None]


def test_metric_window_fits_what_is_kept(fake):
    """앞 기간까지 7일 안에 들어야 한다. 넘으면 «전에는 0건» 이라는 틀린 답이 나온다."""
    assert server.weekly_report_fallback(4)["ok"] is False
    assert server.weekly_report_fallback()["ok"] is True
    queries = [q["query"][0] for _, path, q in Fake.seen if path == "/api/v1/query"]
    assert "[3d]" in queries[0] and "offset 6d" in queries[1] and "{" not in "".join(queries)
