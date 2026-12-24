#!/usr/bin/env python3
"""security_alert_report.py 시험 — python .github/scripts/test_security_alert_report.py"""
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("security_alert_report", HERE / "security_alert_report.py")
sr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sr)

NOW = sr.when("2026-12-24T00:10:00Z")
SINCE = sr.when("2026-12-23T00:10:00Z")
NEW, OLD = "2026-12-23T09:00:00Z", "2026-12-01T00:00:00Z"


def alert(pkg="lib", severity="high", created=OLD, ghsa=None, manifest="backend/settings.gradle", fix=None,
          summary="bad thing", scope=None):
    return {"created_at": created,
            "dependency": {"package": {"name": pkg}, "manifest_path": manifest, "scope": scope},
            "security_advisory": {"ghsa_id": ghsa or f"GHSA-{pkg}", "severity": severity, "summary": summary},
            "security_vulnerability": {"severity": severity, "first_patched_version": {"identifier": fix} if fix else None}}


def build(alerts, weekly=False):
    return sr.build(alerts, SINCE, NOW, weekly, "o/r")


class DailyTest(unittest.TestCase):
    def test_only_new_critical_and_high(self):
        out = build([alert("old"), alert("fresh", created=NEW), alert("mild", "medium", NEW)])
        self.assertEqual(out["count"], 1)
        self.assertIn("fresh", out["text"])
        self.assertNotIn("old", out["text"])
        self.assertNotIn("mild", out["text"])

    def test_nothing_new_is_zero(self):
        self.assertEqual(build([alert("old")])["count"], 0)
        self.assertEqual(build([])["count"], 0)

    def test_same_advisory_in_two_files_is_one_line(self):
        out = build([alert("orjson", "critical", NEW, manifest="ai-server/requirements.txt"),
                     alert("orjson", "critical", NEW, manifest="ai-server/requirements-dev.txt")])
        self.assertEqual(out["count"], 1)
        self.assertNotIn("개발용", out["text"])  # 운영 파일에도 있다

    def test_old_advisory_reaching_another_file_is_new(self):
        out = build([alert("x", manifest="frontend/package-lock.json"), alert("x", created=NEW, manifest="admin-web/package-lock.json")])
        self.assertEqual(out["count"], 1)

    def test_dev_only_is_marked(self):
        self.assertIn("개발용", build([alert(created=NEW, manifest="frontend/package-lock.json", scope="development")])["text"])


class WeeklyTest(unittest.TestCase):
    def test_counts_order_and_new_mark(self):
        out = build([alert("h"), alert("c", "critical", NEW, fix="1.2.3"), alert("m", "medium")], weekly=True)
        self.assertIn("열린 것 3건 (치명 1 · 높음 1 · 보통 1)", out["text"])
        self.assertLess(out["text"].index("🔴 🆕 c"), out["text"].index("🟠 h"))
        self.assertIn("1.2.3 에서 고쳐짐", out["text"])
        self.assertIn("23일째", out["text"])

    def test_zero_still_has_text(self):
        self.assertIn("열린 것 0건", build([], weekly=True)["text"])

    def test_long_list_fits_and_keeps_link(self):
        out = build([alert(f"package-{i:03}", summary="가" * 300) for i in range(60)], weekly=True)
        self.assertLessEqual(len(out["text"]), sr.MAX_CHARS)
        shown = out["text"].count("🟠")
        self.assertIn(f"외 {60 - shown}건", out["text"])
        self.assertIn("https://github.com/o/r/security/dependabot", out["text"])


class SafetyTest(unittest.TestCase):
    def test_advisory_text_cannot_ping_or_link(self):
        text = build([alert(created=NEW, summary="@everyone [click](http://evil)\n<@123>")])["text"]
        self.assertNotIn("@", text)
        self.assertNotIn("[click]", text)

    def test_stdout_has_counts_only(self):
        with tempfile.TemporaryDirectory() as d:
            src, out = Path(d, "a.json"), Path(d, "m.json")
            src.write_text(json.dumps([[alert("secretlib", created=NEW)], [alert("other", created=NEW)]]), encoding="utf-8")
            r = subprocess.run([sys.executable, "-X", "utf8", str(HERE / "security_alert_report.py"), str(src), "--since",
                                "2026-12-23T00:10:00Z", "--now", "2026-12-24T00:10:00Z", "--out", str(out)],
                               capture_output=True, text=True, encoding="utf-8", check=True)
            self.assertNotIn("secretlib", r.stdout + r.stderr)
            msg = json.loads(out.read_text(encoding="utf-8"))
            self.assertEqual((msg["kind"], msg["count"]), ("security", 2))


if __name__ == "__main__":
    unittest.main()
