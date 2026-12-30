"""deploy_metrics.py 시험 — 네트워크·git 없이 돈다."""
import unittest
from datetime import date, datetime, timedelta, timezone

import deploy_metrics as dm

T0 = datetime(2026, 12, 1, tzinfo=timezone.utc)
A, B = "a" * 40, "b" * 40


def hours(n):
    return T0 + timedelta(hours=n)


def job(name, conclusion, start=0, end=0):
    return {"name": name, "conclusion": conclusion,
            "started_at": hours(start).isoformat(), "completed_at": hours(end).isoformat()}


class Classify(unittest.TestCase):
    def kind(self, run, *jobs):
        return dm.classify({"conclusion": run}, list(jobs))[0]

    def test_skipped_is_not_success(self):
        self.assertEqual(self.kind("skipped"), "skipped")
        self.assertEqual(self.kind("success", job(dm.DEPLOY_JOB, "skipped"), job(dm.NOTIFY_JOB, "skipped")), "skipped")

    def test_build_failure_is_apart(self):
        # 배포 잡은 건너뛰고 알림만 돌면 실행 전체는 success 다 — 성공으로 세면 안 된다.
        self.assertEqual(self.kind("success", job(dm.DEPLOY_JOB, "skipped"), job(dm.NOTIFY_JOB, "success")), "build_failed")

    def test_deploy_job_decides(self):
        self.assertEqual(self.kind("failure", job(dm.DEPLOY_JOB, "failure")), "failure")
        self.assertEqual(self.kind("failure", job(dm.DEPLOY_JOB, "success")), "success")   # 알림만 실패
        self.assertEqual(self.kind("failure", job(dm.DEPLOY_JOB, "timed_out")), "failure")


class Recovery(unittest.TestCase):
    def test_counts_from_first_failure(self):
        got = dm.recoveries([(hours(0), "success"), (hours(1), "failure"), (hours(2), "failure"), (hours(4), "success")])
        self.assertEqual(got, ([3 * 3600], 0))

    def test_still_broken(self):
        self.assertEqual(dm.recoveries([(hours(1), "failure")]), ([], 1))


class Changes(unittest.TestCase):
    def test_each_commit_since_previous_image(self):
        releases = [{"tag": "r1", "at": hours(2), "body": f"- backend: `sha-{A}`\n- ai-server: `유지`"},
                    {"tag": "r2", "at": hours(10), "body": f"- backend: `sha-{B}@sha256:{'c' * 64}`\r\n"}]
        asked = []

        def commits(prev, new, _paths):
            asked.append((prev, new))
            return [("c1", hours(1))] if prev is None else [("c2", hours(4)), ("c3", hours(9))]

        got = dm.changes_of(releases, commits)
        self.assertEqual(asked, [(None, A), (A, B)])
        self.assertEqual([c["lead"] / 3600 for c in got], [1, 6, 1])

    def test_same_image_again_is_not_counted(self):
        releases = [{"tag": "r1", "at": hours(2), "body": f"- backend: `sha-{A}`"},
                    {"tag": "r2", "at": hours(3), "body": f"- backend: `sha-{A}`"}]
        got = dm.changes_of(releases, lambda *_: [("c", hours(1))])
        self.assertEqual([c["release"] for c in got], ["r1"])


class Segments(unittest.TestCase):
    def test_wait_is_the_rest(self):
        got = dm.segments([job("테스트 게이트 / 백엔드", "success", 1, 2), job(dm.BUILD_JOB, "success", 2, 4)],
                          job(dm.DEPLOY_JOB, "success", 7, 8), hours(0))
        assert got is not None
        self.assertEqual({k: v / 3600 for k, v in got.items()}, {"시험": 1, "이미지 빌드": 2, "대기": 4, "배포": 1})

    def test_missing_build_job(self):
        self.assertIsNone(dm.segments([], job(dm.DEPLOY_JOB, "success", 0, 1), hours(0)))


class Render(unittest.TestCase):
    def test_table(self):
        text = dm.render(date(2026, 12, 1), date(2026, 12, 31), [{"tag": "prod-1"}],
                         [(hours(1), "failure"), (hours(2), "success")], {"skipped": 30}, [{"lead": 3600}], [])
        self.assertIn("| 배포 빈도 | 1회 / 31일 |", text)
        self.assertIn("릴리스 1건", text)
        self.assertIn("1/2 (50%)", text)
        self.assertIn("1시간 0분 (중앙값, 1건)", text)
        self.assertIn("건너뜀 30", text)

    def test_nothing_to_divide(self):
        text = dm.render(date(2026, 12, 1), date(2026, 12, 31), [], [], {}, [], [])
        self.assertIn("| 배포 실패율 | — |", text)


class Window(unittest.TestCase):
    def test_last_month(self):
        self.assertEqual(dm.last_month(date(2027, 1, 1)), (date(2026, 12, 1), date(2026, 12, 31)))


if __name__ == "__main__":
    unittest.main()
