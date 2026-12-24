"""flaky_rerun.py 시험."""
import tempfile
import unittest
from pathlib import Path

import flaky_rerun as f

XML = ('<testsuite><testcase classname="a.B" name="ok()"/>'
       '<testcase classname="a.B" name="bad()"><failure/></testcase>'
       '<testcase classname="a.B" name="param(int)[1]"><error/></testcase></testsuite>')


class Flaky(unittest.TestCase):
    def test_failed_and_summary(self):
        with tempfile.TemporaryDirectory() as d:
            Path(d, "TEST-a.B.xml").write_text(XML, encoding="utf-8")
            before = f.failed(Path(d))
        self.assertEqual(before, {("a.B", "bad"), ("a.B", "param")})
        text, flaky = f.summary(before, {("a.B", "param")})
        self.assertEqual(flaky, [("a.B", "bad")])
        self.assertIn("또 실패", text)


if __name__ == "__main__":
    unittest.main()
