"""docs_refs_check.py 시험."""
import unittest

import docs_refs_check as d

DIFF = """diff --git a/docs/a.md b/docs/a.md
--- a/docs/a.md
+++ b/docs/a.md
@@ -3,0 +4,2 @@
+첫 줄 `A.java:10`
+둘째 [[memo_name]]
@@ -9 +12 @@
-옛 줄 A.java:999
+새 줄 A.java:5-11
"""


class Refs(unittest.TestCase):
    def test_line_numbers(self):
        self.assertEqual([(n) for _, n, _ in d.added_lines(DIFF)], [4, 5, 12])

    def test_past_end_and_wiki(self):
        e, w = d.check(d.added_lines(DIFF), lambda _: 10)
        self.assertEqual([x[1] for x in e], [12])  # 10줄 파일의 10번은 맞고, 11번은 틀리다
        self.assertEqual([x[1] for x in w], [5])

    def test_unknown_file_and_code_span_ignored(self):
        self.assertEqual(d.check([("docs/a.md", 1, "x.java:999 `[[예시]]`")], lambda _: None), ([], []))


if __name__ == "__main__":
    unittest.main()
