#!/usr/bin/env python3
"""merge_gate.py 시험 — python .github/scripts/test_merge_gate.py"""
import importlib.util
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("merge_gate", HERE / "merge_gate.py")
mg = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mg)

SELF = ".github/workflows/merge-gate.yml"


def run(rid, wid, name, status="completed", conclusion="success", path=None):
    return {"id": rid, "workflow_id": wid, "name": name, "status": status, "conclusion": conclusion,
            "path": path or f".github/workflows/{name}.yml", "html_url": f"https://example/runs/{rid}"}


class LatestTest(unittest.TestCase):
    def test_keeps_latest_run_per_workflow(self):
        runs = [run(1, 10, "backend", conclusion="failure"), run(5, 10, "backend"), run(3, 20, "docs")]
        got = mg.latest_per_workflow(runs, SELF)
        self.assertEqual([(r["name"], r["id"]) for r in got], [("backend", 5), ("docs", 3)])

    def test_excludes_itself_even_with_ref_suffix(self):
        runs = [run(1, 99, "merge-gate", status="in_progress", conclusion=None, path=SELF + "@refs/pull/1/merge"),
                run(2, 10, "backend")]
        self.assertEqual([r["name"] for r in mg.latest_per_workflow(runs, SELF)], ["backend"])


class VerdictTest(unittest.TestCase):
    def test_pending_while_any_running(self):
        state, items = mg.verdict([run(1, 10, "a"), run(2, 20, "b", status="queued", conclusion=None)])
        self.assertEqual(state, "pending")
        self.assertEqual([r["name"] for r in items], ["b"])

    def test_skipped_and_neutral_pass(self):
        runs = [run(1, 10, "a"), run(2, 20, "b", conclusion="skipped"), run(3, 30, "c", conclusion="neutral")]
        self.assertEqual(mg.verdict(runs), ("pass", []))

    def test_cancelled_and_timed_out_fail(self):
        for c in ("failure", "cancelled", "timed_out", "action_required", "startup_failure"):
            state, items = mg.verdict([run(1, 10, "a"), run(2, 20, "b", conclusion=c)])
            self.assertEqual(state, "fail", c)
            self.assertEqual([r["name"] for r in items], ["b"])

    def test_nothing_ran_passes(self):
        # 경로 필터에 하나도 안 걸린 PR — 막을 근거가 없다.
        self.assertEqual(mg.verdict([]), ("pass", []))

    def test_rerun_success_overrides_earlier_failure(self):
        runs = mg.latest_per_workflow([run(1, 10, "a", conclusion="failure"), run(2, 10, "a")], SELF)
        self.assertEqual(mg.verdict(runs)[0], "pass")


class MainLoopTest(unittest.TestCase):
    def _main(self, pages, **env):
        base = {"REPO": "o/r", "SHA": "abc", "GH_TOKEN": "t", "SETTLE": "0", "INTERVAL": "0"}
        base.update(env)
        with mock.patch.dict("os.environ", base, clear=True), \
             mock.patch.object(mg, "fetch", side_effect=pages), \
             mock.patch("builtins.print"):
            return mg.main()

    def test_waits_until_done_and_stable(self):
        pages = [
            [run(1, 10, "a", status="in_progress", conclusion=None)],
            [run(1, 10, "a")],
            [run(1, 10, "a")],
        ]
        self.assertEqual(self._main(pages), 0)

    def test_late_workflow_is_not_missed(self):
        # 첫 완료 판정 뒤에 새 실행이 보이면 목록이 달라졌으므로 다시 기다린다.
        pages = [
            [run(1, 10, "a")],
            [run(1, 10, "a"), run(2, 20, "b", status="queued", conclusion=None)],
            [run(1, 10, "a"), run(2, 20, "b", conclusion="failure")],
            [run(1, 10, "a"), run(2, 20, "b", conclusion="failure")],
        ]
        self.assertEqual(self._main(pages), 1)


if __name__ == "__main__":
    unittest.main()
