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


class GlobTest(unittest.TestCase):
    def test_github_glob_semantics(self):
        cases = [
            ("backend/**", "backend/src/A.java", True),
            ("backend/**", "backendx/A.java", False),
            ("*.md", "README.md", True),
            ("*.md", "docs/a.md", False),
            ("**.md", "docs/a.md", True),
            ("**/*.sh", "run.sh", True),
            ("**/*.sh", "scripts/backup/run.sh", True),
            (".github/workflows/backend-test.yml", ".github/workflows/backend-test.yml", True),
            ("ai-server/requirements?.txt", "ai-server/requirements1.txt", True),
        ]
        for pat, path, want in cases:
            self.assertEqual(bool(mg.glob_regex(pat).match(path)), want, (pat, path))

    def test_negation_order(self):
        pats = ["backend/**", "!backend/**/*.md"]
        self.assertTrue(mg._matches(pats, "backend/src/A.java"))
        self.assertFalse(mg._matches(pats, "backend/docs/x.md"))


class TriggeredTest(unittest.TestCase):
    def test_paths(self):
        self.assertTrue(mg.triggered((["backend/**"], None), ["docs/a.md", "backend/A.java"]))
        self.assertFalse(mg.triggered((["backend/**"], None), ["docs/a.md"]))

    def test_paths_ignore(self):
        self.assertFalse(mg.triggered((None, ["docs/**"]), ["docs/a.md"]))
        self.assertTrue(mg.triggered((None, ["docs/**"]), ["docs/a.md", "x.py"]))

    def test_no_filter_always_and_no_pr_trigger_never(self):
        self.assertTrue(mg.triggered((None, None), ["anything"]))
        self.assertFalse(mg.triggered(None, ["anything"]))

    def test_unknown_files_run_everything(self):
        self.assertTrue(mg.triggered((["backend/**"], None), None))


class PrFiltersTest(unittest.TestCase):
    def test_reads_on_key_parsed_as_true(self):
        text = "on:\n  pull_request:\n    paths:\n      - 'backend/**'\n  push:\njobs: {}\n"
        self.assertEqual(mg.pr_filters(text), (["backend/**"], None))

    def test_bare_pull_request(self):
        self.assertEqual(mg.pr_filters("on:\n  pull_request:\njobs: {}\n"), (None, None))
        self.assertEqual(mg.pr_filters("on: [push, pull_request]\njobs: {}\n"), (None, None))

    def test_no_pull_request(self):
        self.assertIsNone(mg.pr_filters("on:\n  push:\njobs: {}\n"))


class RealWorkflowsTest(unittest.TestCase):
    """저장소의 실제 워크플로 파일로 — 목록의 파일이 있고, 큐에서 부를 수 있어야 한다."""
    WF = HERE.parent / "workflows"

    def test_queue_workflows_exist_and_are_dispatchable(self):
        for name in mg.QUEUE_WORKFLOWS:
            text = (self.WF / name).read_text(encoding="utf-8")
            self.assertIsNotNone(mg.pr_filters(text), f"{name}: pull_request 트리거 없음")
            import yaml
            doc = yaml.safe_load(text)
            on = doc.get("on", doc.get(True))
            self.assertIn("workflow_dispatch", on, f"{name}: workflow_dispatch 없음 — 큐에서 못 부른다")

    def test_docs_only_change_runs_only_docs_check(self):
        self.assertEqual(mg.queue_targets(["docs/guide.md"], self.WF), ["docs-check.yml"])

    def test_backend_change_runs_backend_test(self):
        got = mg.queue_targets(["backend/src/main/java/com/shadowfit/X.java"], self.WF)
        self.assertIn("backend-test.yml", got)
        self.assertNotIn("frontend-test.yml", got)


class MergeGroupMainTest(unittest.TestCase):
    def test_dispatches_targets_and_waits_for_them(self):
        env = {"REPO": "o/r", "SHA": "head", "GH_TOKEN": "t", "SETTLE": "0", "INTERVAL": "0",
               "EVENT": "merge_group", "BASE_SHA": "base", "REF": "refs/heads/gh-readonly-queue/main/pr-1-x"}
        wf = ".github/workflows/docs-check.yml"
        pages = [
            [],                                                        # 아직 안 보임 → 기다린다
            [run(1, 10, "docs-check", status="queued", conclusion=None, path=wf)],
            [run(1, 10, "docs-check", path=wf)],
            [run(1, 10, "docs-check", path=wf)],
        ]
        with mock.patch.dict("os.environ", env, clear=True), \
             mock.patch.object(mg, "changed_files", return_value=["docs/a.md"]), \
             mock.patch.object(mg, "queue_targets", return_value=["docs-check.yml"]), \
             mock.patch.object(mg, "dispatch") as disp, \
             mock.patch.object(mg, "fetch", side_effect=pages) as fetch, \
             mock.patch("builtins.print"):
            self.assertEqual(mg.main(), 0)
        disp.assert_called_once_with("o/r", "docs-check.yml", env["REF"], "t")
        self.assertEqual(fetch.call_args.args[3], "workflow_dispatch")
        self.assertEqual(fetch.call_count, 4)


if __name__ == "__main__":
    unittest.main()
