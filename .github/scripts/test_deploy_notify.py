#!/usr/bin/env python3
"""deploy_notify.py 시험 — 표준 라이브러리만.  python .github/scripts/test_deploy_notify.py"""
import importlib.util
import json
import os
import subprocess
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("deploy_notify", HERE / "deploy_notify.py")
dn = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dn)

SHA = "sha-" + "a" * 40


class OutcomeTest(unittest.TestCase):
    def test_success(self):
        self.assertEqual(dn.outcome_of("success", ""), "success")

    def test_rollback_detail_wins_over_plain_failure(self):
        self.assertEqual(dn.outcome_of("failure", "rolled_back"), "rolled_back")
        self.assertEqual(dn.outcome_of("failure", "rollback_failed"), "rollback_failed")

    def test_failure_without_detail(self):
        # AWS 자격·번들 단계에서 실패하면 호스트 출력이 없다 — 이번 4일 중단이 이 모양이었다.
        self.assertEqual(dn.outcome_of("failure", ""), "failed")

    def test_cancelled(self):
        self.assertEqual(dn.outcome_of("cancelled", ""), "cancelled")


class BuildTest(unittest.TestCase):
    def test_downtime(self):
        self.assertIn("중단 시간: backend 41초", dn.build({"OUTCOME": "success", "DOWNTIME": "backend 41초 · ai 9초"})["text"])
        self.assertNotIn("중단", dn.build({"OUTCOME": "success", "DOWNTIME": ""})["text"])

    def test_recreated(self):
        self.assertIn("다시 만들어진 컨테이너: shadowfit-mysql", dn.build({"OUTCOME": "success", "RECREATED": "shadowfit-mysql"})["text"])
        self.assertNotIn("다시 만들어진", dn.build({"OUTCOME": "success", "RECREATED": ""})["text"])

    def test_success_lists_changed_images_short_and_prs(self):
        t = dn.build({"OUTCOME": "success", "BACKEND": SHA, "COMMITS": "#1052 feat(ops): 파티션 감시\n#1051 docs\n",
                      "RUN_URL": "https://github.com/x/y/actions/runs/1"})["text"]
        self.assertTrue(t.startswith("🟢 배포 성공"))
        self.assertIn("backend `sha-aaaaaaa`", t)
        self.assertNotIn("a" * 20, t)
        self.assertNotIn("ai-server", t)
        self.assertIn("• #1052 feat(ops): 파티션 감시", t)
        self.assertIn("실행: https://github.com/x/y/actions/runs/1", t)

    def test_no_tags_means_config_only(self):
        t = dn.build({"OUTCOME": "success"})["text"]
        self.assertIn("태그 변경 없음", t)
        self.assertNotIn("포함된 PR", t)

    def test_rollback_and_rollback_failed_heads(self):
        self.assertIn("롤백됨", dn.build({"OUTCOME": "rolled_back"})["text"])
        self.assertIn("수동 확인", dn.build({"OUTCOME": "rollback_failed"})["text"])

    def test_build_failed_names_workflow_not_images(self):
        t = dn.build({"OUTCOME": "build_failed", "BUILD_NAME": "CD — backend 이미지"})["text"]
        self.assertIn("배포하지 않았다", t)
        self.assertIn("CD — backend 이미지", t)
        self.assertNotIn("이미지: ", t)

    def test_pr_list_is_capped(self):
        commits = "\n".join(f"#{n} 제목" for n in range(1, 16))
        t = dn.build({"OUTCOME": "success", "COMMITS": commits})["text"]
        self.assertEqual(t.count("• #"), dn.MAX_PRS)
        self.assertIn("외 5개", t)

    def test_shape_matches_lambda(self):
        out = dn.build({"OUTCOME": "failed"})
        self.assertEqual(out["kind"], "deploy")
        self.assertIsInstance(out["text"], str)


class CliTest(unittest.TestCase):
    def test_cli_reads_env_and_prints_json(self):
        env = {**os.environ, "JOB_RESULT": "failure", "HOST_DETAIL": "rolled_back", "PYTHONIOENCODING": "utf-8"}
        env.pop("OUTCOME", None)
        r = subprocess.run([sys.executable, str(HERE / "deploy_notify.py")], env=env,
                           capture_output=True, text=True, encoding="utf-8", check=True)
        self.assertIn("롤백됨", json.loads(r.stdout)["text"])


if __name__ == "__main__":
    unittest.main()
