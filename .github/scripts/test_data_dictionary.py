#!/usr/bin/env python3
"""data_dictionary.py 의 검사·렌더 시험. DB 없이 돈다."""
import unittest

import data_dictionary as dd


def column(name, **over):
    return {"column": name, "type": "bigint", "nullable": "NO", "default": None, "extra": "", "key": "", **over}


def schema():
    return {"a": {"columns": [column("id", key="PRI")], "fks": []},
            "b": {"columns": [column("id"), column("a_id")], "fks": []}}


def desc():
    meta = {"group": "g", "grade": "내부", "owner": "o", "keep": "k", "erase": "e"}
    return {"groups": ["g"], "grades": ["내부"], "tables": {
        "a": {**meta, "description": "A", "columns": {"id": "키"}},
        "b": {**meta, "description": "B", "columns": {"id": "키", "a_id": "A"}, "links": {"a_id": "a.id"}}}}


class ProblemsTest(unittest.TestCase):
    def test_complete(self):
        self.assertEqual([], dd.problems(schema(), desc()))

    def test_new_column_without_description(self):
        s = schema()
        s["a"]["columns"].append(column("added"))
        self.assertEqual(["컬럼 a.added: 설명이 없다"], dd.problems(s, desc()))

    def test_new_table(self):
        s = schema()
        s["c"] = {"columns": [column("id")], "fks": []}
        self.assertEqual(["테이블 c: 설명이 없다"], dd.problems(s, desc()))

    def test_stale_entries(self):
        s = schema()
        del s["b"]
        s["a"]["columns"] = []
        found = dd.problems(s, desc())
        self.assertIn("컬럼 a.id: 설명은 있는데 컬럼이 없다", found)
        self.assertIn("테이블 b: 설명은 있는데 테이블이 없다", found)

    def test_table_without_retention(self):
        d = desc()
        del d["tables"]["a"]["keep"]
        d["tables"]["a"]["grade"] = "?"
        self.assertEqual(["테이블 a: grade 가 grades 목록에 없다", "테이블 a: keep 가 비었다"], dd.problems(schema(), d))

    def test_broken_link(self):
        d = desc()
        d["tables"]["b"]["links"]["a_id"] = "a.nope"
        self.assertEqual(1, len(dd.problems(schema(), d)))

    def test_render_escapes_pipe_and_draws_logical_link(self):
        d = desc()
        d["tables"]["a"]["columns"]["id"] = "x|y"
        text = dd.render(schema(), 1, d)
        self.assertIn("x\\|y", text)
        self.assertIn('a ||..o{ b : "a_id"', text)


if __name__ == "__main__":
    unittest.main()
