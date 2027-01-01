"""api_latency.py 시험 — 판정과 집계만. 실제 측정은 워크플로가 PR 에서 한 번 돌린다."""
import unittest
from datetime import date

import api_latency as a


def side(sql, ms=10.0):
    return {"sql": sql, "ms": [ms] * 5}


SESSIONS = "SELECT * FROM `exercise_sessions` WHERE `member_id` = ?"
SETS = "SELECT * FROM `exercise_session_sets` WHERE `session_id` = ?"


class PerRequest(unittest.TestCase):
    def test_drops_background_statements(self):
        rows = [["30", "900", SESSIONS], ["3", "3000", "SELECT * FROM `outbox_events`"]]
        self.assertEqual(a.per_request(rows, 30), {SESSIONS: [1.0, 30.0]})


class Judge(unittest.TestCase):
    def test_same_is_ok(self):
        row = {"base": side({SESSIONS: [1, 30]}), "head": side({SESSIONS: [1, 30]})}
        self.assertEqual(a.judge(row), [])

    def test_one_more_query(self):
        row = {"base": side({SESSIONS: [1, 30]}), "head": side({SESSIONS: [1, 30], SETS: [20, 3]})}
        self.assertEqual(a.judge(row), ["쿼리 수"])
        self.assertEqual(len(a.worse_statements(row)), 1)
        self.assertIn("0 → 20번", a.worse_statements(row)[0])

    def test_added_column_is_not_a_new_query(self):
        """첫 main 비교에서 표에 열이 늘었을 뿐인 조회가 «+1번» 으로 나왔다."""
        row = {"base": side({"SELECT `id` FROM `users` WHERE `id` = ?": [1, 3]}),
               "head": side({"SELECT `id` , `goal` FROM `users` WHERE `id` = ?": [1, 40]})}
        self.assertEqual(a.worse_statements(row), ["1 → 1번, 3 → 40행: `SELECT … FROM users WHERE id = ?`"])

    def test_rows_need_both_ratio_and_amount(self):
        base = side({SESSIONS: [1, 10]})
        self.assertEqual(a.judge({"base": base, "head": side({SESSIONS: [1, 20]})}), [])          # 2배지만 10행
        self.assertEqual(a.judge({"base": base, "head": side({SESSIONS: [1, 500]})}), ["읽은 행"])

    def test_time_needs_both_ratio_and_amount(self):
        sql = {SESSIONS: [1, 10]}
        self.assertEqual(a.judge({"base": side(sql, 2), "head": side(sql, 4)}), [])               # 2배지만 2ms
        self.assertEqual(a.judge({"base": side(sql, 20), "head": side(sql, 26)}), [])             # 6ms 지만 1.3배
        self.assertEqual(a.judge({"base": side(sql, 20), "head": side(sql, 31)}), ["시간"])

    def test_fewer_queries_is_ok(self):
        row = {"base": side({SESSIONS: [5, 300]}, 30), "head": side({SESSIONS: [1, 30]}, 5)}
        self.assertEqual(a.judge(row), [])


class Report(unittest.TestCase):
    def test_names_api_and_commits(self):
        row = {"base": side({SESSIONS: [1, 30]}), "head": side({SESSIONS: [3, 90]})}
        text, bad = a.report({"홈": row}, ["abc1234 feat: 무엇"], "a" * 40, "b" * 40)
        self.assertEqual(bad, ["홈"])
        for part in ("1 → 3", "30 → 90", "abc1234", "`aaaaaaaa` → `bbbbbbbb`"):
            self.assertIn(part, text)

    def test_api_missing_in_base_is_shown_but_not_bad(self):
        text, bad = a.report({"새 API": {"head": side({SESSIONS: [3, 90]})}}, [], "a" * 40, "b" * 40)
        self.assertEqual(bad, [])
        self.assertIn("비교 안 함", text)


class Has(unittest.TestCase):
    def refuse(self):
        raise a.Refused("HTTP 404")

    def test_base_may_lack_an_api_but_head_may_not(self):
        self.assertFalse(a.has(a.Api("base", 1), self.refuse))
        self.assertTrue(a.has(a.Api("base", 1), lambda: None))
        with self.assertRaises(SystemExit):
            a.has(a.Api("head", 1), self.refuse)


class Seed(unittest.TestCase):
    def test_same_every_time_and_escaped(self):
        sql = a.seed_sql(1, date(2027, 1, 3))
        self.assertEqual(sql, a.seed_sql(1, date(2027, 1, 3)))
        self.assertIn("INSERT INTO group_events", sql)
        self.assertEqual(a.q("a'b\\n"), "'a''b\\\\n'")

    def test_reads_last_full_month(self):
        self.assertIn("year=2026&month=12", a.reads(1, date(2027, 1, 3))["홈 · 달력"])


if __name__ == "__main__":
    unittest.main()
