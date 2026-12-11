#!/usr/bin/env python3
"""PR 에 들어온 Flyway 마이그레이션(V*.sql)에서 위험한 문장을 찾는다 (decisions/automation-and-data-pipeline-candidates.md §4-7).

두 종류로 나눈다.

  오류(막는다) — 이미 main 에 있는 마이그레이션 파일을 고치거나 지웠다.
      Flyway 는 적용한 파일의 체크섬을 기억한다. 고치면 운영 배포의 `migrate` 가 «checksum mismatch» 로 멈춘다.
      바꿀 것이 있으면 새 V 번호로 쓴다.

  경고(막지 않는다) — 운영에서 오래 잠기거나, 배포 중 옛 코드와 새 스키마가 같이 도는 몇 분 동안 깨질 수 있는 문장.
      판단은 사람이 한다. 의도한 것이면 그 문장 바로 위나 같은 줄에 `-- migration-check: ok <이유>` 를 적으면 조용해진다
      (이유가 PR 리뷰와 기록에 남게 하려는 것이다).

경고 규칙
  big-table-alter   큰 테이블(BIG_TABLES)에 ALTER 인데 ALGORITHM 을 적지 않았다. MySQL 이 COPY 를 고르면 표 전체를 다시 쓰는
                    동안 쓰기가 막힌다 — pose_data PARTITION BY 가 1,000만 행에서 96분이었다(online-ddl-vs-blocking-alter.md).
                    INSTANT/INPLACE 를 적어 두면 MySQL 이 그렇게 못 할 때 바로 실패해서 몰래 COPY 로 가지 않는다.
  algorithm-copy    ALGORITHM=COPY 를 직접 적었다 — 표 전체 재작성.
  partition-by      PARTITION BY 로 파티션을 다시 짠다 — INPLACE 가 안 되고(errno 1845) 항상 전체 재작성.
  modify-column     MODIFY/CHANGE COLUMN — 타입·길이가 바뀌면 대개 전체 재작성이고, 줄이면 데이터가 잘린다.
  drop              DROP COLUMN/TABLE/INDEX, TRUNCATE — 배포 중 옛 코드가 아직 그 열·표를 쓴다. 지우는 것은 «안 쓰게 한
                    배포» 다음 마이그레이션에서 (expand → contract).
  rename            RENAME COLUMN/TABLE — 옛 코드가 옛 이름을 찾는다. drop 과 같은 이유.
  not-null-no-default  ADD COLUMN … NOT NULL 에 DEFAULT 가 없다 — 옛 코드의 INSERT 가 그 열을 몰라 실패한다.
  delete-all        WHERE 없는 DELETE/UPDATE — 표 전체를 바꾼다.

한계: 문장을 정규식으로 본다. SQL 을 파싱하지 않으므로 문자열 안의 `;` 같은 드문 모양은 틀리게 나눌 수 있다. 표 크기는 고정 목록이다.

사용법
  python .github/scripts/migration_risk_check.py --base origin/main   # PR: base 와 비교해 새로 들어온/고친 파일만
  python .github/scripts/migration_risk_check.py --all                # 모든 파일에 경고 규칙만(확인용)
종료 코드: 0 = 오류 없음(경고는 있어도 0) · 1 = 오류
"""
import argparse
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = "backend/src/main/resources/db/migration"

# 사용에 비례해 커지는 표 — 프레임·rep·세션마다 행이 는다. pose_data 는 로컬 실측 375만~1,000만 행까지 다뤘다.
BIG_TABLES = {
    "pose_data",
    "exercise_sessions",
    "exercise_session_sets",
    "session_feedback_logs",
    "outbox_events",
}

SUPPRESS = re.compile(r"--\s*migration-check:\s*ok\b", re.I)
ANNOTATE = os.environ.get("GITHUB_ACTIONS") == "true"


def statements(text: str):
    """(시작 줄, 문장, 억제 여부)를 낸다. 주석은 지우되 줄 수는 지킨다.
    억제 주석은 ① 문장이 걸친 줄 안에 있거나 ② 문장 바로 윗줄이 주석뿐인 줄일 때 그 문장에 붙는다 —
    `DELETE …; -- migration-check: ok` 가 다음 줄의 문장까지 조용히 하면 안 된다."""
    lines = text.split("\n")
    suppressed_lines = {i + 1 for i, l in enumerate(lines) if SUPPRESS.search(l)}
    # 블록 주석·줄 주석을 같은 길이의 공백으로 바꿔 줄 번호를 지킨다.
    clean = re.sub(r"/\*.*?\*/", lambda m: re.sub(r"[^\n]", " ", m.group(0)), text, flags=re.S)
    clean = re.sub(r"--[^\n]*", lambda m: " " * len(m.group(0)), clean)
    code_lines = {i + 1 for i, l in enumerate(clean.split("\n")) if l.strip()}
    pos = 0
    for part in clean.split(";"):
        body = part.strip()
        if body:
            lead = len(part) - len(part.lstrip())
            start = clean.count("\n", 0, pos + lead) + 1
            end = start + body.count("\n")
            quiet = (any(n in suppressed_lines for n in range(start, end + 1))
                     or (start - 1 in suppressed_lines and start - 1 not in code_lines))
            yield start, re.sub(r"\s+", " ", body), quiet
        pos += len(part) + 1


def risks(sql: str):
    """한 문장의 경고 (규칙, 설명) 목록."""
    s = sql.upper()
    out = []
    m = re.match(r"ALTER TABLE\s+`?(\w+)`?", sql, re.I)
    table = m.group(1).lower() if m else None
    if table:
        if re.search(r"\bALGORITHM\s*=?\s*COPY\b", s):
            out.append(("algorithm-copy", f"{table}: ALGORITHM=COPY — 표 전체를 다시 쓰는 동안 쓰기가 막힌다"))
        elif table in BIG_TABLES and not re.search(r"\bALGORITHM\b", s):
            out.append(("big-table-alter", f"큰 테이블 {table} 에 ALGORITHM 없는 ALTER — MySQL 이 COPY 를 고르면 오래 잠긴다. "
                                           "ALGORITHM=INSTANT 또는 INPLACE, LOCK=NONE 을 적어 COPY 로 몰래 가지 않게 할 것"))
        if re.search(r"\bPARTITION\s+BY\b", s):
            out.append(("partition-by", f"{table}: PARTITION BY — 항상 전체 재작성(pose_data 1,000만 행에서 96분)"))
        if re.search(r"\b(MODIFY|CHANGE)\s+(COLUMN\s+)?`?\w", s):
            out.append(("modify-column", f"{table}: MODIFY/CHANGE COLUMN — 타입이 바뀌면 전체 재작성, 줄이면 데이터가 잘린다"))
        # `DROP x` 마다 본다 — 한 ALTER 에 DROP INDEX 와 DROP COLUMN 이 같이 있어도 열 삭제를 놓치지 않게.
        not_column = {"INDEX", "KEY", "FOREIGN", "PRIMARY", "CONSTRAINT", "CHECK", "PARTITION", "DEFAULT"}
        if any(d.group(1) == "COLUMN" or d.group(1) not in not_column for d in re.finditer(r"\bDROP\s+`?(\w+)", s)):
            out.append(("drop", f"{table}: DROP COLUMN — 배포 중 옛 코드가 아직 그 열을 쓴다. 안 쓰게 한 배포 다음에 지울 것"))
        if re.search(r"\bRENAME\s+(COLUMN|TO|AS)\b", s) or re.match(r"ALTER TABLE\s+`?\w+`?\s+RENAME\b", s):
            out.append(("rename", f"{table}: RENAME — 옛 코드가 옛 이름을 찾는다"))
        for col in re.finditer(r"\bADD\s+(?:COLUMN\s+)?`?(\w+)`?\s+([^,]*)", sql, re.I):
            name, rest = col.group(1), col.group(2).upper()
            if name.upper() in {"INDEX", "KEY", "UNIQUE", "CONSTRAINT", "PRIMARY", "FOREIGN", "PARTITION", "FULLTEXT", "SPATIAL", "CHECK"}:
                continue
            if re.search(r"\bNOT\s+NULL\b", rest) and not re.search(r"\bDEFAULT\b|\bAUTO_INCREMENT\b|\bGENERATED\b|\bAS\s*\(", rest):
                out.append(("not-null-no-default", f"{table}.{name}: NOT NULL 인데 DEFAULT 가 없다 — 옛 코드의 INSERT 가 실패한다"))
    if re.match(r"DROP\s+TABLE\b", s):
        out.append(("drop", "DROP TABLE — 배포 중 옛 코드가 아직 그 표를 쓴다"))
    if re.match(r"TRUNCATE\b", s):
        out.append(("drop", "TRUNCATE — 표 전체 삭제"))
    if re.match(r"RENAME\s+TABLE\b", s):
        out.append(("rename", "RENAME TABLE — 옛 코드가 옛 이름을 찾는다"))
    if re.match(r"(DELETE\s+FROM|UPDATE)\b", s) and not re.search(r"\bWHERE\b", s):
        out.append(("delete-all", "WHERE 없는 DELETE/UPDATE — 표 전체를 바꾼다"))
    return out


def check_file(path: Path):
    """(줄, 규칙, 설명, 억제 여부) 목록."""
    found = []
    for line, sql, quiet in statements(path.read_text(encoding="utf-8")):
        for rule, msg in risks(sql):
            found.append((line, rule, msg, quiet))
    return found


def changed(base: str):
    """base 이후 마이그레이션 폴더의 (상태, 경로). A=추가, M/D/R=기존 파일 변경."""
    out = subprocess.run(["git", "diff", "--name-status", "--find-renames", f"{base}...HEAD", "--", MIGRATIONS],
                         cwd=ROOT, capture_output=True, text=True, check=True).stdout
    for line in out.splitlines():
        parts = line.split("\t")
        yield parts[0][0], parts[-1], parts[1]


def note(kind: str, path: str, line: int, msg: str):
    if ANNOTATE:
        print(f"::{kind} file={path},line={line}::{msg}")
    else:
        print(f"  {'오류' if kind == 'error' else '경고'}  {path}:{line}  {msg}")


def main() -> int:
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--base", help="비교할 기준(예: origin/main)")
    g.add_argument("--all", action="store_true", help="모든 마이그레이션에 경고 규칙만 돌린다")
    a = ap.parse_args()

    errors, warnings, quiet_n = 0, 0, 0
    if a.all:
        targets = sorted((ROOT / MIGRATIONS).glob("V*.sql"))
    else:
        targets = []
        for status, path, old in changed(a.base):
            if status == "A":
                targets.append(ROOT / path)
            else:
                # 기존 파일을 고치거나 지우거나 옮겼다 — Flyway 체크섬·버전이 어긋난다.
                errors += 1
                what = {"M": "고쳤다", "D": "지웠다", "R": "이름을 바꿨다"}.get(status, status)
                note("error", old, 1, f"이미 있는 마이그레이션을 {what} — 운영 Flyway 가 checksum mismatch 로 멈춘다. 새 V 번호로 쓸 것")

    for p in targets:
        rel = p.relative_to(ROOT).as_posix()
        for line, rule, msg, quiet in check_file(p):
            if quiet:
                quiet_n += 1
                continue
            warnings += 1
            note("warning", rel, line, f"[{rule}] {msg}")

    print(f"마이그레이션 {len(targets)}개 검사 — 오류 {errors}, 경고 {warnings}, 사유 적고 넘긴 것 {quiet_n}")
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write(f"### 마이그레이션 위험 검사 (§4-7)\n\n검사 {len(targets)}개 · 오류 {errors} · 경고 {warnings} · 사유 적고 넘긴 것 {quiet_n}\n\n"
                    "경고는 막지 않는다. 의도한 것이면 문장 위에 `-- migration-check: ok <이유>`.\n")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
