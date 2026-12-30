"""CloudWatch 알람(SNS) → Slack/Discord 웹훅.

SNS 의 HTTPS 구독은 SNS 고유 JSON 을 그대로 POST 하는데 Slack·Discord 웹훅은 그 형식을 받지 않는다.
그 사이를 잇는 것이 이 함수의 전부다.

웹훅 URL 은 시크릿이라 Terraform 이 만들지 않는다 — SSM Parameter Store(SecureString)에서 읽는다
(infra/README.md 「알람」). 코드·환경변수·로그에 URL 을 남기지 않는다.
"""
import json
import os
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

import boto3

import recent_changes

_STATE_MARK = {"ALARM": "🔴", "OK": "🟢", "INSUFFICIENT_DATA": "⚪"}

# 알람마다 대응 문서의 절로 가는 링크를 붙인다(§1-12). 절 제목 = 알람 이름에서 접두사(shadowfit-prod-)를 뺀 것.
# 절이 빠지지 않았는지는 test_alert_forwarder.py 가 terraform 의 알람 이름과 맞춰 본다.
_RUNBOOK_URL = "https://github.com/Shadowfit/init/blob/main/docs/alarm-runbook.md"
_FUNCTION_SUFFIX = "alert-forwarder"


def _webhook_url() -> str:
    ssm = boto3.client("ssm")
    return ssm.get_parameter(Name=os.environ["WEBHOOK_PARAM"], WithDecryption=True)["Parameter"]["Value"]


def runbook_link(alarm_name: str) -> str:
    """대응 문서 링크. 접두사는 이 함수의 이름(<접두사>alert-forwarder)에서 얻는다 — 모르면 문서 맨 위로 보낸다."""
    prefix = os.environ.get("AWS_LAMBDA_FUNCTION_NAME", "").removesuffix(_FUNCTION_SUFFIX)
    if prefix and alarm_name.startswith(prefix):
        return f"{_RUNBOOK_URL}#{alarm_name[len(prefix):]}"
    return _RUNBOOK_URL


def recent_change_lines() -> list[str]:
    """알람 직전 24시간의 변경(#1474). 못 읽어도 알람은 그대로 나가야 하므로 어떤 오류도 밖으로 내지 않는다."""
    log_group = os.environ.get("LOG_GROUP")
    if not log_group:
        return []
    try:
        changes, missed = recent_changes.collect(datetime.now(timezone.utc) - timedelta(hours=24), log_group)
        found = [line[:220] for line in recent_changes.lines(changes, missed)]
    except Exception as e:  # noqa: BLE001
        print(f"최근 변경을 못 읽었다: {type(e).__name__}")
        found = ["- 확인 못 함"]
    return ["최근 24시간에 바뀐 것 (Terraform·비밀값은 15분쯤 늦게 보일 수 있음)", *found]


def format_message(alarm: dict) -> str:
    """CloudWatch 알람 상태 변화 메시지(SNS Message 의 JSON)를 사람이 읽는 몇 줄로."""
    state = alarm.get("NewStateValue", "?")
    lines = [
        f"{_STATE_MARK.get(state, '❔')} [{state}] {alarm.get('AlarmName', '(이름 없음)')}",
    ]
    if alarm.get("AlarmDescription"):
        lines.append(alarm["AlarmDescription"])
    # 복구(OK)에는 할 일이 없으니 붙이지 않는다. <> 로 감싸면 Discord 가 미리보기 카드를 만들지 않고, Slack 에서도 링크다.
    if state == "ALARM":
        lines.append(f"대응: <{runbook_link(alarm.get('AlarmName', ''))}>")
        lines += recent_change_lines()
    if alarm.get("NewStateReason"):
        lines.append(f"사유: {alarm['NewStateReason']}")
    if alarm.get("StateChangeTime"):
        lines.append(f"시각: {alarm['StateChangeTime']}")
    return "\n".join(lines)


def text_of(raw: str) -> str:
    """SNS Message 한 건을 보낼 글로.

    - CloudWatch 알람 상태 변화(JSON, AlarmName 있음) → format_message
    - 이미 글을 만들어 보낸 메시지(JSON, {"kind": …, "text": …}) → text 그대로. 배포 결과 알림(deploy.yml notify, §1-13)이 쓴다.
    - 그 밖(콘솔의 SNS 시험 발행 등) → 버리지 않고 «ℹ️ 원문»
    """
    try:
        msg = json.loads(raw)
    except (ValueError, TypeError):
        return f"ℹ️ {raw}"
    if isinstance(msg, dict) and isinstance(msg.get("text"), str) and "kind" in msg:
        return msg["text"]
    if isinstance(msg, dict) and "AlarmName" in msg:
        return format_message(msg)
    return f"ℹ️ {raw}"


def in_maintenance(now: datetime) -> bool:
    """지금이 점검 시간인가 (#1470). 앱이 읽는 안내 파일을 그대로 읽는다.

    끝나는 시각이 지나면 파일이 남아 있어도 False 라 저절로 평소로 돌아간다. 못 읽으면 False — 진짜 장애일 때 조용해지면 안 된다.
    """
    url = os.environ.get("SERVICE_STATUS_URL", "")
    if not url:
        return False
    try:
        with urllib.request.urlopen(url, timeout=3) as res:
            body = json.loads(res.read(4096))
        return datetime.fromisoformat(body["startsAt"]) <= now < datetime.fromisoformat(body["endsAt"])
    except Exception:  # 404(평소)·연결 실패·형식 오류가 모두 «점검 아님» 이다
        return False


def build_payload(url: str, text: str, quiet: bool = False) -> dict:
    """Discord 는 content, Slack 은 text. 호스트로 가른다 — 둘 다 넣는 편법은 쓰지 않는다.

    quiet: 점검 중. 버리지 않고 소리 없이 보낸다 — CloudWatch 는 상태가 바뀔 때만 알리므로, 버리면 점검이 끝난 뒤에도
    이어지는 알람을 아무도 모른다.
    """
    host = (urlparse(url).hostname or "").lower()
    if quiet:
        text = f"🔧 점검 중 — {text}"
    if host == "discord.com" or host.endswith(".discord.com") or host == "discordapp.com":
        payload = {"content": text[:1900]}  # Discord 한도 2000자
        if quiet:
            payload["flags"] = 4096  # SUPPRESS_NOTIFICATIONS
        return payload
    return {"text": text}


def post(url: str, payload: dict) -> None:
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            # Discord 는 기본 Python-urllib UA 를 403 으로 막는다.
            "User-Agent": "shadowfit-alert-forwarder/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10):
        pass


def handler(event, context):
    url = _webhook_url()
    quiet = in_maintenance(datetime.now(timezone.utc))
    for record in event.get("Records", []):
        text = text_of(record["Sns"]["Message"])
        try:
            post(url, build_payload(url, text, quiet))
        except urllib.error.HTTPError as e:
            # URL 은 메시지에 넣지 않는다. 예외를 올리면 SNS 가 비동기 호출을 재시도한다.
            raise RuntimeError(f"웹훅이 HTTP {e.code} 로 거절했다") from None
    return {"sent": len(event.get("Records", []))}
