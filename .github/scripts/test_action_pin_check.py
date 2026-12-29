#!/usr/bin/env python3
"""action_pin_check.py 시험."""
import unittest

from action_pin_check import problems

SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1"


class PinTest(unittest.TestCase):
    def test_tag_and_branch_fail(self):
        self.assertEqual(1, len(problems("      - uses: actions/checkout@v7\n")))
        self.assertEqual(1, len(problems("        uses: someone/action@main # v1\n")))
        self.assertEqual(1, len(problems('      - uses: "a/b/c@v2"\n')))

    def test_sha_with_version_note_passes(self):
        self.assertEqual([], problems(f"      - uses: actions/checkout@{SHA} # v7.0.1\n"))

    def test_sha_without_version_note_fails(self):
        self.assertEqual(1, len(problems(f"      - uses: actions/checkout@{SHA}\n")))

    def test_local_action_and_digest(self):
        self.assertEqual([], problems("      - uses: ./.github/actions/x\n"))
        self.assertEqual([], problems(f"      - uses: docker://alpine@sha256:{'a' * 64}\n"))
        self.assertEqual(1, len(problems("      - uses: docker://alpine:3\n")))

    def test_comment_line_is_ignored(self):
        self.assertEqual([], problems("      # uses: actions/checkout@v7\n"))

    def test_line_number(self):
        self.assertEqual(2, problems("steps:\n  - uses: a/b@v1\n")[0][0])


if __name__ == "__main__":
    unittest.main()
