"""bundle_size.py 시험."""
import tempfile
import unittest
from pathlib import Path

import bundle_size as b


class Size(unittest.TestCase):
    def test_measure(self):
        with tempfile.TemporaryDirectory() as d:
            for name, n in (("a.hbc", 10), ("a.hbc.map", 99), ("metadata.json", 99), ("img", 5)):
                Path(d, name).write_bytes(b"x" * n)
            self.assertEqual(b.measure(Path(d)), {"js": 10, "assets": 5})

    def test_warns_only_over_ratio(self):
        base = {"js": 1000, "assets": 1000}
        self.assertEqual(b.report({"js": 1050, "assets": 900}, base)[1], [])
        self.assertEqual(len(b.report({"js": 1051, "assets": 900}, base)[1]), 1)
        self.assertEqual(b.report(base, None)[1], [])


if __name__ == "__main__":
    unittest.main()
