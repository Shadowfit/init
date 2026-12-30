"""image_digest.py 시험 — 네트워크 없이 돈다."""
import unittest

import image_digest as d

SHA = "a" * 40
DIGEST = "sha256:" + "b" * 64


class Resolve(unittest.TestCase):
    def test_appends_digest_only_to_sha_tags(self):
        tags = {"backend": f"sha-{SHA}", "ai": "", "admin": "latest"}
        out, warnings, failed = d.resolve(tags, True, find=lambda *_: DIGEST)
        self.assertEqual(out, {"backend": f"sha-{SHA}@{DIGEST}", "ai": "", "admin": "latest"})
        self.assertEqual((warnings, failed), ([], False))

    def test_already_pinned_is_kept(self):
        tag = f"sha-{SHA}@{DIGEST}"
        out, _, _ = d.resolve({"backend": tag}, True, find=lambda *_: self.fail("찾을 일이 없다"))
        self.assertEqual(out["backend"], tag)

    def test_missing_digest_fails_automatic_deploy(self):
        out, warnings, failed = d.resolve({"ai": f"sha-{SHA}"}, True, find=lambda *_: None)
        self.assertEqual((out["ai"], len(warnings), failed), (f"sha-{SHA}", 1, True))

    def test_missing_digest_only_warns_on_manual_deploy(self):
        self.assertFalse(d.resolve({"ai": f"sha-{SHA}"}, False, find=lambda *_: None)[2])


if __name__ == "__main__":
    unittest.main()
