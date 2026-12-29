#!/usr/bin/env python3
"""데이터 사전 생성·검사 (#1444).

빈 MySQL 에 Flyway 마이그레이션을 번호순으로 적용하고, information_schema 에서 읽은 구조에
docs/data-dictionary.json 의 설명을 붙여 docs/data-dictionary.md 를 만든다.

설명의 정본은 JSON 파일 하나다(2026-12-30 사용자 확정). DB 의 COMMENT 는 읽지 않는다.

  python .github/scripts/data_dictionary.py           # 문서를 다시 만든다
  python .github/scripts/data_dictionary.py --check   # 빠진 설명·낡은 설명·낡은 문서가 있으면 실패

Docker 가 필요하다. 컨테이너를 직접 띄우고 끝나면 지운다. 표준 라이브러리만 쓴다.
"""
import argparse
import json
import re
import subprocess
import sys
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = ROOT / "backend/src/main/resources/db/migration"
DESCRIPTIONS = ROOT / "docs/data-dictionary.json"
DOC = ROOT / "docs/data-dictionary.md"
# 운영과 같은 버전 — 태그는 docker-compose.yml 한곳에서 읽는다.
IMAGE_RE = re.compile(r"image:\s*(mysql:\S+)")
DB = "shadowfit"

SCHEMA_SQL = f"""
SELECT JSON_OBJECT('kind','table','table',table_name) FROM information_schema.tables
 WHERE table_schema='{DB}' AND table_type='BASE TABLE' ORDER BY table_name;
SELECT JSON_OBJECT('kind','column','table',table_name,'column',column_name,'type',column_type,
                   'nullable',is_nullable,'default',column_default,'extra',extra,'key',column_key)
  FROM information_schema.columns WHERE table_schema='{DB}' ORDER BY table_name, ordinal_position;
SELECT JSON_OBJECT('kind','fk','table',table_name,'column',column_name,
                   'ref_table',referenced_table_name,'ref_column',referenced_column_name)
  FROM information_schema.key_column_usage
 WHERE table_schema='{DB}' AND referenced_table_name IS NOT NULL ORDER BY table_name, constraint_name, ordinal_position;
"""


def version_of(path):
    return int(re.match(r"V(\d+)__", path.name).group(1))


def run(args, stdin=None):
    p = subprocess.run(args, input=stdin, capture_output=True)
    if p.returncode != 0:
        raise RuntimeError(f"{' '.join(args[:4])} … 실패\n{p.stderr.decode('utf-8', 'replace')}")
    return p.stdout.decode("utf-8")


def mysql(name, sql):
    return run(["docker", "exec", "-i", name, "mysql", "-uroot", "-pdict", "--default-character-set=utf8mb4",
                "--batch", "--raw", "--skip-column-names", DB], stdin=sql.encode("utf-8"))


def read_schema():
    image = IMAGE_RE.search((ROOT / "docker-compose.yml").read_text(encoding="utf-8")).group(1)
    name = f"data-dictionary-{uuid.uuid4().hex[:8]}"
    run(["docker", "run", "-d", "--name", name, "-e", "MYSQL_ROOT_PASSWORD=dict", "-e", f"MYSQL_DATABASE={DB}", image])
    try:
        for _ in range(120):
            # 초기화 중의 임시 서버는 TCP 를 열지 않는다 — TCP 로 붙으면 진짜 서버가 뜬 것이다.
            ping = subprocess.run(["docker", "exec", name, "mysqladmin", "ping", "-h127.0.0.1", "-uroot", "-pdict"],
                                  capture_output=True)
            if ping.returncode == 0:
                break
            time.sleep(1)
        else:
            raise RuntimeError("MySQL 이 120초 안에 뜨지 않았다")
        for path in sorted(MIGRATIONS.glob("V*.sql"), key=version_of):
            try:
                mysql(name, path.read_text(encoding="utf-8"))
            except RuntimeError as e:
                raise RuntimeError(f"{path.name}: {e}") from None
        rows = [json.loads(line) for line in mysql(name, SCHEMA_SQL).splitlines() if line]
    finally:
        subprocess.run(["docker", "rm", "-f", "-v", name], capture_output=True)

    schema = {r["table"]: {"columns": [], "fks": []} for r in rows if r["kind"] == "table"}
    for r in rows:
        if r["kind"] == "column":
            schema[r["table"]]["columns"].append(r)
        elif r["kind"] == "fk":
            schema[r["table"]]["fks"].append(r)
    latest = max(version_of(p) for p in MIGRATIONS.glob("V*.sql"))
    return schema, latest


def problems(schema, desc):
    """설명이 빠졌거나, 없어진 것을 설명하는 항목."""
    out = []
    tables = desc["tables"]
    for t, info in schema.items():
        d = tables.get(t)
        if d is None:
            out.append(f"테이블 {t}: 설명이 없다")
            continue
        if not d.get("description", "").strip():
            out.append(f"테이블 {t}: description 이 비었다")
        if d.get("group") not in desc["groups"]:
            out.append(f"테이블 {t}: group 이 groups 목록에 없다")
        if d.get("grade") not in desc["grades"]:
            out.append(f"테이블 {t}: grade 가 grades 목록에 없다")
        for key in ("owner", "keep", "erase"):
            if not d.get(key, "").strip():
                out.append(f"테이블 {t}: {key} 가 비었다")
        columns = {c["column"] for c in info["columns"]}
        for c in info["columns"]:
            if not d.get("columns", {}).get(c["column"], "").strip():
                out.append(f"컬럼 {t}.{c['column']}: 설명이 없다")
        for c in d.get("columns", {}):
            if c not in columns:
                out.append(f"컬럼 {t}.{c}: 설명은 있는데 컬럼이 없다")
        for c, target in d.get("links", {}).items():
            ref_table, _, ref_column = target.partition(".")
            refs = {x["column"] for x in schema.get(ref_table, {}).get("columns", [])}
            if c not in columns or ref_column not in refs:
                out.append(f"links {t}.{c} → {target}: 없는 컬럼을 가리킨다")
    for t in tables:
        if t not in schema:
            out.append(f"테이블 {t}: 설명은 있는데 테이블이 없다")
    return out


def cell(text):
    return str(text).replace("|", "\\|").replace("\n", " ")


def render(schema, latest, desc):
    tables = desc["tables"]
    total = sum(len(i["columns"]) for i in schema.values())
    out = [
        "# 데이터 사전",
        "",
        "<!-- 손으로 고치지 않는다. 설명은 data-dictionary.json 에서 고치고 "
        "`python .github/scripts/data_dictionary.py` 로 다시 만든다. -->",
        "",
        f"`V{latest}` 까지 적용한 빈 MySQL 에서 뽑았습니다. 테이블 {len(schema)}개, 컬럼 {total}개입니다. "
        "설명은 [`data-dictionary.json`](data-dictionary.json) 이 정본이고, 설계 이유는 "
        "[데이터베이스 설계](05-database-design.md) 에 있습니다.",
        "",
        "## 관계도",
        "",
        "실선은 DB 의 외래 키, 점선은 외래 키 없이 값으로만 이어진 관계입니다.",
        "",
        "```mermaid",
        "erDiagram",
    ]
    for t in sorted(schema):
        fk_columns = set()
        for fk in schema[t]["fks"]:
            fk_columns.add(fk["column"])
            out.append(f"    {fk['ref_table']} ||--o{{ {t} : \"{fk['column']}\"")
        for c, target in sorted(tables.get(t, {}).get("links", {}).items()):
            if c not in fk_columns:
                out.append(f"    {target.partition('.')[0]} ||..o{{ {t} : \"{c}\"")
    out.append("```")

    out += ["", "## 등급과 보존", "",
            "등급의 뜻과 DB 밖의 복사본은 [데이터 분류](27-data-classification.md)에 있습니다.", "",
            "| 테이블 | 등급 | 책임지는 기능 | 보존 기간과 이유 | 지우는 작업 |", "|---|---|---|---|---|"]
    for t in sorted(schema):
        d = tables[t]
        out.append(f"| `{t}` | {cell(d['grade'])} | {cell(d['owner'])} | {cell(d['keep'])} | {cell(d['erase'])} |")

    for group in desc["groups"]:
        out += ["", f"## {group}"]
        for t in sorted(t for t in schema if tables.get(t, {}).get("group") == group):
            d, info = tables[t], schema[t]
            refs = {fk["column"]: f"{fk['ref_table']}.{fk['ref_column']}" for fk in info["fks"]}
            out += ["", f"### {t}", "", d["description"], "",
                    "| 컬럼 | 타입 | NULL | 기본값 | 키·참조 | 설명 |", "|---|---|---|---|---|---|"]
            for c in info["columns"]:
                name = c["column"]
                keys = [{"PRI": "PK", "UNI": "UNIQUE", "MUL": "인덱스"}.get(c["key"], "")]
                if name in refs:
                    keys.append(f"FK → {refs[name]}")
                elif name in d.get("links", {}):
                    keys.append(f"→ {d['links'][name]}")
                default = "" if c["default"] is None else f"`{c['default']}`"
                if "auto_increment" in c["extra"]:
                    default = "자동 증가"
                out.append(f"| `{name}` | {cell(c['type'])} | {'O' if c['nullable'] == 'YES' else ''} | "
                           f"{cell(default)} | {cell(', '.join(k for k in keys if k))} | "
                           f"{cell(d.get('columns', {}).get(name, ''))} |")
    return "\n".join(out) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true", help="문서를 고치지 않고 검사만 한다")
    ap.add_argument("--dump", action="store_true", help="구조를 JSON 으로 찍는다(설명 쓸 때 참고)")
    args = ap.parse_args()

    schema, latest = read_schema()
    if args.dump:
        print(json.dumps(schema, ensure_ascii=False))
        return 0
    desc = json.loads(DESCRIPTIONS.read_text(encoding="utf-8"))
    found = problems(schema, desc)
    for p in found:
        print(f"::error file=docs/data-dictionary.json::{p}")
    if found:
        print(f"{len(found)}건. docs/data-dictionary.json 을 고친 뒤 이 스크립트를 다시 돌린다.")
        return 1
    text = render(schema, latest, desc)
    if args.check:
        if not DOC.exists() or DOC.read_text(encoding="utf-8") != text:
            print("::error file=docs/data-dictionary.md::문서가 마이그레이션·설명과 다르다. "
                  "python .github/scripts/data_dictionary.py 로 다시 만든다.")
            return 1
        print("데이터 사전이 최신이다.")
        return 0
    DOC.write_text(text, encoding="utf-8", newline="\n")
    print(f"{DOC.relative_to(ROOT)}: 테이블 {len(schema)}개")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
