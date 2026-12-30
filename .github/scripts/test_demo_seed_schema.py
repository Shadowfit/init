#!/usr/bin/env python3
"""데모 시드(scripts/demo-seed)가 만든 SQL 이 지금 있는 표와 컬럼만 쓰는지 본다 (#1615).

표를 지우거나 이름을 바꾼 PR 이 시드를 놓치면 매일 도는 전체 스택 시험에서야 드러난다.
구조는 docs/data-dictionary.json 에서 읽는다 — 마이그레이션과 같은지는 data_dictionary.py --check 가 지킨다.
DB 없이 돈다. node 가 필요하다.  python .github/scripts/test_demo_seed_schema.py
"""
import json
import os
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STATEMENT = re.compile(r"^(?:TRUNCATE TABLE|UPDATE|DELETE FROM|INSERT INTO) (\w+)(?: \(([^)]*)\))?", re.M)


def problems(sql, tables):
    out = []
    for m in STATEMENT.finditer(sql):
        table, cols = m.group(1), m.group(2)
        if table not in tables:
            out.append(f"{table}: 없는 표")
            continue
        out += [f"{table}.{c.strip()}: 없는 컬럼" for c in (cols or "").split(",")
                if c.strip() and c.strip() not in tables[table]["columns"]]
    return sorted(set(out))


class DemoSeedSchemaTest(unittest.TestCase):
    def test_finds_missing_table_and_column(self):
        tables = {"a": {"columns": {"id": ""}}}
        sql = "TRUNCATE TABLE gone;\nINSERT INTO a (id, old) VALUES\n(1, 2);\nUPDATE a SET id = 1;"
        self.assertEqual(["a.old: 없는 컬럼", "gone: 없는 표"], problems(sql, tables))

    def test_seed_matches_schema(self):
        env = {**os.environ, "PASSWORD_HASH": "$2a$10$test"}
        sql = subprocess.run(["node", str(ROOT / "scripts/demo-seed/seed.mjs")], env=env, check=True,
                             capture_output=True).stdout.decode("utf-8")
        tables = json.loads((ROOT / "docs/data-dictionary.json").read_text(encoding="utf-8"))["tables"]
        self.assertGreater(len(STATEMENT.findall(sql)), 20, "시드 SQL 을 읽지 못했다")
        self.assertEqual([], problems(sql, tables))


if __name__ == "__main__":
    unittest.main()
