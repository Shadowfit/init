"""image_scan.py 시험 — Docker 없이 판정만 본다.  python .github/scripts/test_image_scan.py"""
import contextlib
import datetime
import io
import os
import subprocess
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))
import image_scan as s  # noqa: E402

TODAY = datetime.date(2026, 12, 27)


def vuln(severity, cve="CVE-1", pkg="openssl"):
    return {"Severity": severity, "VulnerabilityID": cve, "PkgName": pkg, "InstalledVersion": "1", "FixedVersion": "2"}


def report(*v):
    return {"Results": [{"Vulnerabilities": list(v)}, {"Target": "취약점 없는 층"}]}


def run(scan, event="push"):
    out = io.StringIO()
    with mock.patch.dict(os.environ, {"GITHUB_EVENT_NAME": event, "GITHUB_STEP_SUMMARY": ""}), contextlib.redirect_stdout(out):
        return s.main("backend", "img", scan=scan, sleep=lambda _: None), out.getvalue()


class Gate(unittest.TestCase):
    def test_critical_blocks_on_main(self):
        code, out = run(lambda _: report(vuln("CRITICAL"), vuln("HIGH")))
        self.assertEqual(code, 1)
        self.assertIn("::error", out)
        self.assertIn("CVE-1(openssl)", out)

    def test_manual_run_also_blocks(self):
        self.assertEqual(run(lambda _: report(vuln("CRITICAL")), "workflow_dispatch")[0], 1)

    def test_pull_request_only_warns(self):
        code, out = run(lambda _: report(vuln("CRITICAL")), "pull_request")
        self.assertEqual(code, 0)
        self.assertIn("::warning", out)

    def test_high_does_not_block(self):
        code, out = run(lambda _: report(vuln("HIGH")))
        self.assertEqual(code, 0)
        self.assertIn("CRITICAL 0 · HIGH 1", out)

    def test_clean_image(self):
        self.assertEqual(run(lambda _: {"Results": None})[0], 0)

    def test_retries_once(self):
        answers = [subprocess.CalledProcessError(1, "docker"), report(vuln("CRITICAL"))]
        self.assertEqual(run(mock.Mock(side_effect=answers))[0], 1)

    def test_broken_scanner_passes_with_warning(self):
        scan = mock.Mock(side_effect=subprocess.CalledProcessError(1, "docker"))
        code, out = run(scan)
        self.assertEqual((code, scan.call_count), (0, 2))
        self.assertIn("::warning title=취약점 검사 못 함", out)


class Ignore(unittest.TestCase):
    def check(self, **e):
        return s.ignore_problems({"vulnerabilities": [e]}, TODAY)

    def test_good_and_empty(self):
        self.assertEqual(self.check(id="CVE-1", statement="안 쓴다", expired_at=datetime.date(2027, 1, 31)), [])
        self.assertEqual(s.ignore_problems({"vulnerabilities": []}, TODAY), [])
        self.assertEqual(s.ignore_problems(None, TODAY), [])

    def test_reason_and_date_are_required(self):
        self.assertEqual(len(self.check(id="CVE-1")), 2)

    def test_date_too_far(self):
        self.assertIn("90일", self.check(id="CVE-1", statement="x", expired_at=datetime.date(2027, 12, 1))[0])

    def test_expired_entry_is_left_to_trivy(self):
        self.assertEqual(self.check(id="CVE-1", statement="x", expired_at=datetime.date(2026, 1, 1)), [])


class Pinned(unittest.TestCase):
    def test_weekly_scan_uses_the_same_trivy(self):
        weekly = Path(__file__).parents[1] / "workflows" / "image-scan-weekly.yml"
        self.assertIn(s.TRIVY, weekly.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
