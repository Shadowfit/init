"""jest_coverage_summary.py 시험.  python .github/scripts/test_jest_coverage_summary.py"""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import jest_coverage_summary as cov  # noqa: E402


def counts(covered: int, total: int) -> dict:
    return {"lines": {"covered": covered, "total": total}, "branches": {"covered": 0, "total": 0}}


class SummaryTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / "utils").mkdir()
        (self.root / "utils" / "speech.test.cjs").touch()

    def report(self, files: dict) -> str:
        return cov.summarize({"total": counts(0, 999), **{str(self.root / k): v for k, v in files.items()}}, self.root)

    def test_groups_by_folder_most_missed_first(self):
        text = self.report({"app/a.tsx": counts(9, 10), "components/ui/b.tsx": counts(1, 4), "components/ui/c.tsx": counts(1, 4)})
        self.assertIn("**줄 61.1%** (11 / 18)", text)
        self.assertIn("| `components/ui` | 25.0% | — | 6 |", text)
        self.assertLess(text.index("`components/ui`"), text.index("`app`"))

    def test_files_covered_by_node_tests_are_left_out(self):
        text = self.report({"utils/speech.ts": counts(0, 50), "lib/motion/dtw.ts": counts(0, 50), "utils/x.ts": counts(5, 10)})
        self.assertIn("**줄 50.0%** (5 / 10)", text)
        self.assertIn("파일 2개", text)


if __name__ == "__main__":
    unittest.main()
