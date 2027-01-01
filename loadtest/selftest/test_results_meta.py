"""results_meta.py 시험.  python loadtest/selftest/test_results_meta.py"""
import json
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import results_meta as r  # noqa: E402


class Meta(unittest.TestCase):
    def tree(self, d):
        root = Path(d)
        for n in ("old-2026-01-01", "new-2026-12-20", "nodate"):
            (root / "loadtest/results" / n).mkdir(parents=True)
        (root / "loadtest/results/new-2026-12-20" / r.META).write_text(json.dumps({"commit": "abcdef1234"}), encoding="utf-8")
        (root / "docs").mkdir()
        (root / "docs/a.md").write_text(
            "[x](../loadtest/results/old-2026-01-01/README.md) 와 `loadtest/results/new-2026-12-20`. loadtest/results/nodate.", encoding="utf-8")
        return root

    def test_entries_and_stale(self):
        with tempfile.TemporaryDirectory() as d:
            root = self.tree(d)
            got = {e[0]: e for e in r.entries(root)}
            self.assertEqual(got["new-2026-12-20"][2], "abcdef1234")
            self.assertIsNone(got["old-2026-01-01"][2])
            self.assertEqual(got["nodate"][1:], (None, None, ["docs/a.md"]))
            self.assertEqual(r.stale(root, date(2026, 12, 27)), [("docs/a.md", "old-2026-01-01", date(2026, 1, 1))])
            self.assertEqual(r.stale(root, date(2026, 4, 1)), [])   # 정확히 90일은 아직

    def test_unrecorded(self):
        text = {"loadtest/results/a/README.md": "커밋 1a2b3c4 에서", "loadtest/results/b/README.md": "기록 없음"}
        added = [*text, "loadtest/results/c/run-meta.json", "loadtest/results/c/x.txt", "loadtest/results/d.txt", "docs/x.md"]
        self.assertEqual([n for n, _ in r.unrecorded(added, lambda p: text.get(p, ""))], ["b", "d.txt"])

    def test_too_big(self):
        sizes = {"a.json": 1_000_001, "b.json": 1_000_000, "c.json.gz": 9_000_000}
        self.assertEqual(results_meta.too_big(sizes, sizes.get), [("a.json", 1_000_001)])

    def test_write(self):
        with tempfile.TemporaryDirectory() as d:
            r.write(Path(d) / "x", "메모")
            meta = json.loads((Path(d) / "x" / r.META).read_text(encoding="utf-8"))
        self.assertRegex(meta["commit"], r"^[0-9a-f]{40}$")
        self.assertEqual(meta["note"], "메모")


if __name__ == "__main__":
    unittest.main()
