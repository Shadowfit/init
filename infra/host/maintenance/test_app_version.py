"""app_version.py 시험. 서버 없이 돈다.   python infra/host/maintenance/test_app_version.py"""
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import app_version as a


class AppVersion(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.file = Path(d.name, "status", "app-version.json")
        for p in (mock.patch.object(a, "FILE", self.file), mock.patch("builtins.print")):
            p.start()
            self.addCleanup(p.stop)

    def body(self):
        return json.loads(self.file.read_text(encoding="utf-8"))

    def test_set_and_clear(self):
        a.main(["set", "1.2.0"])
        a.main(["set", "ios", "1.3"])
        self.assertEqual(self.body(), {"android": "1.2.0", "ios": "1.3"})
        self.assertEqual([p.name for p in self.file.parent.iterdir()], ["app-version.json"])
        a.main(["clear"])
        a.main(["clear"])
        self.assertFalse(self.file.exists())

    def test_rejects_bad_input(self):
        for args in (["set", "v1.2.0"], ["set", "1.2.0.1"], ["set", "1.2.0\n"], ["set", "web", "1.0.0"]):
            with self.assertRaises(SystemExit):
                a.main(args)
        self.assertFalse(self.file.exists())


if __name__ == "__main__":
    unittest.main()
