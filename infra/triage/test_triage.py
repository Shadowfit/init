"""원인 분석 시험 — AWS·네트워크 없이 돈다.

    python -m unittest infra/triage/test_triage.py   (저장소 루트에서)
"""
import json
import os
import sys
import types
import unittest
from unittest import mock

if "boto3" not in sys.modules:
    _stub = types.ModuleType("boto3")
    setattr(_stub, "client", lambda *a, **k: None)
    sys.modules["boto3"] = _stub
_HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, _HERE)
sys.path.insert(0, os.path.join(_HERE, "..", "terraform", "lambda"))
import analyze  # noqa: E402
import triage_lambda as t  # noqa: E402
from redact import redact  # noqa: E402


def event(**alarm):
    return {"Records": [{"Sns": {"Message": json.dumps(alarm)}}]}


class RedactTest(unittest.TestCase):
    def test_secrets_and_personal_data_are_removed(self):
        secrets = {
            "Authorization: Bearer abcdefgh12345678": "abcdefgh12345678",
            "jwt eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl done": "eyJzdWIiOi",
            "INTERNAL_API_TOKEN=s3cr3t-value": "s3cr3t-value",
            'body {"password": "hunter2!"}': "hunter2",
            "jdbc:mysql://root:rootpw@db:3306/x": "rootpw",
            "Duplicate entry '홍길동' for key 'member.nickname'": "홍길동",
            "login someone@example.com": "someone@example.com",
            "from 203.0.113.7 port": "203.0.113.7",
            "peer 2001:db8::1 closed": "2001:db8",
            "post https://discord.com/api/webhooks/123/abc": "123/abc",
            "key AIza" + "a" * 35: "AIza" + "a" * 35,
        }
        for line, secret in secrets.items():
            self.assertNotIn(secret, redact(line), line)

    def test_time_and_error_text_survive(self):
        line = "2026-12-31T12:34:56.789 ERROR HikariPool-1 - Connection is not available"
        self.assertEqual(redact(line), line)

    def test_redacts_before_truncating(self):
        line = "x" * (analyze.MAX_LINE - 10) + " someone@example.com"
        self.assertNotIn("someone", analyze.number_lines({"c": [line]})[0])


class ParseTest(unittest.TestCase):
    def test_keeps_only_candidates_citing_real_lines(self):
        raw = json.dumps({"candidates": [{"cause": "a", "check": "c", "lines": [2, 99]},
                                         {"cause": "지어냄", "check": "c", "lines": [99]},
                                         {"cause": "근거 없음", "check": "c", "lines": []}]})
        self.assertEqual(analyze.parse(raw, 3), [{"cause": "a", "check": "c", "lines": [2]}])

    def test_bad_shape_raises(self):
        for raw in ("not json", "{}", '{"candidates": [{"cause": "a"}]}'):
            self.assertRaises(ValueError, analyze.parse, raw, 3)

    def test_report_quotes_our_line_and_defuses_mentions(self):
        out = analyze.report("api-down", [{"cause": "@everyone", "check": "c", "lines": [1]}], ["L1 [b] boom"])
        self.assertIn("L1 [b] boom", out)
        self.assertNotIn("@everyone", out)


class Logs:
    def __init__(self, pages=None, error=None):
        self.pages, self.error = pages, error

    def filter_log_events(self, **kwargs):
        if self.error:
            raise self.error
        i = int(kwargs.get("nextToken", 0))
        page = {"events": [{"message": m} for m in self.pages[i]]}
        if i + 1 < len(self.pages):
            page["nextToken"] = str(i + 1)
        return page


class CollectTest(unittest.TestCase):
    def test_keeps_the_last_lines_across_pages(self):
        pages = [[str(n) for n in range(100)], ["last"]]
        got = t.collect_logs(Logs(pages), "g", t.alarm_time({}))["shadowfit-backend"]
        self.assertEqual((len(got), got[-1]), (t.PER_CONTAINER, "last"))

    def test_read_failure_is_stated_not_hidden(self):
        got = t.collect_logs(Logs(error=RuntimeError()), "g", t.alarm_time({}))
        self.assertIn("못 읽었다", got["shadowfit-mysql"][0])


class HandlerTest(unittest.TestCase):
    def run_handler(self, ev, **patches):
        with mock.patch.object(t.fw, "in_maintenance", return_value=False), \
             mock.patch.object(t.fw, "_webhook_url", return_value="https://discord.com/x"), \
             mock.patch.object(t.fw, "post") as post, \
             mock.patch.object(t, "triage", **(patches or {"return_value": "후보"})) as triage:
            return t.handler(ev, None), post, triage

    def test_sends_for_alarm(self):
        result, post, _ = self.run_handler(event(AlarmName="a", NewStateValue="ALARM"))
        self.assertEqual(result, {"sent": 1})
        post.assert_called_once()

    def test_ignores_recovery_and_deploy_notice(self):
        for ev in (event(AlarmName="a", NewStateValue="OK"), event(kind="deploy", text="x"),
                   {"Records": [{"Sns": {"Message": "plain"}}]}):
            _, _, triage = self.run_handler(ev)
            triage.assert_not_called()

    def test_failure_does_not_raise(self):
        result, post, _ = self.run_handler(event(AlarmName="a", NewStateValue="ALARM"), side_effect=OSError("x"))
        self.assertEqual(result, {"sent": 0})
        post.assert_not_called()


if __name__ == "__main__":
    unittest.main()
