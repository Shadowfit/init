"""upkeep_report.py 시험 — 네트워크 없이 돈다."""
import tempfile
import unittest
from datetime import date
from pathlib import Path

import upkeep_report as ur

TODAY = date(2026, 12, 23)


class Eol(unittest.TestCase):
    def rows(self, eol, version="1.0"):
        return ur.eol_rows([("X", "x", version, "f")], TODAY, fetch=lambda p: [{"cycle": "1.0", "eol": eol}])

    def test_boundary(self):
        self.assertEqual(len(self.rows("2027-06-21")[0]), 1)  # 정확히 180일
        self.assertEqual(self.rows("2027-06-22"), ([], []))   # 181일

    def test_passed_and_flags(self):
        self.assertIn("지남", self.rows("2026-06-30")[0][0][2])
        self.assertEqual(self.rows(True)[0][0][2], "이미 끝남")
        self.assertEqual(self.rows(False), ([], []))

    def test_unknown_is_reported_not_dropped(self):
        self.assertEqual(len(self.rows("2030-01-01", "9.9")[1]), 1)
        self.assertEqual(len(self.rows("2030-01-01", None)[1]), 1)

        def boom(_):
            raise OSError("down")
        self.assertEqual(len(ur.eol_rows([("X", "x", "1", "f")], TODAY, fetch=boom)[1]), 1)

    def test_every_source_matches_this_repo(self):
        """버전 표기가 바뀌어 정규식이 헛돌면 여기서 먼저 안다."""
        self.assertEqual([v for v in ur.read_versions(ur.ROOT) if v[2] is None], [])


class Stale(unittest.TestCase):
    def names(self, **files):
        with tempfile.TemporaryDirectory() as d:
            for n, t in files.items():
                (Path(d) / f"{n}.md").write_text(t, encoding="utf-8")
            return [r[0] for r in ur.stale_decisions(Path(d), TODAY)]

    def test_picks_only_open_and_old(self):
        self.assertEqual(self.names(
            old="# a\n작성일: 2026-06-01\n상태: 분석/추천 — 결정 미확정",
            new="# a\n작성일: 2026-12-01\n상태: 분석/추천 — 결정 미확정",
            closed="# a\n작성일: 2026-06-01\n상태: ✅ 채택 — 후보 셋 비교",
            lead="작성일: 2026-06-01\n상태: **구현·측정 완료 (2026-06-01)** — 잔여 미결정 4건",
            tail="작성일: 2026-06-01\n상태: **설계 — 착수 미결정** (rig 준비 완료)",
            none="# a\n작성일: 2026-06-01",
        ), ["old.md", "tail.md"])

    def test_latest_date_counts_but_not_future(self):
        self.assertEqual(self.names(
            touched="작성일: 2026-06-01\n상태: 보류 (2026-12-10 재확인)",
            planned="작성일: 2026-06-01\n상태: 보류 (2027-03-01 재검토)",
        ), ["planned.md"])


if __name__ == "__main__":
    unittest.main()
