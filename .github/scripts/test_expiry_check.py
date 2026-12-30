#!/usr/bin/env python3
"""expiry_check.py 시험 — 네트워크 없이 돈다.  python .github/scripts/test_expiry_check.py"""
import ssl
import subprocess
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

import expiry_check as ec

TODAY = date(2026, 12, 30)


def row(name="도메인", end="모름"):
    return dict(zip(ec.HEADER, [name, end, "앱", "팀장", "[문서](./x.md)", "앱이 안 됨"]))


def after(days):
    return (TODAY + timedelta(days=days)).isoformat()


class CheckTest(unittest.TestCase):
    def stage(self, days):
        due, _ = ec.check([row(end=after(days))], TODAY)
        return due[0][3] if due else None

    def test_boundaries(self):
        self.assertEqual([None, 60, 60, 14, 14, 3, 3, 0], [self.stage(d) for d in (61, 60, 15, 14, 4, 3, 0, -1)])

    def test_missing_or_broken_date_is_not_ok(self):
        for value in ("", "모름", "내년 봄", "2027-13-01"):
            self.assertEqual(1, len(ec.check([row(end=value)], TODAY)[1]), value)

    def test_no_expiry_is_silent(self):
        self.assertEqual(([], []), ec.check([row(end="없음"), row(end="아직 없음")], TODAY))

    def test_certificates(self):
        ends = {"api.x.dev": 40, "ai.x.dev": 10}

        def read(host):
            if host not in ends:
                raise ssl.SSLCertVerificationError("expired")
            return TODAY + timedelta(days=ends[host])
        due, unknown = ec.check([row("인증서", "자동")], TODAY, "x.dev", read)
        self.assertEqual([("인증서 ai", 14)], [(d[0], d[3]) for d in due])   # 40일 남은 것은 Caddy 가 갱신할 몫
        self.assertEqual(["인증서 admin"], [u[0] for u in unknown])
        self.assertEqual(([], []), ec.check([row("인증서", "자동")], TODAY, "", read))   # 서버를 끈 동안


class NewsTest(unittest.TestCase):
    def test_comment_only_when_stage_rises(self):
        def run(days, before):
            due, unknown = ec.check([row(end=after(days))], TODAY)
            return ec.news(due, unknown, before), ec.previous_stages(ec.render(due, unknown))
        first, state = run(60, {})
        self.assertEqual(1, len(first))
        same, state = run(59, state)
        self.assertEqual([], same)
        higher, state = run(13, state)   # 예약이 빠져 정확히 14일인 날을 놓쳐도
        self.assertEqual(1, len(higher))
        self.assertEqual([], run(12, state)[0])

    def test_unknown_said_once_then_date_filled_in(self):
        unknown = ec.check([row()], TODAY)[1]
        state = ec.previous_stages(ec.render([], unknown))
        self.assertEqual([], ec.news([], unknown, state))
        due = ec.check([row(end=after(2))], TODAY)[0]
        self.assertEqual(1, len(ec.news(due, [], state)))


class ListTest(unittest.TestCase):
    def test_repo_list_is_readable(self):
        rows = ec.read_list(ec.LIST.read_text(encoding="utf-8"))
        self.assertGreater(len(rows), 5)
        for r in rows:
            self.assertEqual(ec.HEADER, list(r), r)
            self.assertTrue(all(r.values()), f"빈 칸: {r}")
        self.assertEqual(len(rows), len({r["이름"] for r in rows}), "이름이 겹친다")

    def test_command_line(self):
        with tempfile.TemporaryDirectory() as d:
            text = "\n".join(["| " + " | ".join(ec.HEADER) + " |", "|" + "---|" * 6, "| 시험 | " + after(3) + " | a | b | c | d |"])
            Path(d, "list.md").write_text(text, encoding="utf-8")
            p = subprocess.run([sys.executable, ec.__file__, "--list", f"{d}/list.md", "--out", f"{d}/r.md", "--comment", f"{d}/c.md",
                                "--today", TODAY.isoformat()], capture_output=True)
            self.assertEqual(10, p.returncode, p.stderr)
            self.assertIn("3일 남음", Path(d, "r.md").read_text(encoding="utf-8"))
            self.assertIn("시험", Path(d, "c.md").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
