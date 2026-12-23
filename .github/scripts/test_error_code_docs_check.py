"""error_code_docs_check.py 시험."""
import unittest

import error_code_docs_check as c

ENUM = '    A_B(400, "C001", "x"),\n    // OLD(400, "C002", "x"),\n    D(\n        503, "C003", "y");\n'


class Check(unittest.TestCase):
    def test_same(self):
        self.assertEqual(c.compare(c.from_enum(ENUM), c.from_doc("| `C001` `A_B` | 400 | x |\n| `C003` `D` | **503** | y |")), [])

    def test_missing_extra_and_status(self):
        out = c.compare(c.from_enum(ENUM), c.from_doc("| `C001` `A_B` | 409 | x |\n| `C009` `Z` | 400 | z |"))
        self.assertEqual(len(out), 3)


if __name__ == "__main__":
    unittest.main()
