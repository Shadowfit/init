"""privacy_check.py 의 시험. python .github/scripts/test_privacy_check.py"""
import copy
import json
import tempfile
import unittest
from pathlib import Path

import privacy_check as pc

TEXT = """## 3. 회원 정보 컬럼

| 표 | 컬럼 | 처리방침 |
|---|---|---|
| `users` | `id`, `email` | 1절 |

## 4. 외부 주소

| 주소 | 접속 | 쓰는 곳 | 처리방침 |
|---|---|---|---|
| `api.known.com` | 함 | 시험 | 5절 |
"""
DICT = {"tables": {"users": {"grade": "민감", "columns": {"id": "", "email": ""}},
                   "exercises": {"grade": "공개", "columns": {"name": ""}}}}
HOSTS = {"api.known.com": "a.ts"}


class PrivacyCheckTest(unittest.TestCase):
    def test_same(self):
        self.assertEqual([], pc.problems(TEXT, DICT, HOSTS))

    def test_new_member_column_is_reported(self):
        d = copy.deepcopy(DICT)
        d["tables"]["users"]["columns"]["phone"] = ""
        d["tables"]["exercises"]["columns"]["memo"] = ""   # 공개 표는 보지 않는다
        self.assertEqual(["회원 정보 컬럼이 늘었다: users.phone"], pc.problems(TEXT, d, HOSTS))

    def test_new_member_table_is_reported(self):
        d = copy.deepcopy(DICT)
        d["tables"]["contacts"] = {"grade": "개인", "columns": {"phone": ""}}
        self.assertEqual(["회원 정보 컬럼이 늘었다: contacts.phone"], pc.problems(TEXT, d, HOSTS))

    def test_removed_column_and_host_are_reported(self):
        d = copy.deepcopy(DICT)
        del d["tables"]["users"]["columns"]["email"]
        self.assertEqual(["없어진 컬럼이 대조표에 남았다: users.email", "안 쓰는 주소가 대조표에 남았다: api.known.com"],
                         pc.problems(TEXT, d, {}))

    def test_hosts_from_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp) / "frontend"
            (app / "node_modules").mkdir(parents=True)
            (app / "a.ts").write_text("fetch('https://track.new.io/v1'); 'http://localhost:8080'; 'https://api.example.com'",
                                      encoding="utf-8")
            (app / "a.test.ts").write_text("'https://only-test.io'", encoding="utf-8")
            (app / "node_modules/b.js").write_text("'https://package.io'", encoding="utf-8")
            hosts = pc.used_hosts(Path(tmp))
        self.assertEqual({"track.new.io": "frontend/a.ts"}, hosts)
        self.assertIn("바깥 주소가 늘었다: track.new.io (frontend/a.ts)", pc.problems(TEXT, DICT, {**HOSTS, **hosts}))

    def test_missing_section_stops(self):
        with self.assertRaises(SystemExit):
            pc.problems("## 3. 다른 제목\n", DICT, HOSTS)

    def test_repository_is_in_step(self):
        text = (pc.ROOT / pc.MAP).read_text(encoding="utf-8")
        dictionary = json.loads((pc.ROOT / pc.DICTIONARY).read_text(encoding="utf-8"))
        self.assertGreater(len(pc.member_columns(dictionary)), 200)
        self.assertEqual([], pc.problems(text, dictionary, pc.used_hosts(pc.ROOT)))


if __name__ == "__main__":
    unittest.main()
