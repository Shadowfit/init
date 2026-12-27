"""log_pii_check.py 시험."""
import tempfile
import unittest
from pathlib import Path

import log_pii_check as c


class LogPii(unittest.TestCase):
    def test_finds_and_masks(self):
        jwt = ".".join(["eyJ" + "a" * 12, "b" * 12, "c" * 12])
        hits = c.find(f"INFO 조치 by admin@shadowfit.test\nWARN 토큰 {jwt}\nINFO memberId=7 @Transactional a@x")
        self.assertEqual([k for k, _ in hits], ["이메일", "JWT"])
        self.assertNotIn("admin@", hits[0][1])
        self.assertNotIn("eyJ", hits[1][1])

    def test_nonce(self):
        hits = c.find("sessionNonce=3f2a9c1e-77aa-4b1c\nnonce: 'abcdef123456789'\nnonce=None\nnonce=mismatched\nnonce 불일치 sessionId=123456789012")
        self.assertEqual([k for k, _ in hits], ["nonce", "nonce"])
        self.assertNotIn("3f2a9c1e", hits[0][1])

    def test_scan_reads_system_out(self):
        with tempfile.TemporaryDirectory() as d:
            Path(d, "TEST-a.B.xml").write_text(
                "<testsuite><system-out>ok\nx@y.com</system-out></testsuite>", encoding="utf-8")
            lines, hits = c.scan(Path(d))
        self.assertEqual((lines, hits), (2, [("a.B", "이메일", "***")]))


if __name__ == "__main__":
    unittest.main()
