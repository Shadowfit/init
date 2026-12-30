"""deploy.sh 가 번들에서 꺼내 쓰는 파일이 deploy.yml 의 번들 목록에 모두 들어 있는지 본다.

2026-12-31 배포에서 infra/host/{patch,maintenance,firewall} 이 목록에 없어 셋이 설치되지 않았다. 설치 실패는 배포를 막지 않고
로그에 ⚠️ 로만 남아 알아채기 어렵다. 폴더를 새로 만들고 목록에 넣는 것을 잊으면 여기서 실패한다."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def bundled(workflow: str) -> list[str]:
    block = re.search(r"tar -czf bundle\.tgz((?: \\\n\s+\S+)+)", workflow).group(1)
    return re.findall(r"[^\s\\]+", block)


def used(script: str) -> set[str]:
    code = "\n".join(line for line in script.split("\n") if not line.lstrip().startswith("#"))
    paths = set(re.findall(r'\$REL/([A-Za-z0-9][\w.@/-]*)', code))
    return paths | set(re.findall(r'\$\(pin_conf ([\w./-]+) ', code))


def missing(paths: set[str], bundle: list[str]) -> list[str]:
    return sorted(p for p in paths if not any(p == b or p.startswith(b + "/") for b in bundle))


class DeployBundleTest(unittest.TestCase):
    def setUp(self):
        self.bundle = bundled((ROOT / ".github/workflows/deploy.yml").read_text(encoding="utf-8"))
        self.used = used((ROOT / "infra/host/deploy.sh").read_text(encoding="utf-8"))

    def test_쓰는_파일이_번들에_있다(self):
        self.assertEqual([], missing(self.used, self.bundle), "deploy.yml «번들 만들어 올리기» 의 목록에 넣을 것")

    def test_번들과_쓰는_파일이_저장소에_있다(self):
        self.assertEqual([], [p for p in sorted({*self.bundle, *self.used}) if not (ROOT / p).exists()])

    def test_경로를_실제로_읽어냈다(self):
        for p in ("infra/host/firewall/imds-guard.sh", "mysql/my.cnf", "docker-compose.prod.yml"):
            self.assertIn(p, self.used)

    def test_빠지면_잡는다(self):
        self.assertEqual(["infra/host/patch/os-patch.sh"], missing({"infra/host/patch/os-patch.sh", "a/b"}, ["infra/host/pat", "a"]))


if __name__ == "__main__":
    unittest.main()
