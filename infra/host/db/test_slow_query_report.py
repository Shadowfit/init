"""slow_query_report.py 시험 — 가짜 docker·aws 로(MySQL 없이).   python infra/host/db/test_slow_query_report.py"""
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import slow_query_report as r

Q = {"sql": "SELECT `m1_0` . `id` , `m1_0` . `email` FROM `member` `m1_0` WHERE `m1_0` . `email` = ?",
     "n": 1200, "total": 12.34, "avg_ms": 10.28, "rows": 5000}


class Report(unittest.TestCase):
    def setUp(self):
        self.calls, self.publish_fails = [], False
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        env = {"STATE_DIR": self.dir.name, "AWS_REGION": "ap-northeast-2"}
        for p in (mock.patch.dict(os.environ, env), mock.patch.object(r, "run", self.fake), mock.patch("builtins.print")):
            p.start()
            self.addCleanup(p.stop)
        os.environ.pop("ALERT_TOPIC_ARN", None)

    def fake(self, cmd):
        self.calls.append(cmd)
        if cmd[:3] == ["aws", "sns", "publish"] and self.publish_fails:
            raise subprocess.CalledProcessError(1, cmd)
        if cmd[1] == "sts":
            return "123\n"
        return {r.UPTIME: "864000\n", r.QUERIES: json.dumps(Q) + "\n", r.UNUSED: "session.idx_a\n"}.get(cmd[-1], "")

    def did(self, sql):
        return any(c[-1] == sql for c in self.calls)

    @property
    def state(self):
        return Path(self.dir.name, "slow-query-report.at")

    def test_sends_then_resets(self):
        self.assertEqual(r.main([]), 0)
        publish = next(c for c in self.calls if c[:3] == ["aws", "sns", "publish"])
        self.assertIn("arn:aws:sns:ap-northeast-2:123:shadowfit-prod-alerts", publish)
        msg = json.loads(publish[-1])
        self.assertIn("SELECT … FROM member m1_0 WHERE m1_0.email = ?", msg["text"])
        self.assertIn("session.idx_a", msg["text"])
        self.assertIn("kind", msg)  # 전달 Lambda 가 text 를 그대로 보내는 조건
        self.assertTrue(self.did(r.RESET) and self.state.exists())

    def test_keeps_stats_when_send_fails(self):
        self.publish_fails = True
        with self.assertRaises(subprocess.CalledProcessError):
            r.main([])
        self.assertFalse(self.did(r.RESET) or self.state.exists())

    def test_dry_run_changes_nothing(self):
        r.main(["--dry-run"])
        self.assertFalse(any(c[0] == "aws" for c in self.calls) or self.did(r.RESET) or self.state.exists())

    def test_fits_discord_and_keeps_index_line(self):
        long = {**Q, "sql": "SELECT a FROM t WHERE " + "x = ? AND " * 50}
        text = r.build([long] * 10, [f"some_long_table_name.idx_{i}_with_long_name" for i in range(40)], 0, 604800, 7)
        self.assertLessEqual(len(text), r.LIMIT)
        self.assertIn("외 32개", text)

    def test_empty(self):
        self.assertIn("기록된 쿼리가 없다", r.build([], [], 0, 604800, 7))


if __name__ == "__main__":
    unittest.main()
