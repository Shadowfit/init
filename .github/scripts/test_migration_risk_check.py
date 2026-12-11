#!/usr/bin/env python3
"""migration_risk_check.py 시험 — 표준 라이브러리만.  python .github/scripts/test_migration_risk_check.py

1. 규칙마다 걸려야 하는 문장과 걸리면 안 되는 문장(한쪽만 보면 규칙이 너무 넓거나 좁아도 통과한다).
2. 주석 속 문장은 안 보고, 줄 번호는 주석을 지운 뒤에도 원래 줄이다. `-- migration-check: ok` 는 그 문장만 조용히 한다.
3. 임시 git 저장소에서: 새 파일은 경고만(종료 0), 기존 파일을 고치면 오류(종료 1).
"""
import importlib.util
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("mrc", HERE / "migration_risk_check.py")
mrc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mrc)

passed, failed = 0, 0


def check(cond, label):
    global passed, failed
    if cond:
        passed += 1
        print(f"  ✓ {label}")
    else:
        failed += 1
        print(f"  ✗ {label}")


def rules(sql):
    return {r for r, _ in mrc.risks(" ".join(sql.split()))}


print("1. 규칙")
HIT = {
    "ALTER TABLE pose_data ADD COLUMN x INT NULL": "big-table-alter",
    "ALTER TABLE `exercise_sessions` ADD INDEX ix_a (a)": "big-table-alter",
    "ALTER TABLE goals ADD COLUMN x INT NULL, ALGORITHM=COPY": "algorithm-copy",
    "ALTER TABLE pose_data PARTITION BY RANGE (TO_DAYS(created_at)) (PARTITION p VALUES LESS THAN MAXVALUE)": "partition-by",
    "ALTER TABLE goals MODIFY COLUMN target INT NOT NULL": "modify-column",
    "ALTER TABLE goals CHANGE old_name new_name INT": "modify-column",
    "ALTER TABLE goals DROP COLUMN memo": "drop",
    "ALTER TABLE goals DROP INDEX ix_a, DROP memo": "drop",
    "DROP TABLE reports": "drop",
    "TRUNCATE TABLE reports": "drop",
    "ALTER TABLE goals RENAME COLUMN a TO b": "rename",
    "RENAME TABLE reports TO session_reports": "rename",
    "ALTER TABLE goals ADD COLUMN code CHAR(8) NOT NULL": "not-null-no-default",
    "DELETE FROM refresh_token": "delete-all",
    "UPDATE exercises SET a = 1": "delete-all",
}
for sql, rule in HIT.items():
    check(rule in rules(sql), f"{rule}: {sql[:60]}")

MISS = {
    "ALTER TABLE pose_data ADD COLUMN x INT NULL, ALGORITHM=INSTANT": "big-table-alter",
    "ALTER TABLE pose_data ADD INDEX ix_a (a), ALGORITHM=INPLACE, LOCK=NONE": "big-table-alter",
    "ALTER TABLE goals ADD COLUMN x INT NULL": "big-table-alter",   # 작은 표
    "ALTER TABLE goals DROP INDEX ix_a": "drop",
    "ALTER TABLE goals DROP FOREIGN KEY fk_a": "drop",
    "ALTER TABLE goals ALTER COLUMN a DROP DEFAULT": "drop",
    "ALTER TABLE goals ADD COLUMN flag BOOLEAN NOT NULL DEFAULT FALSE": "not-null-no-default",
    "ALTER TABLE goals ADD COLUMN id2 BIGINT NOT NULL AUTO_INCREMENT": "not-null-no-default",
    "ALTER TABLE goals ADD UNIQUE KEY uk_a (a)": "not-null-no-default",
    "ALTER TABLE goals ADD CONSTRAINT fk_a FOREIGN KEY (a) REFERENCES users(id)": "not-null-no-default",
    "DELETE FROM refresh_token WHERE expires_at < NOW()": "delete-all",
    "UPDATE exercises SET a = 1 WHERE id = 2": "delete-all",
    "CREATE TABLE t (id BIGINT NOT NULL, PRIMARY KEY (id))": "not-null-no-default",
}
for sql, rule in MISS.items():
    check(rule not in rules(sql), f"아님 {rule}: {sql[:60]}")

print("2. 문장 나누기·주석·억제")
text = """-- DROP TABLE users;
/* 여러 줄
   ALTER TABLE pose_data DROP COLUMN a; */
ALTER TABLE goals
    DROP COLUMN memo;

-- migration-check: ok 옛 코드가 이 열을 안 쓴 지 두 배포 지났다
ALTER TABLE goals DROP COLUMN old;
DELETE FROM refresh_token; -- migration-check: ok 전원 재로그인 감수
DROP TABLE reports;
"""
with tempfile.TemporaryDirectory() as d:
    p = Path(d) / "V99__t.sql"
    p.write_text(text, encoding="utf-8")
    found = mrc.check_file(p)
loud = [(line, rule) for line, rule, _, quiet in found if not quiet]
quiet = [(line, rule) for line, rule, _, q in found if q]
check(loud == [(4, "drop"), (10, "drop")], f"주석 속 문장은 안 보고, 줄은 원래 줄(4·10): {loud}")
check(quiet == [(8, "drop"), (9, "delete-all")], f"억제는 윗줄·같은 줄 문장만(8·9): {quiet}")

print("3. git 비교 — 새 파일은 경고, 기존 파일 수정은 오류")
with tempfile.TemporaryDirectory() as d:
    root = Path(d)
    mig = root / mrc.MIGRATIONS
    mig.mkdir(parents=True)
    env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
    env.pop("GITHUB_ACTIONS", None)
    env.pop("GITHUB_STEP_SUMMARY", None)

    def git(*a):
        subprocess.run(["git", *a], cwd=root, check=True, capture_output=True, env=env)

    def run():
        # 스크립트를 임시 저장소의 .github/scripts 로 복사해 ROOT 가 그 저장소가 되게 한다.
        dst = root / ".github" / "scripts"
        dst.mkdir(parents=True, exist_ok=True)
        (dst / "migration_risk_check.py").write_text((HERE / "migration_risk_check.py").read_text(encoding="utf-8"), encoding="utf-8")
        return subprocess.run([sys.executable, str(dst / "migration_risk_check.py"), "--base", "base"],
                              cwd=root, capture_output=True, text=True, encoding="utf-8", env={**env, "PYTHONIOENCODING": "utf-8"})

    git("init", "-q", "-b", "main")
    (mig / "V1__a.sql").write_text("CREATE TABLE goals (id BIGINT);\n", encoding="utf-8")
    git("add", "-A"); git("commit", "-qm", "base"); git("tag", "base")

    (mig / "V2__b.sql").write_text("ALTER TABLE goals DROP COLUMN memo;\n", encoding="utf-8")
    git("add", "-A"); git("commit", "-qm", "new")
    r = run()
    check(r.returncode == 0 and "경고" in r.stdout and "V2__b.sql:1" in r.stdout, f"새 파일 → 경고, 종료 0 (rc={r.returncode})")
    check("V1__a.sql" not in r.stdout, "바뀌지 않은 옛 파일은 안 본다")

    (mig / "V1__a.sql").write_text("CREATE TABLE goals (id BIGINT, x INT);\n", encoding="utf-8")
    git("add", "-A"); git("commit", "-qm", "edit old")
    r = run()
    check(r.returncode == 1 and "V1__a.sql" in r.stdout and "checksum" in r.stdout, f"기존 파일 수정 → 오류, 종료 1 (rc={r.returncode})")

print()
print(f"통과 {passed}" + (f", 실패 {failed}" if failed else ""))
sys.exit(1 if failed else 0)
