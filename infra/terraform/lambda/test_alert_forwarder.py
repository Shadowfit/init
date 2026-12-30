"""alert_forwarder 단위 시험 — AWS·네트워크 없이 돈다.

    python -m unittest infra/terraform/lambda/test_alert_forwarder.py   (저장소 루트에서)
"""
import json
import os
import re
import sys
import types
import unittest
import urllib.error
from datetime import datetime
from email.message import Message
from pathlib import Path
from unittest import mock

# boto3 가 없는 환경(CI·개발 장비)에서도 import 되게 한다. 실제 호출은 시험에서 치환한다.
if "boto3" not in sys.modules:
    _boto3_stub = types.ModuleType("boto3")
    setattr(_boto3_stub, "client", lambda *args, **kwargs: None)
    sys.modules["boto3"] = _boto3_stub
sys.path.insert(0, os.path.dirname(__file__))
import alert_forwarder as fw  # noqa: E402

ALARM = {
    "AlarmName": "shadowfit-outbox-failed-new",
    "AlarmDescription": "outbox 행이 FAILED 가 됐다",
    "NewStateValue": "ALARM",
    "NewStateReason": "Threshold Crossed: 1 datapoint [2.0] was greater than the threshold (0.0).",
    "StateChangeTime": "2026-11-24T12:00:00.000+0000",
}


def sns_event(message: str) -> dict:
    return {"Records": [{"Sns": {"Message": message}}]}


class FormatTest(unittest.TestCase):
    def test_alarm_message_has_name_state_reason(self):
        text = fw.format_message(ALARM)
        self.assertIn("🔴 [ALARM] shadowfit-outbox-failed-new", text)
        self.assertIn("사유: Threshold Crossed", text)

    def test_ok_state_uses_green(self):
        self.assertTrue(fw.format_message({**ALARM, "NewStateValue": "OK"}).startswith("🟢"))

    def test_missing_fields_do_not_crash(self):
        self.assertIn("(이름 없음)", fw.format_message({}))


class MaintenanceTest(unittest.TestCase):
    ENV = {"SERVICE_STATUS_URL": "https://api.example.test/service-status.json"}
    BODY = b'{"startsAt":"2027-01-05T02:00:00+09:00","endsAt":"2027-01-05T03:00:00+09:00"}'

    def at(self, utc, body=BODY, error=None):
        res = mock.MagicMock()
        res.__enter__.return_value.read.return_value = body
        with mock.patch.dict(os.environ, self.ENV), \
                mock.patch.object(fw.urllib.request, "urlopen", return_value=res, side_effect=error):
            return fw.in_maintenance(datetime.fromisoformat(utc))

    def test_only_between_start_and_end(self):
        self.assertFalse(self.at("2027-01-04T16:59:59+00:00"))
        self.assertTrue(self.at("2027-01-04T17:00:00+00:00"))
        self.assertFalse(self.at("2027-01-04T18:00:00+00:00"))

    def test_unreadable_is_not_maintenance(self):
        now = "2027-01-04T17:30:00+00:00"
        self.assertFalse(self.at(now, body=b"<html>"))
        self.assertFalse(self.at(now, body=b"{}"))
        self.assertFalse(self.at(now, error=OSError("down")))
        self.assertFalse(fw.in_maintenance(datetime.fromisoformat(now)))

    def test_quiet_message_is_still_sent(self):
        discord = "https://discord.com/api/webhooks/1/x"
        self.assertEqual(fw.build_payload(discord, "x", True), {"content": "🔧 점검 중 — x", "flags": 4096})
        self.assertEqual(fw.build_payload(discord, "x"), {"content": "x"})


class RunbookLinkTest(unittest.TestCase):
    ENV = {"AWS_LAMBDA_FUNCTION_NAME": "shadowfit-prod-alert-forwarder"}

    def test_alarm_links_to_its_section(self):
        with mock.patch.dict(os.environ, self.ENV):
            text = fw.format_message({**ALARM, "AlarmName": "shadowfit-prod-outbox-failed-new"})
        self.assertIn("docs/alarm-runbook.md#outbox-failed-new>", text)

    def test_unknown_prefix_links_to_top(self):
        with mock.patch.dict(os.environ, self.ENV):
            self.assertTrue(fw.runbook_link("other-alarm").endswith("alarm-runbook.md"))
        with mock.patch.dict(os.environ, {"AWS_LAMBDA_FUNCTION_NAME": ""}):
            self.assertTrue(fw.runbook_link("shadowfit-prod-api-down").endswith("alarm-runbook.md"))

    def test_recovery_has_no_link(self):
        self.assertNotIn("대응:", fw.format_message({**ALARM, "NewStateValue": "OK"}))

    def test_link_survives_discord_truncation(self):
        with mock.patch.dict(os.environ, self.ENV):
            text = fw.format_message({**ALARM, "AlarmName": "shadowfit-prod-api-down", "NewStateReason": "x" * 5000})
        self.assertIn("#api-down>", fw.build_payload("https://discord.com/api/webhooks/1/x", text)["content"])


def terraform_alarm_names(tf_dir: Path) -> set[str]:
    """*.tf 의 알람 이름(접두사 뺀 것). for_each 알람은 그 locals 맵의 키로 펼친다."""
    source = "\n".join(p.read_text(encoding="utf-8") for p in sorted(tf_dir.glob("*.tf")))
    names = set()
    blocks = re.findall(r'^resource "aws_cloudwatch_metric_alarm" "(\w+)" \{\n(.*?)^\}', source, re.S | re.M)
    for resource, body in blocks:
        name = re.search(r'^\s*alarm_name\s*=\s*"\$\{var\.name\}-(.+)"\s*$', body, re.M)
        if not name:
            raise AssertionError(f"{resource}: alarm_name 을 못 읽었다 — 이 시험의 해석을 고칠 것")
        if "${each.key}" not in name[1]:
            names.add(name[1])
            continue
        local = re.search(r"^\s*for_each\s*=\s*local\.(\w+)", body, re.M)
        table = local and re.search(rf"^  {local[1]}\s*= \{{\n(.*?)^  \}}", source, re.S | re.M)
        keys = re.findall(r"^    ([\w-]+)\s*=", table[1], re.M) if table else []
        if not keys:
            raise AssertionError(f"{resource}: for_each 의 키를 못 읽었다 — 이 시험의 해석을 고칠 것")
        names.update(name[1].replace("${each.key}", k) for k in keys)
    return names


class RunbookCoverageTest(unittest.TestCase):
    """알람을 더하고 대응 문서를 잊으면 링크가 문서 맨 위로만 간다 — PR 에서 잡는다."""

    def test_every_alarm_has_a_section(self):
        tf_dir = Path(__file__).resolve().parents[1]
        runbook = tf_dir.parents[1] / "docs" / "alarm-runbook.md"
        sections = set(re.findall(r"^### (\S+)$", runbook.read_text(encoding="utf-8"), re.M))
        alarms = terraform_alarm_names(tf_dir)
        self.assertGreaterEqual(len(alarms), 27, "알람을 너무 적게 찾았다 — 해석이 깨졌을 수 있다")
        self.assertEqual(alarms - sections, set(), "docs/alarm-runbook.md 에 ### 절을 추가할 것")


class PayloadTest(unittest.TestCase):
    def test_discord_uses_content(self):
        self.assertEqual(fw.build_payload("https://discord.com/api/webhooks/1/x", "hi"), {"content": "hi"})

    def test_slack_uses_text(self):
        self.assertEqual(fw.build_payload("https://hooks.slack.com/services/T/B/x", "hi"), {"text": "hi"})

    def test_lookalike_host_is_not_discord(self):
        # 호스트를 접미사로만 보면 evil-discord.com.example 같은 것이 통과한다.
        self.assertEqual(fw.build_payload("https://discord.com.evil.example/x", "hi"), {"text": "hi"})

    def test_discord_truncates_to_limit(self):
        payload = fw.build_payload("https://discord.com/api/webhooks/1/x", "a" * 5000)
        self.assertLessEqual(len(payload["content"]), 2000)


class HandlerTest(unittest.TestCase):
    URL = "https://hooks.slack.com/services/T/B/secret"

    def setUp(self):
        os.environ["WEBHOOK_PARAM"] = "/shadowfit/alerts/webhook-url"
        patcher = mock.patch.object(fw, "_webhook_url", return_value=self.URL)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_posts_formatted_message(self):
        with mock.patch.object(fw, "post") as post:
            out = fw.handler(sns_event(json.dumps(ALARM)), None)
        self.assertEqual(out, {"sent": 1})
        url, payload = post.call_args.args
        self.assertEqual(url, self.URL)
        self.assertIn("[ALARM]", payload["text"])

    def test_non_json_message_is_still_forwarded(self):
        with mock.patch.object(fw, "post") as post:
            fw.handler(sns_event("그냥 문자열"), None)
        self.assertIn("그냥 문자열", post.call_args.args[1]["text"])

    def test_prepared_text_is_sent_as_is(self):
        """배포 결과 알림(§1-13)은 글을 다 만들어 보낸다 — 알람 형식으로 다시 감싸지 않는다."""
        text = "🟢 배포 성공\n이미지: backend `sha-1234567`"
        with mock.patch.object(fw, "post") as post:
            fw.handler(sns_event(json.dumps({"kind": "deploy", "text": text})), None)
        self.assertEqual(post.call_args.args[1]["text"], text)

    def test_unknown_json_is_forwarded_raw_not_as_empty_alarm(self):
        """알람도 배포 알림도 아닌 JSON 을 «❔ [?] (이름 없음)» 으로 바꾸면 내용이 사라진다."""
        with mock.patch.object(fw, "post") as post:
            fw.handler(sns_event(json.dumps({"hello": 1})), None)
        self.assertIn('"hello"', post.call_args.args[1]["text"])

    def test_http_error_raises_without_leaking_url(self):
        err = urllib.error.HTTPError(self.URL, 404, "Not Found", Message(), None)
        with mock.patch.object(fw, "post", side_effect=err):
            with self.assertRaises(RuntimeError) as ctx:
                fw.handler(sns_event(json.dumps(ALARM)), None)
        self.assertIn("404", str(ctx.exception))
        self.assertNotIn("secret", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
