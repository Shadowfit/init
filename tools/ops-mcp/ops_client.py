"""운영 조회 창구 — 정해진 주소만 GET 으로 부르고, 부를 때마다 감사 기록을 남긴다 (#1683).

MCP 와 상관없는 부분만 여기 둔다. 표준 라이브러리만 쓴다.

막는 것
- 쓰기: 이 파일에는 GET 말고 다른 메서드로 보내는 길이 없다.
- 정해지지 않은 주소: PATHS·PROMQL 의 이름으로만 부른다. 모델이 주소·SQL·PromQL 을 쓸 수 없다.
- 바깥 서버: 주소가 이 컴퓨터(loopback)가 아니면 시작하지 않는다.
- 기록 없는 조회: 감사 기록을 못 쓰면 조회도 하지 않는다.
"""
import ipaddress
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

PATHS = {
    "overview": "/admin/stats/overview",
    "daily": "/admin/stats/daily",
    "activation": "/admin/stats/activation",
    "exercise_funnel": "/admin/stats/exercise-funnel",
    "outbox_failed": "/admin/outbox/failed",
    "daily_jobs": "/admin/daily-jobs",
    "delivery": "/admin/sessions/delivery",
    "changes": "/admin/changes",
    "verdict_reports": "/admin/verdict-reports",
}
_FALLBACK = "shadowfit_report_weekly_fallback_total"


def _grown(offset, start):
    """늘어난 수. increase() 는 기간 안에 처음 생긴 카운터의 첫 값을 세지 않는다 — 1건뿐이면 0 으로 나온다.
    기간이 시작되기 전 하루 동안 없던 카운터라면 첫 값을 더한다."""
    grown = f"increase({_FALLBACK}[{{days}}d]{offset})"
    first = f"(min_over_time({_FALLBACK}[{{days}}d]{offset}) unless last_over_time({_FALLBACK}[1d] offset {start}d))"
    return f"sum by (reason) (({grown} + {first}) or {grown})"


# {days}·{twice} 자리에는 검사한 정수만 들어간다.
PROMQL = {
    "fallback_now": _grown("", "{days}"),
    "fallback_before": _grown(" offset {days}d", "{twice}"),
}
TIMEOUT_SECONDS = 10


class OpsError(Exception):
    """모델에게 그대로 보여 줘도 되는 실패 이유. 주소·토큰·응답 본문을 넣지 않는다."""


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """다른 주소로 넘기면 관리자 토큰이 따라간다 — 따라가지 않는다."""

    def redirect_request(self, *args, **kwargs):
        return None


# ProxyHandler({}) — 환경변수의 프록시로 토큰이 나가지 않게 한다.
_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect)


def require_loopback(url):
    parts = urllib.parse.urlsplit(url)
    host = parts.hostname or ""
    try:
        local = ipaddress.ip_address(host).is_loopback
    except ValueError:
        local = host == "localhost"
    if parts.scheme not in ("http", "https") or not local:
        raise SystemExit(f"이 컴퓨터의 주소만 쓸 수 있다: {url}")
    return url.rstrip("/")


class OpsClient:
    def __init__(self, base_url, prometheus_url, token_file, audit_file):
        self.base_url = require_loopback(base_url)
        self.prometheus_url = require_loopback(prometheus_url)
        self.token_file = Path(token_file)
        self.audit_file = Path(audit_file)

    def audited(self, tool, args, read):
        """조회 앞에 «시작», 뒤에 «결과» 를 적는다. 시작을 못 적으면 조회하지 않는다. 답의 내용은 적지 않는다."""
        try:
            self._record(tool, args, "start")
        except OSError as e:
            raise OpsError("감사 기록을 쓸 수 없어 조회하지 않았다") from e
        outcome = "error"
        try:
            result = read()
            outcome = "ok"
            return result
        except OpsError as e:
            outcome = f"refused: {e}"
            raise
        finally:
            self._record(tool, args, outcome)

    def _record(self, tool, args, outcome):
        self.audit_file.parent.mkdir(parents=True, exist_ok=True)
        line = {"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "osUser": os.environ.get("USERNAME")
                or os.environ.get("USER"), "tool": tool, "args": args, "outcome": outcome}
        with self.audit_file.open("a", encoding="utf-8") as f:
            f.write(json.dumps(line, ensure_ascii=False) + "\n")

    def admin(self, name, **params):
        try:
            token = self.token_file.read_text(encoding="utf-8").strip()
        except OSError as e:
            raise OpsError("관리자 토큰 파일을 읽을 수 없다(OPS_TOKEN_FILE)") from e
        url = self.base_url + PATHS[name]
        if params:
            url += "?" + urllib.parse.urlencode(params)
        return self._get(url, {"Authorization": f"Bearer {token}"})

    def metric(self, name, days):
        """{라벨 값: 증가량}. 지표 서버가 꺼져 있거나 기록이 없으면 0 이 아니라 실패다."""
        query = PROMQL[name].format(days=int(days), twice=2 * int(days))
        body = self._get(self.prometheus_url + "/api/v1/query?" + urllib.parse.urlencode({"query": query}), {})
        rows = body.get("data", {}).get("result", [])
        return {r["metric"].get("reason", ""): float(r["value"][1]) for r in rows}

    @staticmethod
    def _get(url, headers):
        request = urllib.request.Request(url, headers={"Accept": "application/json", **headers}, method="GET")
        try:
            with _opener.open(request, timeout=TIMEOUT_SECONDS) as response:
                return json.load(response)
        except urllib.error.HTTPError as e:
            reason = {401: "로그인이 풀렸다. 관리자 토큰을 다시 받아야 한다", 403: "관리자 권한이 없다"}
            raise OpsError(reason.get(e.code, f"서버가 {e.code} 로 답했다")) from e
        except (urllib.error.URLError, TimeoutError, ValueError) as e:
            raise OpsError("서버에 닿지 못했거나 답을 읽을 수 없다") from e
