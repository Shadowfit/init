#!/usr/bin/env python3
"""옛 코드가 새 스키마 위에서도 도는지 볼 준비를 한다(§1-15). rollback-compat.yml 이 부른다.

배포가 실패하면 deploy.sh 는 백엔드 **이미지만** 직전 것으로 되돌리고 DB 스키마는 그대로 둔다. 그래서 새 마이그레이션이
적용된 DB 위에서 옛 코드가 돌아야 롤백이 된다. 말로 확인하지 않고, main 코드의 실 MySQL 시험을 PR 의 마이그레이션 위에서 돌린다.

    rollback_compat.py --base-dir <main 체크아웃> --head-dir <PR 체크아웃>

1. main 체크아웃의 마이그레이션 폴더를 PR 것으로 바꾼다(코드·시험은 main 그대로).
2. MySqlContainerSupport 를 상속한 시험 이름을 `--tests 이름` 으로 출력한다. 그 시험들은 Flyway 로 스키마를 만들고
   Hibernate 가 엔티티와 대조(ddl-auto: validate)하므로, 열을 지우거나 이름을 바꾸면 여기서 걸린다.

일부러 되돌릴 수 없는 마이그레이션이면 새 파일에 `-- rollback-check: ok <이유>` 를 적는다 — 그때는 아무것도 출력하지 않고
이유를 알린다. 이유가 없으면 인정하지 않는다.
"""
import argparse
import re
import shutil
import sys
from pathlib import Path

MIGRATIONS = Path("backend/src/main/resources/db/migration")
TESTS = Path("backend/src/test/java")
WAIVER = re.compile(r"--\s*rollback-check:\s*ok[ \t]+(\S.*)")


def new_files(base: Path, head: Path):
    old = {p.name for p in (base / MIGRATIONS).glob("*.sql")}
    return [p for p in sorted((head / MIGRATIONS).glob("*.sql")) if p.name not in old]


def waivers(files):
    return [(f.name, m.group(1).strip()) for f in files if (m := WAIVER.search(f.read_text(encoding="utf-8")))]


def mysql_tests(base: Path):
    return sorted(p.stem for p in (base / TESTS).rglob("*.java")
                  if re.search(r"class\s+\w+\s+extends\s+MySqlContainerSupport", p.read_text(encoding="utf-8")))


def main():
    for s in (sys.stdout, sys.stderr):
        if hasattr(s, "reconfigure"):
            s.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--base-dir", type=Path, required=True)
    ap.add_argument("--head-dir", type=Path, required=True)
    a = ap.parse_args()

    added = new_files(a.base_dir, a.head_dir)
    if not added:
        print("새 마이그레이션이 없다 — 돌릴 것이 없다", file=sys.stderr)
        return 0
    ok = waivers(added)
    if ok:
        for name, why in ok:
            print(f"::warning title=롤백 호환 검사 건너뜀::{name}: {why}", file=sys.stderr)
        return 0
    tests = mysql_tests(a.base_dir)
    if not tests:
        print("::error::main 에서 MySqlContainerSupport 시험을 하나도 못 찾았다 — 이름이 바뀌었으면 이 스크립트를 고칠 것", file=sys.stderr)
        return 1
    shutil.rmtree(a.base_dir / MIGRATIONS)
    shutil.copytree(a.head_dir / MIGRATIONS, a.base_dir / MIGRATIONS)
    print(f"새 마이그레이션 {[f.name for f in added]} 위에서 main 의 시험 {len(tests)}개 클래스를 돌린다", file=sys.stderr)
    print(" ".join(f"--tests {t}" for t in tests))
    return 0


if __name__ == "__main__":
    sys.exit(main())
