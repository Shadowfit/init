"""weekly_ops_report.py 시험 — 가짜 docker·aws 로(MySQL 없이).   python infra/host/db/test_weekly_ops_report.py"""
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import slow_query_report as base
import weekly_ops_report as r

MB = 1048576


class Report(unittest.TestCase):
    def setUp(self):
        self.sent, self.fail, self.pose = [], False, 100 * MB
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.state = Path(d.name, "table-sizes.json")
        env = {"STATE_DIR": d.name, "DATA_MOUNT": d.name, "AWS_REGION": "ap-northeast-2", "ALERT_TOPIC_ARN": "arn:x"}
        for p in (mock.patch.dict(os.environ, env), mock.patch.object(base, "run", self.fake), mock.patch("builtins.print")):
            p.start()
            self.addCleanup(p.stop)

    def fake(self, cmd):
        if cmd[0] == "aws":
            if self.fail:
                raise subprocess.CalledProcessError(1, cmd)
            self.sent.append(json.loads(cmd[-1])["text"])
            return ""
        if cmd[-1] == r.COUNT_SQL:
            return "".join(f"{i}\t{i * 1000}\n" for i in range(len(r.COUNTS)))
        return f"pose_data\t{self.pose}\nusers\t{MB}\n"

    def test_counts_and_sizes(self):
        r.main([])
        self.assertIn("가입 0 · 탈퇴 1,000", self.sent[0])
        self.assertIn("• pose_data 100.0MB\n• users", self.sent[0])

    def test_compares_with_last_report(self):
        r.main([])
        self.pose = 90 * MB
        r.main([])
        self.assertIn("pose_data 90.0MB (-10.0MB)", self.sent[1])
        self.assertIn("users 1.0MB (+0.0MB)", self.sent[1])

    def test_failed_send_keeps_old_sizes(self):
        self.fail = True
        with self.assertRaises(subprocess.CalledProcessError):
            r.main([])
        self.assertFalse(self.state.exists())

    def test_dry_run_sends_nothing(self):
        r.main(["--dry-run"])
        self.assertEqual((self.sent, self.state.exists()), ([], False))

    def test_days_left(self):
        gb = 1024 ** 3
        text = r.disk_line([["2026-12-01", 10 * gb], ["2026-12-11", 20 * gb]], 100 * gb)
        self.assertIn("최근 10일 하루 +1,024.0MB → 85% 65일 뒤, 가득 80일 뒤", text)
        self.assertIn("다음 주부터", r.disk_line([["2026-12-01", gb]], 100 * gb))
        self.assertIn("늘지 않았다", r.disk_line([["2026-12-01", 2 * gb], ["2026-12-08", gb]], 100 * gb))
        self.assertIn("85% 넘었다", r.disk_line([["2026-12-01", 80 * gb], ["2026-12-08", 90 * gb]], 100 * gb))

    def test_missing_mount_still_sends(self):
        with mock.patch.dict(os.environ, {"DATA_MOUNT": str(self.state.parent / "none")}):
            r.main([])
        self.assertIn("못 읽었다", self.sent[0])


if __name__ == "__main__":
    unittest.main()
