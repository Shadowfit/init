#!/usr/bin/env python3
"""deploy_pair.py 시험.  python .github/scripts/test_deploy_pair.py"""
import re
import unittest
from pathlib import Path

import deploy_pair as d

B, A = "CD — backend 이미지", "CD — ai-server 이미지"


def run(name, status="completed", conclusion="success", id=1):
    return {"name": name, "status": status, "conclusion": conclusion, "id": id}


class Pair(unittest.TestCase):
    def go(self, trigger, *states, limit=d.LIMIT):
        self.slept = 0
        seq = list(states)

        def fetch(_):
            return {r["name"]: r for r in (seq.pop(0) if len(seq) > 1 else seq[0])}

        def sleep(n):
            self.slept += n
        return d.pair("abc", trigger, fetch, sleep, limit, newest=lambda name: getattr(self, "latest", {}).get(name, "abc"))

    def test_alone_does_not_wait(self):
        self.assertEqual(self.go(B, [run(B)]), ({"backend": "sha-abc"}, None))
        self.assertEqual(self.slept, 0)

    def test_waits_for_partner_then_both(self):
        tags, warn = self.go(A, [run(A), run(B, "in_progress", None)], [run(A), run(B)])
        self.assertEqual((tags, warn), ({"ai": "sha-abc", "backend": "sha-abc"}, None))
        self.assertEqual(self.slept, d.INTERVAL)

    def test_partner_failed(self):
        tags, warn = self.go(B, [run(B), run(A, conclusion="failure")])
        self.assertEqual(tags, {"backend": "sha-abc"})
        self.assertIn("failure", warn)

    def test_gives_up(self):
        tags, warn = self.go(B, [run(B), run(A, "queued", None)], limit=60)
        self.assertEqual((tags, self.slept), ({"backend": "sha-abc"}, 60))
        self.assertIn("기다려도", warn)

    def test_partner_superseded_is_not_rolled_back(self):
        # abc 의 backend CD 가 느린 사이 main 에 새 ai(xyz)가 배포됐다 — abc 의 ai 를 다시 넘기면 옛것으로 되돌아간다
        self.latest = {A: "xyz"}
        tags, warn = self.go(B, [run(B), run(A)])
        self.assertEqual(tags, {"backend": "sha-abc"})
        self.assertIn("더 새", warn)

    def test_admin_web_is_left_alone(self):
        self.assertEqual(self.go("CD — admin-web 이미지", [run(B, "in_progress", None)]), ({}, None))

    def test_names_match_workflows(self):
        # CD 이름을 바꾸면 짝을 못 찾고 조용히 따로 배포하게 된다
        names = {re.search(r"^name: (.+)$", p.read_text(encoding="utf-8"), re.M).group(1).strip('"')
                 for p in Path(__file__).parents[1].joinpath("workflows").glob("cd-*.yml")}
        self.assertLessEqual(set(d.CD), names)
        for name, file in d.FILE.items():
            text = Path(__file__).parents[1].joinpath("workflows", file).read_text(encoding="utf-8")
            self.assertIn(name, re.search(r"^name: (.+)$", text, re.M).group(1))
        self.assertEqual(set(d.FILE), set(d.CD))


if __name__ == "__main__":
    unittest.main()
