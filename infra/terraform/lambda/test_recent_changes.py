"""recent_changes 단위 시험 — AWS·네트워크 없이 돈다.

    python -m unittest infra/terraform/lambda/test_recent_changes.py   (저장소 루트에서)
"""
import json
import os
import sys
import time
import types
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

if "boto3" not in sys.modules:
    _boto3_stub = types.ModuleType("boto3")
    setattr(_boto3_stub, "client", lambda *args, **kwargs: None)
    sys.modules["boto3"] = _boto3_stub
sys.path.insert(0, os.path.dirname(__file__))
import alert_forwarder as fw  # noqa: E402
import recent_changes as rc  # noqa: E402

NOW = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
SINCE = NOW - timedelta(hours=24)
TF = "APN/1.0 HashiCorp/1.0 Terraform/1.12.2 (+https://www.terraform.io) terraform-provider-aws/6.14.1"


def event(minutes_ago: int, name: str, agent: str = "aws-cli/2.30", source: str = "ec2.amazonaws.com", params=None, error=None, user="ops-a") -> dict:
    detail = {"eventName": name, "eventSource": source, "userAgent": agent, "requestParameters": params}
    if error:
        detail["errorCode"] = error
    return {"EventTime": NOW - timedelta(minutes=minutes_ago), "Username": user, "CloudTrailEvent": json.dumps(detail)}


class FakeTrail:
    """한 쪽에 두 건씩 주어 여러 쪽을 넘기는 것까지 본다."""

    def __init__(self, events):
        self.events = events

    def lookup_events(self, LookupAttributes, StartTime, MaxResults, NextToken="0"):
        key, value = LookupAttributes[0]["AttributeKey"], LookupAttributes[0]["AttributeValue"]
        rows = [e for e in self.events if key == "ReadOnly" or json.loads(e["CloudTrailEvent"])["eventName"] == value]
        i = int(NextToken)
        return {"Events": rows[i:i + 2], **({"NextToken": str(i + 2)} if i + 2 < len(rows) else {})}


class FakeLogs:
    def __init__(self, *rows):
        self.rows = rows

    def filter_log_events(self, **_):
        return {"events": [{"timestamp": int((NOW - timedelta(minutes=m)).timestamp() * 1000), "message": text} for m, text in self.rows]}


def release(minutes_ago: int, tag: str, body: str) -> dict:
    at = (NOW - timedelta(minutes=minutes_ago)).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {"tag_name": tag, "published_at": at, "body": body, "author": {"login": "dev-a"}, "html_url": f"https://github.com/x/{tag}"}


class ReadersTest(unittest.TestCase):
    def test_deploys_only_prod_and_changed_images(self):
        rows = [release(30, "prod-2", "- backend: `sha-abc`\n- ai-server: `유지`\n- admin-web: `유지`\n"),
                release(40, "prod-1", "- backend: `유지`\n- ai-server: `유지`\n- admin-web: `유지`\n"),
                release(50, "app-1", ""), release(60 * 30, "prod-0", "")]
        out = rc.deploys(SINCE, fetch=lambda: rows)
        self.assertEqual([c.what.split(" http")[0] for c in out], ["prod-2 (backend)", "prod-1 (설정만)"])

    def test_one_apply_is_one_line(self):
        trail = FakeTrail([event(20, "ModifyInstanceAttribute", TF), event(18, "AuthorizeSecurityGroupIngress", TF), event(300, "PutRolePolicy", TF, user="ops-b"),
                           event(19, "PutObject", TF, "s3.amazonaws.com"),           # 상태 파일
                           event(17, "DeleteVolume", TF, error="Client.UnauthorizedOperation"),  # 실패한 호출
                           event(16, "RunInstances")])                             # Terraform 이 아님
        out = rc.terraform(SINCE, trail)
        self.assertEqual([(c.who, c.what) for c in out],
                         [("ops-b", "1번 변경: PutRolePolicy"), ("ops-a", "2번 변경: ModifyInstanceAttribute, AuthorizeSecurityGroupIngress")])

    def test_secret_shows_name_only(self):
        trail = FakeTrail([event(5, "PutParameter", source="ssm.amazonaws.com", params={"name": "/shadowfit/prod/JWT_SECRET", "value": "진짜값"})])
        out = rc.secrets(SINCE, trail)
        self.assertEqual(out[0].what, "/shadowfit/prod/JWT_SECRET 바꿈")
        self.assertNotIn("진짜값", repr(out))

    def test_too_many_events_is_an_error_not_a_short_list(self):
        with self.assertRaises(RuntimeError):
            rc.terraform(SINCE, FakeTrail([event(i, "TagResource", TF) for i in range(rc.MAX_PAGES * 2 + 1)]))


    def test_admin_change_from_json_and_plain_log(self):
        text = "관리자 설정 변경 #3: 스쿼트 AI 분석 켬 → 끔"
        prod = json.dumps({"level": "INFO", "message": text, "cid": "a1", "actor": "7"}, ensure_ascii=False)
        out = rc.admin(SINCE, FakeLogs((5, prod), (6, f"2026-12-30 INFO x : {text}")), "g")
        self.assertEqual([c.what for c in out], ["#3 스쿼트 AI 분석 켬 → 끔"] * 2)


class IncidentTest(unittest.TestCase):
    """네 종류를 바꾸고 그중 하나로 장애를 낸 상황 — 알람 글만 보고 직전 변경을 찾을 수 있는가."""

    def readers(self):
        trail = FakeTrail([event(300, "AuthorizeSecurityGroupIngress", TF),
                           event(8, "PutParameter", source="ssm.amazonaws.com", params={"name": "/shadowfit/prod/DB_PASSWORD"})])
        logs = FakeLogs((120, json.dumps({"message": "관리자 설정 변경 #12: 스쿼트 판정 기준(정석/위험) 80/60 → 95/60", "cid": "a1"})))
        return {"배포": lambda s: rc.deploys(s, fetch=lambda: [release(600, "prod-7", "- backend: `sha-1`\n")]),
                "Terraform": lambda s: rc.terraform(s, trail), "비밀값": lambda s: rc.secrets(s, trail),
                "관리자 설정": lambda s: rc.admin(s, logs, "g")}

    def test_latest_first_and_all_four_kinds(self):
        changes, missed = rc.collect(SINCE, "g", readers=self.readers())
        self.assertEqual(missed, [])
        self.assertEqual([c.kind for c in changes], ["비밀값", "관리자 설정", "Terraform", "배포"])
        self.assertIn("DB_PASSWORD 바꿈", rc.lines(changes, missed)[0])
        self.assertIn("#12 스쿼트 판정 기준(정석/위험) 80/60 → 95/60", rc.lines(changes, missed)[1])

    def test_broken_or_slow_source_is_reported_not_hidden(self):
        def broken(_):
            raise RuntimeError("x")
        readers = self.readers() | {"배포": broken, "Terraform": lambda s: time.sleep(1.0) or []}
        started = time.monotonic()
        changes, missed = rc.collect(SINCE, "g", timeout=0.2, readers=readers)
        self.assertLess(time.monotonic() - started, 0.8)
        self.assertEqual(missed, ["배포", "Terraform"])
        self.assertIn("- 확인 못 함: 배포, Terraform", rc.lines(changes, missed))
        self.assertEqual(rc.lines([], ["배포"]), ["- 확인 못 함: 배포"])
        self.assertEqual(rc.lines([], []), ["- 없음"])


class AlarmTest(unittest.TestCase):
    ALARM = {"AlarmName": "shadowfit-prod-api-down", "NewStateValue": "ALARM", "NewStateReason": "x" * 5000}

    def test_alarm_carries_changes_within_discord_limit(self):
        many = [rc.Change(NOW - timedelta(minutes=i), "배포", "a", "가" * 400, "") for i in range(9)]
        with mock.patch.dict(os.environ, {"LOG_GROUP": "g"}), mock.patch.object(rc, "collect", return_value=(many, [])):
            text = fw.build_payload("https://discord.com/api/webhooks/1/x", fw.format_message(self.ALARM))["content"]
        self.assertIn("그 밖에 3건", text)

    def test_recovery_does_not_read_changes(self):
        with mock.patch.dict(os.environ, {"LOG_GROUP": "g"}), mock.patch.object(rc, "collect") as collect:
            fw.format_message({**self.ALARM, "NewStateValue": "OK"})
        collect.assert_not_called()

    def test_alarm_goes_out_even_if_everything_fails(self):
        with mock.patch.dict(os.environ, {"LOG_GROUP": "g"}), mock.patch.object(rc, "collect", side_effect=ValueError("안쪽 오류 글")):
            text = fw.format_message(self.ALARM)
        self.assertIn("[ALARM] shadowfit-prod-api-down", text)
        self.assertIn("확인 못 함", text)
        self.assertNotIn("안쪽 오류 글", text)


if __name__ == "__main__":
    unittest.main()
