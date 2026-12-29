#!/usr/bin/env python3
"""readme_facts_check.py 시험 — 저장소의 실제 파일로, 버전을 일부러 틀리게 바꾸면 걸리는지 본다."""
import unittest
from pathlib import Path

from readme_facts_check import missing

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


class ReadmeFactsTest(unittest.TestCase):
    def test_current_readme_passes(self):
        self.assertEqual([], missing(read("README.md"), read))

    def test_wrong_version_fails(self):
        for right, wrong in (("Spring Boot ", "Spring Boot 9."), ("MySQL 8", "MySQL 9"), ("워커 3개", "워커 4개")):
            broken = read("README.md").replace(right, wrong)
            self.assertTrue(missing(broken, read), right)

    def test_one_stale_mention_fails(self):
        readme = read("README.md")
        self.assertEqual(2, readme.count("MySQL 8.4"), "구성도와 기술 스택 두 곳을 전제로 한 시험")
        for broken in (readme.replace("MySQL 8.4", "MySQL 9.0", 1),
                       "MySQL 9.0".join(readme.rsplit("MySQL 8.4", 1))):
            self.assertTrue(missing(broken, read))

    def test_new_exercise_fails(self):
        def fake(path):
            text = read(path)
            return text.replace('"lunge": ExerciseRule', '"plank": ExerciseRule(None),\n    "lunge": ExerciseRule')

        with self.assertRaises(SystemExit):
            missing(read("README.md"), fake)


if __name__ == "__main__":
    unittest.main()
