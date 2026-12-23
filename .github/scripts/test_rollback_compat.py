"""rollback_compat.py 시험."""
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import rollback_compat as rc

SCRIPT = Path(rc.__file__)


class RollbackCompat(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base, self.head = Path(self.tmp.name, "base"), Path(self.tmp.name, "head")
        for d in (self.base, self.head):
            (d / rc.MIGRATIONS).mkdir(parents=True)
            (d / rc.MIGRATIONS / "V1__a.sql").write_text("select 1;", encoding="utf-8")
        t = self.base / rc.TESTS
        t.mkdir(parents=True)
        (t / "OneTest.java").write_text("public class OneTest extends MySqlContainerSupport {}", encoding="utf-8")
        (t / "H2Test.java").write_text("public class H2Test {}", encoding="utf-8")

    def add(self, sql):
        (self.head / rc.MIGRATIONS / "V2__b.sql").write_text(sql, encoding="utf-8")

    def run_it(self):
        r = subprocess.run([sys.executable, str(SCRIPT), "--base-dir", str(self.base), "--head-dir", str(self.head)],
                           capture_output=True, text=True, encoding="utf-8")
        return r.returncode, r.stdout.strip(), r.stderr

    def test_new_migration_is_copied_and_tests_listed(self):
        self.add("alter table a drop column b;")
        self.assertEqual(self.run_it()[:2], (0, "--tests OneTest"))
        self.assertTrue((self.base / rc.MIGRATIONS / "V2__b.sql").exists())

    def test_nothing_new(self):
        self.assertEqual(self.run_it()[:2], (0, ""))

    def test_waiver_needs_reason(self):
        self.add("-- rollback-check: ok\nalter table a drop column b;")
        self.assertEqual(self.run_it()[1], "--tests OneTest")

    def test_waiver_with_reason(self):
        self.add("-- rollback-check: ok 지난 배포에서 안 쓰게 했다\nalter table a drop column b;")
        code, out, err = self.run_it()
        self.assertEqual((code, out), (0, ""))
        self.assertIn("지난 배포에서", err)

    def test_no_mysql_tests_is_an_error(self):
        self.add("select 2;")
        (self.base / rc.TESTS / "OneTest.java").unlink()
        self.assertEqual(self.run_it()[0], 1)


if __name__ == "__main__":
    unittest.main()
