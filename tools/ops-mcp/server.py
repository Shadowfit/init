"""운영 데이터를 읽기 전용으로 물어보는 MCP 서버 (#1683). 실행·설정은 README.md.

표준 입출력(stdio)으로만 돈다 — 포트를 열지 않는다.
"""
import os
from pathlib import Path

from mcp.server import MCPServer
from mcp.types import ToolAnnotations

import answers
from ops_client import OpsClient, OpsError

HERE = Path(__file__).resolve().parent
READ_ONLY = ToolAnnotations(read_only_hint=True, destructive_hint=False, open_world_hint=False)

server = MCPServer("shadowfit-ops", instructions=(
    "Shadowfit 운영 숫자를 읽기만 한다. 도구가 준 값에 없는 숫자나 원인을 만들지 말고, 모르면 모른다고 답한다. "
    "회원 한 사람에 대한 질문과 무언가를 바꾸는 요청에는 답할 수 없다 — 관리자 웹을 쓰라고 안내한다."))


def client():
    return OpsClient(os.environ.get("OPS_BASE_URL", "http://127.0.0.1:8080"),
                     os.environ.get("OPS_PROMETHEUS_URL", "http://127.0.0.1:9091"),
                     os.environ.get("OPS_TOKEN_FILE", HERE / ".token"),
                     os.environ.get("OPS_AUDIT_FILE", HERE / "logs" / "audit.jsonl"))


def ask(name, **args):
    """answers 의 같은 이름 함수를 감사 기록과 함께 부른다. 실패 이유는 답으로 돌려준다."""
    c = client()
    try:
        return {"ok": True, "data": c.audited(name, args, lambda: getattr(answers, name)(c, **args))}
    except OpsError as e:
        return {"ok": False, "error": str(e)}


@server.tool(annotations=READ_ONLY)
def today_overview() -> dict:
    """오늘 운동 수, 상태별 운동 수(전체 기간), 오늘 평균 싱크로율, 오늘 가입자, 최근 활성 회원 수."""
    return ask("today_overview")


@server.tool(annotations=READ_ONLY)
def session_trend(days: int = 14) -> dict:
    """날짜별 운동 수·완료 수·평균 싱크로율·가입자 수. days 는 1~90."""
    return ask("session_trend", days=days)


@server.tool(annotations=READ_ONLY)
def failed_outbox() -> dict:
    """전달에 실패해 멈춘 아웃박스 이벤트를 종류와 오류 이름별로 센다. read 가 total 보다 작으면 일부만 센 것이다."""
    return ask("failed_outbox")


@server.tool(annotations=READ_ONLY)
def nightly_jobs(days: int = 7) -> dict:
    """하루 한 번 도는 작업의 날짜별 결과(성공·실패·안 돎). days 는 1~30."""
    return ask("nightly_jobs", days=days)


@server.tool(annotations=READ_ONLY)
def data_delivery(days: int = 7) -> dict:
    """운동 데이터가 휴대폰→AI→백엔드→DB 중 어디서 빠졌는지, 빠진 운동 수. days 는 1~90."""
    return ask("data_delivery", days=days)


@server.tool(annotations=READ_ONLY)
def weekly_report_fallback(days: int = 3) -> dict:
    """주간 리포트가 AI 문장 대신 규칙 문장으로 나간 수를 이유별로, 최근 days 일과 그 앞 days 일을 비교한다. days 는 1~3."""
    return ask("weekly_report_fallback", days=days)


@server.tool(annotations=READ_ONLY)
def new_member_activation(weeks: int = 8) -> dict:
    """가입한 주마다 몇 명이 첫 운동을 시작하고, 마치고, 7일 안에 돌아왔나. weeks 는 1~26."""
    return ask("new_member_activation", weeks=weeks)


@server.tool(annotations=READ_ONLY)
def workout_funnel(days: int = 30) -> dict:
    """운동 화면을 연 것마다 가장 멀리 간 단계 하나에만 센 수(이용 기록에 동의한 회원만). days 는 1~365.
    누적 깔때기가 아니다 — 한 단계의 수에 그 뒤까지 간 것은 들어 있지 않고, 모든 단계를 더하면 연 횟수다."""
    return ask("workout_funnel", days=days)


@server.tool(annotations=READ_ONLY)
def judgement_changes() -> dict:
    """자세 판정 설정을 최근에 언제 무엇에서 무엇으로 바꿨나(최대 20건). 누가 바꿨는지는 주지 않는다."""
    return ask("judgement_changes")


@server.tool(annotations=READ_ONLY)
def open_verdict_reports() -> dict:
    """아직 확인하지 않은 «판정이 틀렸어요» 신고를 운동과 이유별로 센다."""
    return ask("open_verdict_reports")


if __name__ == "__main__":
    client()  # 주소가 잘못됐으면 첫 질문이 아니라 지금 멈춘다
    server.run("stdio")
