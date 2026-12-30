"""CloudWatch 알람(SNS) → 최근 로그를 모아 원인 후보를 웹훅으로 뒤따라 보낸다 (#1682).

alert_forwarder 와 따로 돈다. 여기가 실패해도 원래 알람은 나간다. 그래서 예외를 올리지 않는다(재시도 = 중복 호출).
"""
import collections
import os
import json
from datetime import datetime, timedelta, timezone

import boto3

import alert_forwarder as fw
import analyze
import recent_changes

CONTAINERS = ["shadowfit-backend", "shadowfit-ai", "shadowfit-ai-nginx", "shadowfit-mysql", "shadowfit-edge"]
WINDOW = timedelta(minutes=15)
PER_CONTAINER = 60
MAX_PAGES = 20


def alarm_time(alarm: dict) -> datetime:
    try:
        return datetime.strptime(alarm["StateChangeTime"], "%Y-%m-%dT%H:%M:%S.%f%z")
    except (KeyError, ValueError):
        return datetime.now(timezone.utc)


def collect_logs(client, log_group: str, end: datetime) -> dict[str, list[str]]:
    """컨테이너마다 마지막 PER_CONTAINER 줄. 다 못 읽었으면 그렇다고 한 줄 남긴다."""
    out = {}
    for name in CONTAINERS:
        kwargs = {"logGroupName": log_group, "logStreamNames": [name],
                  "startTime": int((end - WINDOW).timestamp() * 1000),
                  "endTime": int((end + timedelta(minutes=1)).timestamp() * 1000)}
        tail = collections.deque(maxlen=PER_CONTAINER)
        try:
            for _ in range(MAX_PAGES):
                page = client.filter_log_events(**kwargs)
                tail.extend(e["message"].rstrip() for e in page.get("events", []))
                if not page.get("nextToken"):
                    break
                kwargs["nextToken"] = page["nextToken"]
            else:
                tail.append("(로그가 많아 이 뒤를 다 읽지 못했다)")
        except Exception as e:  # noqa: BLE001 — 한 곳이 실패해도 나머지는 모은다
            tail.append(f"(이 컨테이너의 로그를 못 읽었다: {type(e).__name__})")
        out[name] = list(tail)
    return out


def triage(alarm: dict) -> str:
    end = alarm_time(alarm)
    log_group = os.environ["LOG_GROUP"]
    lines = analyze.number_lines(collect_logs(boto3.client("logs"), log_group, end))
    changes, missed = recent_changes.collect(end - timedelta(hours=24), log_group)
    name = alarm.get("AlarmName", "(이름 없음)")
    text = analyze.build_input(f"{name}\n{alarm.get('AlarmDescription', '')}\n{alarm.get('NewStateReason', '')}",
                               lines, recent_changes.lines(changes, missed))
    key = boto3.client("ssm").get_parameter(Name=os.environ["GEMINI_KEY_PARAM"], WithDecryption=True)["Parameter"]["Value"]
    raw = analyze.call_gemini(text, key, os.environ.get("GEMINI_MODEL") or analyze.DEFAULT_MODEL)
    return analyze.report(name, analyze.parse(raw, len(lines)), lines)


def handler(event, context):
    sent = 0
    if fw.in_maintenance(datetime.now(timezone.utc)):
        return {"sent": sent}
    for record in event.get("Records", []):
        try:
            message = record["Sns"]["Message"]
            if not message.startswith("{"):
                continue
            alarm = json.loads(message)
            # 배포 알림·복구(OK)는 분석하지 않는다.
            if not isinstance(alarm, dict) or "AlarmName" not in alarm or alarm.get("NewStateValue") != "ALARM":
                continue
            url = fw._webhook_url()
            fw.post(url, fw.build_payload(url, triage(alarm)))
            sent += 1
        except Exception as e:  # noqa: BLE001 — 예외 글에 URL·키가 섞일 수 있어 종류만 남긴다
            print(f"원인 분석 실패: {type(e).__name__}")
    return {"sent": sent}
