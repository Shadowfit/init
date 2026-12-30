#!/usr/bin/env python3
"""recreated.py 시험 — 도커 없이.  python infra/host/rollout/test_recreated.py"""
import copy
import json
import re
import tempfile
import unittest
from pathlib import Path

import recreated

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
NAME = "shadowfit-mysql"
CNF = "/etc/mysql/conf.d/charset.cnf"


class RecreatedTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def conf(self, release, text="slow_query_log = ON"):
        path = self.dir / release / "my.cnf"
        path.parent.mkdir(exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return str(path)

    def info(self, cid, conf, release="r1"):
        return {
            "Id": cid, "Image": "sha256:mysql",
            "Config": {"Hostname": cid[:12], "Image": "mysql:8.4", "Env": ["B=2", "SECRET=hunter2"],
                       "Labels": {"com.docker.compose.project.working_dir": f"/opt/shadowfit/releases/{release}"}},
            "HostConfig": {"Binds": [f"{conf}:{CNF}:ro"], "Memory": 0},
            "Mounts": [{"Type": "bind", "Source": conf, "Destination": CNF, "RW": False},
                       {"Type": "volume", "Name": "x", "Source": "/v", "Destination": "/tmp/v", "RW": True}],
            "NetworkSettings": {"Networks": {"internal-db": {"IPAddress": cid}}},
        }

    def compare(self, old, new):
        return recreated.report({NAME: recreated.fingerprint(old)}, {NAME: recreated.fingerprint(new)})

    def test_same_container_is_silent(self):
        a = self.info("a" * 64, self.conf("r1"))
        self.assertEqual([], self.compare(a, copy.deepcopy(a)))

    def test_path_only_change_is_reported(self):
        # 2026-12-17 의 모양: 내용은 같고 릴리스 폴더만 다르다.
        lines = self.compare(self.info("a" * 64, self.conf("r1")), self.info("b" * 64, self.conf("r2"), "r2"))
        self.assertEqual([f"⚠️ 이유 없이 다시 만든 컨테이너: {NAME}(경로만 바뀐 마운트: {CNF})"], lines)

    def test_recreated_with_nothing_changed(self):
        conf = self.conf("r1")
        self.assertEqual([f"⚠️ 이유 없이 다시 만든 컨테이너: {NAME}"],
                         self.compare(self.info("a" * 64, conf), self.info("b" * 64, conf)))

    def test_real_changes_are_not_warned(self):
        old = self.info("a" * 64, self.conf("r1"))
        content = self.info("b" * 64, self.conf("r2", "slow_query_log = OFF"))
        image, env, memory = (self.info("b" * 64, self.conf("r1")) for _ in range(3))
        image["Image"] = "sha256:other"
        env["Config"]["Env"] = ["B=3", "SECRET=hunter2"]
        memory["HostConfig"]["Memory"] = 1
        for new in (content, image, env, memory):
            self.assertEqual([f"설정이나 이미지가 바뀌어 다시 만든 컨테이너: {NAME}"], self.compare(old, new))

    def test_first_deploy_is_silent(self):
        self.assertEqual([], recreated.report({}, {NAME: recreated.fingerprint(self.info("b" * 64, self.conf("r1")))}))

    def test_deployed_folder_compared_by_content_and_data_folder_by_path(self):
        for release in ("r1", "r2"):
            self.conf(release)
        r1, r2 = str(self.dir / "r1"), str(self.dir / "r2")
        self.assertEqual(recreated.content(r1, str(self.dir)), recreated.content(r2, str(self.dir)))
        self.assertEqual(r1, recreated.content(r1))

    def test_secret_is_not_stored(self):
        self.assertNotIn("hunter2", json.dumps(recreated.fingerprint(self.info("a" * 64, self.conf("r1")))))

    def test_names_and_wording_match_other_files(self):
        compose = (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")
        for name in recreated.CONTAINERS:
            self.assertRegex(compose, rf"container_name: {re.escape(name)}\s")
        workflow = (ROOT / ".github/workflows/deploy.yml").read_text(encoding="utf-8")
        self.assertIn("이유 없이 다시 만든 컨테이너: ", workflow)


if __name__ == "__main__":
    unittest.main()
