#!/usr/bin/env python3
"""stack_logs.py 시험 — SQL 은 빠지고 예외와 스택은 남는지.   python .github/scripts/test_stack_logs.py"""
import pathlib
import tempfile
import unittest

import stack_logs

ERROR = """\
2026-12-25 02:02:59.984 ERROR [nio-8080-exec-{n}] [{cid}|·|23] c.s.global.error.GlobalExceptionHandler  : Unhandled exception

org.springframework.dao.CannotAcquireLockException: could not execute statement [Deadlock found] [insert into exercise_sessions]
\tat org.springframework.orm.jpa.A.a(A.java:1)
\tat org.springframework.orm.jpa.B.b(B.java:2)
\tat org.springframework.orm.jpa.C.c(C.java:3)
\tat org.springframework.orm.jpa.D.d(D.java:4)
\tat com.shadowfit.service.exercise.SessionService.createSession(SessionService.java:168)
\tat jdk.internal.reflect.E.e(E.java:5)
Caused by: java.sql.SQLTransactionRollbackException: Deadlock found when trying to get lock
\t... 98 common frames omitted
"""
SQL = """\
Hibernate: 
    select
        m1_0.member_id
    from
        users m1_0 
    where
        m1_0.member_id=? for update
"""
WARN = "2026-12-25 02:08:01.170  WARN [nio-8080-exec-7] [9d55|·|23] c.s.global.error.GlobalExceptionHandler  : BusinessException: G004\n"


class StackLogsTest(unittest.TestCase):
    def run_on(self, text):
        with tempfile.TemporaryDirectory() as d:
            out = pathlib.Path(d)
            found, total = stack_logs.write_backend(text.splitlines(keepends=True), out)
            return found, total, (out / "shadowfit-backend.log").read_text("utf-8"), (out / "errors.log").read_text("utf-8")

    def test_error_far_before_the_end_survives_and_sql_is_dropped(self):
        found, total, full, errors = self.run_on(SQL + ERROR.format(n=1, cid="aaaa") + SQL * 500 + WARN)
        self.assertEqual((1, 1), (len(found), total))
        self.assertIn("SessionService.java:168", errors)
        self.assertIn("Caused by: java.sql.SQLTransactionRollbackException", errors)
        self.assertNotIn("G004", errors)
        self.assertIn("G004", full)
        self.assertIn("CannotAcquireLockException", full)
        self.assertNotIn("m1_0", full)

    def test_same_error_is_shown_once_with_count(self):
        found, total, _, errors = self.run_on("".join(ERROR.format(n=n, cid=f"c{n}") for n in range(3)))
        self.assertEqual((1, 3, 3), (len(found), found[0][1], total))
        self.assertEqual(3, errors.count("Unhandled exception"))

    def test_different_causes_are_not_merged(self):
        other = ERROR.format(n=1, cid="b").replace("CannotAcquireLockException", "DataIntegrityViolationException")
        found, _, _, _ = self.run_on(ERROR.format(n=1, cid="a") + other)
        self.assertEqual(2, len(found))

    def test_brief_keeps_cause_and_our_frame(self):
        found, _, _, _ = self.run_on(ERROR.format(n=1, cid="a"))
        text = "\n".join(stack_logs.brief(found[0][0]))
        for kept in ("Unhandled exception", "CannotAcquireLockException", "A.java:1", "SessionService.java:168", "Caused by"):
            self.assertIn(kept, text)
        self.assertNotIn("D.java:4", text)
        self.assertNotIn("E.java:5", text)


if __name__ == "__main__":
    unittest.main()
