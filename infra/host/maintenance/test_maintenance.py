"""maintenance.py 시험. 서버·MySQL 없이 돈다.   python infra/host/maintenance/test_maintenance.py"""
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

import maintenance as m

KST = timezone(timedelta(hours=9))


class Maintenance(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.file = Path(d.name, "status", "service-status.json")
        for p in (mock.patch.object(m, "FILE", self.file), mock.patch("builtins.print")):
            p.start()
            self.addCleanup(p.stop)
        now = datetime.now(KST).replace(microsecond=0)
        self.start, self.end = (now + timedelta(hours=h) for h in (1, 2))

    def test_set_extend_end(self):
        m.main(["set", self.start.isoformat(), self.end.isoformat(), "DB 를 올려요"])
        later = self.end + timedelta(minutes=30)
        m.main(["extend", later.isoformat()])
        self.assertEqual(json.loads(self.file.read_text(encoding="utf-8")),
                         {"startsAt": self.start.isoformat(), "endsAt": later.isoformat(), "message": "DB 를 올려요"})
        self.assertEqual([p.name for p in self.file.parent.iterdir()], ["service-status.json"])
        m.main(["end"])
        m.main(["end"])
        self.assertFalse(self.file.exists())

    def test_rejects_bad_times(self):
        past = (self.start - timedelta(days=1)).isoformat()
        for args in ([self.end.isoformat(), self.start.isoformat()], [past, past], ["2099-01-01T02:00", "2099-01-01T03:00"],
                     [self.start.isoformat(), self.end.isoformat(), "가" * 81]):
            with self.assertRaises(SystemExit):
                m.main(["set", *args])
        with self.assertRaises(SystemExit):
            m.main(["extend", self.end.isoformat()])
        self.assertFalse(self.file.exists())

    def test_wait_until_no_workout(self):
        with mock.patch.object(m, "in_progress", side_effect=[2, 1, 0]):
            self.assertEqual(m.wait(5, sleep=lambda s: None), 0)
        with mock.patch.object(m, "in_progress", return_value=1):
            self.assertEqual(m.wait(1, sleep=lambda s: None), 1)


if __name__ == "__main__":
    unittest.main()
