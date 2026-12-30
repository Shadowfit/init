#!/usr/bin/env python3
"""disk_forecast.py 가 쓰는 행당 바이트를 합성 데이터로 잰다(#1386). 빈 MySQL 컨테이너를 만들고 끝나면 지운다.

    python infra/ops-lab/disk-forecast/calibrate.py [--sessions 400] [--rows-per-session 100]

- 표는 Flyway 마이그레이션을 버전 순서로 그대로 적용해 만든다(인덱스·파티션 포함).
- 좌표는 samples/pose-json/user-frame.json 의 값만 흔든 것이다. 실제 사용자 좌표와 값 분포가 다르다.
- 넣는 모양은 앱과 같게 여러 행 INSERT 다. binlog 는 MySQL 8.4 기본(ROW)이다.
"""
import argparse
import json
import random
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
IMAGE = "mysql:8.4"
NAME = "shadowfit-disk-calibrate"
BATCH = 15


def docker(*args, stdin=None):
    return subprocess.run(["docker", *args], input=stdin, check=True, stdout=subprocess.PIPE, encoding="utf-8").stdout


def sql(text):
    return docker("exec", "-i", "-e", "MYSQL_PWD=calibrate", NAME, "mysql", "-uroot", "--default-character-set=utf8mb4",
                  "-N", "-B", "shadowfit", stdin=text).split("\n")[:-1]


def migrations():
    files = (ROOT / "backend/src/main/resources/db/migration").glob("V*__*.sql")
    return sorted(files, key=lambda p: [int(n) for n in p.name.split("__")[0][1:].split("_")])


def frame(base):
    return json.dumps([{**p, "x": round(p["x"] + random.uniform(-.05, .05), 6), "y": round(p["y"] + random.uniform(-.05, .05), 6),
                        "z": round(p["z"] + random.uniform(-.05, .05), 6)} for p in base], separators=(",", ":"))


def binlog_bytes():
    return sum(int(line.split("\t")[1]) for line in sql("SHOW BINARY LOGS;"))


def table_bytes(table):
    """(information_schema 의 데이터+인덱스, 파일 크기 합)"""
    sql(f"ANALYZE TABLE {table};")
    stats = int(sql("SET SESSION information_schema_stats_expiry=0;SELECT DATA_LENGTH+INDEX_LENGTH FROM information_schema.TABLES "
                    f"WHERE TABLE_SCHEMA='shadowfit' AND TABLE_NAME='{table}';")[0])
    sql(f"FLUSH TABLES {table} FOR EXPORT; UNLOCK TABLES;")
    out = docker("exec", NAME, "sh", "-c", f"du -cb /var/lib/mysql/shadowfit/{table}.ibd /var/lib/mysql/shadowfit/{table}#p#*.ibd 2>/dev/null | tail -1")
    return stats, int(out.split()[0])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sessions", type=int, default=400)
    ap.add_argument("--rows-per-session", type=int, default=100)
    a = ap.parse_args()
    random.seed(1386)
    base = json.loads((ROOT / "samples/pose-json/user-frame.json").read_text(encoding="utf-8"))

    subprocess.run(["docker", "rm", "-fv", NAME], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    docker("run", "-d", "--name", NAME, "-e", "MYSQL_ROOT_PASSWORD=calibrate", "-e", "MYSQL_DATABASE=shadowfit",
           "--tmpfs", "/var/lib/mysql:size=2g", IMAGE,
           "--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci",
           "--innodb-flush-log-at-trx-commit=0", "--sync-binlog=0")   # 크기에는 영향이 없고 넣는 시간만 줄인다
    try:
        for _ in range(90):   # 초기화용 임시 서버가 아니라 TCP 로 뜬 것을 기다린다
            if subprocess.run(["docker", "exec", "-e", "MYSQL_PWD=calibrate", NAME, "mysqladmin", "-uroot", "-h127.0.0.1", "ping"],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
                break
            time.sleep(2)
        for m in migrations():
            sql(m.read_text(encoding="utf-8"))

        start_log = binlog_bytes()
        out = []   # docker exec 는 한 번만 — 세션마다 띄우면 그 시간이 대부분이다
        for s in range(1, a.sessions + 1):
            for first in range(0, a.rows_per_session, BATCH):
                rows = ",".join(
                    f"({s},{i // 30 + 1},{i / 3:.3f},'{frame(base)}',87.50,95.25,'좋아요',NOW(),NULL,12.5,0)"
                    for i in range(first, min(first + BATCH, a.rows_per_session)))
                out.append("INSERT INTO pose_data (session_id,rep_number,timestamp_sec,joint_coordinates,sync_rate,"
                           f"smoothed_knee_angle,feedback_message,created_at,lead_leg,torso_tilt_deg,stagger_ratio) VALUES {rows};")
        sql("\n".join(out))
        rows = a.sessions * a.rows_per_session
        log = binlog_bytes() - start_log
        stats, files = table_bytes("pose_data")
        print(f"pose_data {rows:,}행: information_schema {stats / rows:,.0f} B/행 · 파일 {files / rows:,.0f} B/행 · binlog {log / rows:,.0f} B/행")
        print(f"좌표 JSON 문자열 평균 {len(frame(base)):,} B")
    finally:
        subprocess.run(["docker", "rm", "-fv", NAME], stdout=subprocess.DEVNULL, check=False)


if __name__ == "__main__":
    sys.exit(main())
