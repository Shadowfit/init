#!/usr/bin/env python3
"""drift_summary.py 시험 — python .github/scripts/test_drift_summary.py"""
import importlib.util
import json
import subprocess
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("drift_summary", HERE / "drift_summary.py")
ds = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ds)

SECRET_IP = "203.0.113.77"


def rc(addr, actions, mode="managed"):
    # before/after 에 값이 들어 있다 — 글에 새면 안 된다.
    return {"address": addr, "mode": mode,
            "change": {"actions": actions, "before": {"cidr_ipv4": SECRET_IP}, "after": {"cidr_ipv4": "0.0.0.0/0"}}}


class BuildTest(unittest.TestCase):
    def test_no_changes(self):
        out = ds.build({"resource_changes": [rc("aws_vpc.main", ["no-op"]), rc("data.aws_ssm_parameter.al2023", ["read"], "data")]})
        self.assertEqual(out["count"], 0)
        self.assertIn("같다", out["text"])

    def test_drift_and_changes_listed_separately_without_values(self):
        plan = {"resource_drift": [rc("aws_vpc_security_group_ingress_rule.https", ["update"])],
                "resource_changes": [rc("aws_vpc_security_group_ingress_rule.https", ["update"]),
                                     rc("aws_iam_role_policy.github_deploy", ["update"])]}
        out = ds.build(plan, "https://github.com/x/y/actions/runs/9")
        t = out["text"]
        self.assertEqual(out["count"], 3)
        self.assertIn("Terraform 밖에서 바뀐 것 (1개)", t)
        self.assertIn("apply 하면 바뀔 것 (2개)", t)
        self.assertIn("`aws_iam_role_policy.github_deploy` — 변경", t)
        self.assertNotIn(SECRET_IP, t)
        self.assertNotIn("0.0.0.0", t)
        self.assertNotIn("머지된 코드가", t)
        self.assertIn("실행: https://github.com/x/y/actions/runs/9", t)

    def test_only_changes_hints_unapplied_code(self):
        t = ds.build({"resource_changes": [rc("aws_iam_role.github_drift", ["create"])]})["text"]
        self.assertIn("`aws_iam_role.github_drift` — 생성", t)
        self.assertIn("apply 안 됐을", t)

    def test_replace_is_named(self):
        t = ds.build({"resource_changes": [rc("aws_instance.app", ["delete", "create"])]})["text"]
        self.assertIn("교체(지우고 다시 만듦)", t)

    def test_long_list_is_capped(self):
        plan = {"resource_changes": [rc(f"aws_cloudwatch_metric_alarm.a{i:02d}", ["update"]) for i in range(20)]}
        t = ds.build(plan)["text"]
        self.assertEqual(t.count("• `"), ds.MAX_LINES)
        self.assertIn("외 5개", t)

    def test_missing_keys(self):
        self.assertEqual(ds.build({})["count"], 0)


class CliTest(unittest.TestCase):
    def test_cli(self):
        plan = {"resource_changes": [rc("aws_sns_topic.alerts", ["update"])]}
        r = subprocess.run([sys.executable, str(HERE / "drift_summary.py")], input=json.dumps(plan),
                           capture_output=True, text=True, encoding="utf-8", check=True,
                           env={"PYTHONIOENCODING": "utf-8", "RUN_URL": "u", "SYSTEMROOT": __import__("os").environ.get("SYSTEMROOT", "")})
        out = json.loads(r.stdout)
        self.assertEqual(out["count"], 1)
        self.assertEqual(out["kind"], "drift")


if __name__ == "__main__":
    unittest.main()
