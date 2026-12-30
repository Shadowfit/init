"""E30 (#1451): 회원 활동 집계를 매번 계산 / 하루씩 쌓기 / 최근 3일 다시 / 결과만 저장으로 비교한다. 가짜 데이터, 로컬 MySQL 전용.

    python bench.py correctness | speed <회원 수>      (README 의 MySQL 이 13307 에 떠 있어야 한다)
"""
import random, statistics, warnings, sys, time, tracemalloc
from collections import defaultdict
from datetime import date, datetime, timedelta
import pymysql

warnings.simplefilter("ignore", DeprecationWarning)
DAY0 = date(2026, 7, 6)          # 월요일
DAYS = 26 * 7
TODAY = DAY0 + timedelta(days=DAYS)
DB = "lab30"
DONE = "status = 'COMPLETED' AND (total_reps > 0 OR avg_sync_rate IS NOT NULL)"   # SessionRepository.MEASURED_JPQL
DDL = """
CREATE TABLE users (id BIGINT PRIMARY KEY AUTO_INCREMENT, role VARCHAR(10) NOT NULL, created_at DATETIME NOT NULL);
CREATE TABLE exercise_sessions (id BIGINT PRIMARY KEY AUTO_INCREMENT, member_id BIGINT NOT NULL, exercise_id BIGINT NOT NULL DEFAULT 1,
  start_time DATETIME NOT NULL, end_time DATETIME NULL, status VARCHAR(20) NOT NULL, total_reps INT NULL, avg_sync_rate DECIMAL(5,2) NULL,
  pad VARCHAR(200) NOT NULL DEFAULT '', -- V1 의 인덱스 네 개
  KEY a (member_id, status, start_time), KEY b (member_id, exercise_id, status, start_time), KEY c (status, start_time), KEY d (start_time, member_id),
  FOREIGN KEY (member_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE roll_daily (member_id BIGINT NOT NULL, day DATE NOT NULL, done TINYINT NOT NULL, PRIMARY KEY (member_id, day), KEY (day),
  FOREIGN KEY (member_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE roll_recent LIKE roll_daily;
ALTER TABLE roll_recent ADD FOREIGN KEY (member_id) REFERENCES users(id) ON DELETE CASCADE;
CREATE TABLE week_result (week DATE PRIMARY KEY, joined INT, started INT, done INT, can_return INT, returned INT);
"""


def connect(db=DB):
    return pymysql.connect(host="127.0.0.1", port=13307, user="root", password="root", database=db, autocommit=True)


def reset():
    c = connect(None)
    with c.cursor() as q:
        q.execute(f"DROP DATABASE IF EXISTS {DB}")
        q.execute(f"CREATE DATABASE {DB}")
    c = connect()
    with c.cursor() as q:
        for s in DDL.split(";\n"):
            if s.strip():
                q.execute(s)
    return c


def weekly(q, source, today):
    """AdminActivationService.weekly(26) 과 같은 규칙. source 가 None 이면 세션에서 바로."""
    monday = today - timedelta(days=today.weekday())
    start = monday - timedelta(weeks=25)
    if source:
        q.execute(f"SELECT r.member_id, r.day, r.done FROM {source} r JOIN users u ON u.id = r.member_id WHERE u.created_at >= %s AND u.role = 'USER'", (start,))
    else:
        q.execute(f"SELECT s.member_id, CAST(s.start_time AS DATE) d, MAX({DONE.replace('status', 's.status')}) FROM exercise_sessions s "
                  "JOIN users u ON u.id = s.member_id WHERE u.created_at >= %s AND u.role = 'USER' GROUP BY s.member_id, d", (start,))
    rows = q.fetchall()
    days = defaultdict(list)
    for m, d, done in rows:
        days[m].append((d, done))
    q.execute("SELECT id, created_at FROM users WHERE created_at >= %s AND role = 'USER'", (start,))
    out = defaultdict(lambda: [0] * 5)
    for m, at in q.fetchall():
        c = out[at.date() - timedelta(days=at.weekday())]
        c[0] += 1
        own = sorted(days.get(m, ()))
        if not own:
            continue
        c[1] += 1
        first = next((d for d, done in own if done), None)
        if first is None:
            continue
        c[2] += 1
        last = first + timedelta(days=7)
        if last < today:
            c[3] += 1
            c[4] += any(first < d <= last for d, _ in own)
    return {k: tuple(v) for k, v in out.items()}, len(rows)


def fill(q, table, a, b):
    """[a, b) 를 다시 만든다."""
    q.execute(f"DELETE FROM {table} WHERE day >= %s AND day < %s", (a, b))
    q.execute(f"INSERT INTO {table} SELECT member_id, CAST(start_time AS DATE) d, MAX({DONE}) FROM exercise_sessions "
              "WHERE start_time >= %s AND start_time < %s GROUP BY member_id, d", (a, b))


def store(q, result):
    q.execute("DELETE FROM week_result")
    if result:
        q.executemany("INSERT INTO week_result VALUES (%s,%s,%s,%s,%s,%s)", [(k, *v) for k, v in result.items()])


def correctness(seed):
    """하루씩 돌리며 밤마다 쌓는다. 늦게 끝난 세션·나중에 온 결과·탈퇴를 섞고 마지막에 넷을 비교한다."""
    rnd = random.Random(seed)
    c = reset(); q = c.cursor()
    late = defaultdict(list)      # 날짜 → 그날 낮에 도착하는 것
    members, stats = [], defaultdict(int)
    for n in range(DAYS):
        day = DAY0 + timedelta(days=n)
        for sql, args in late.pop(day, ()):
            q.execute(sql, args)
        for _ in range(rnd.randint(2, 6)):
            q.execute("INSERT INTO users (role, created_at) VALUES ('USER', %s)", datetime.combine(day, datetime.min.time()) + timedelta(hours=rnd.randint(6, 20)))
            members.append([q.lastrowid, rnd.random()])
        for m, eager in members:
            if rnd.random() > 0.15 * eager:
                continue
            at = datetime.combine(day, datetime.min.time()) + timedelta(hours=rnd.randint(21, 23) if rnd.random() < .1 else rnd.randint(6, 20), minutes=rnd.randint(0, 59))
            p = rnd.random()
            # 자정을 넘겨 끝남 4%, 결과가 1~2일 뒤 옴 3%, 5~20일 뒤 옴 1%
            delay = 1 if p < .04 else rnd.randint(1, 2) if p < .07 else rnd.randint(5, 20) if p < .08 else 0
            ok = rnd.random() < .8
            q.execute("INSERT INTO exercise_sessions (member_id, start_time, status, total_reps) VALUES (%s,%s,%s,%s)",
                      (m, at, "IN_PROGRESS" if delay else "COMPLETED" if ok else "FAILED", None if delay or not ok else 10))
            if delay:
                stats["늦은 결과 3일 넘게" if delay > 2 else "늦은 결과 2일 안"] += 1
                late[day + timedelta(days=delay)].append(("UPDATE exercise_sessions SET status='COMPLETED', total_reps=10 WHERE id=%s", (q.lastrowid,)))
        if members and rnd.random() < .3:
            gone = members.pop(rnd.randrange(len(members)))
            q.execute("DELETE FROM users WHERE id = %s", gone[0]); stats["탈퇴"] += 1
        # 자정이 지난 뒤 도는 새벽 작업
        nxt = day + timedelta(days=1)
        fill(q, "roll_daily", day, nxt)
        fill(q, "roll_recent", nxt - timedelta(days=3), nxt)
        store(q, weekly(q, None, nxt)[0])
    # 새벽 작업 뒤 낮에 한 명 더 탈퇴
    q.execute("DELETE FROM users WHERE id = %s", members.pop()[0])
    truth = weekly(q, None, TODAY)[0]
    q.execute("SELECT * FROM week_result")
    stored = {r[0]: tuple(r[1:]) for r in q.fetchall()}
    q.execute("SELECT COUNT(*) FROM exercise_sessions"); total = q.fetchone()[0]

    def diff(x):
        return sum(x.get(k) != truth.get(k) for k in truth.keys() | x.keys()), sum(abs(a - b) for k in truth for a, b in zip(truth[k], x.get(k, (0,) * 5)))
    daily, recent = weekly(q, "roll_daily", TODAY)[0], weekly(q, "roll_recent", TODAY)[0]
    print(f"seed {seed}: 세션 {total}, {dict(stats)} | 틀린 주/전체, 어긋난 수 합 — 하루씩 {diff(daily)} · 최근 3일 {diff(recent)} · 결과 저장 {diff(stored)} (주 {len(truth)}개)", flush=True)


def timed(f):
    t = time.perf_counter(); r = f(); return (time.perf_counter() - t) * 1000, r


def speed(members, per=20):
    c = reset(); q = c.cursor()
    q.execute("SET SESSION cte_max_recursion_depth = 100000000")
    q.execute("INSERT INTO users (role, created_at) WITH RECURSIVE n AS (SELECT 1 i UNION ALL SELECT i+1 FROM n WHERE i < %s) "
              "SELECT 'USER', TIMESTAMP(%s) + INTERVAL FLOOR(RAND(1)*%s) MINUTE FROM n", (members, DAY0, DAYS * 1440))
    for k in range(per):     # 가입 뒤 무작위 날. 하루 두 번 하는 회원도 섞인다
        q.execute("INSERT INTO exercise_sessions (member_id, start_time, end_time, status, total_reps, avg_sync_rate, pad) "
                  "SELECT id, t, t + INTERVAL 10 MINUTE, IF(RAND(%s) < .8, 'COMPLETED', 'FAILED'), 10, 80, REPEAT('x', 150) FROM "
                  "(SELECT id, created_at + INTERVAL FLOOR(RAND(%s) * TIMESTAMPDIFF(MINUTE, created_at, TIMESTAMP(%s))) MINUTE t FROM users) u", (k + 100, k + 1, TODAY))
    q.execute("ANALYZE TABLE users, exercise_sessions"); q.fetchall()
    rebuild = timed(lambda: fill(q, "roll_daily", DAY0, TODAY))[0]
    q.execute("ANALYZE TABLE roll_daily"); q.fetchall()
    yesterday = TODAY - timedelta(days=1)
    one = [timed(lambda: fill(q, "roll_recent", yesterday, TODAY))[0] for _ in range(5)]
    three = [timed(lambda: fill(q, "roll_recent", TODAY - timedelta(days=3), TODAY))[0] for _ in range(5)]
    truth, rows = weekly(q, None, TODAY); store(q, truth)
    same = weekly(q, "roll_daily", TODAY)[0] == truth

    def read_result():
        q.execute("SELECT * FROM week_result"); return q.fetchall()
    kinds = {"매번": lambda: weekly(q, None, TODAY), "하루씩": lambda: weekly(q, "roll_daily", TODAY)}
    got = defaultdict(list)
    for f in kinds.values():
        f()
    for _ in range(3):
        for k in ("매번", "하루씩", "하루씩", "매번"):       # A-B-B-A × 3 = 각 6회
            got[k].append(timed(kinds[k])[0])
    got["결과 저장"] = [timed(read_result)[0] for _ in range(6)]
    tracemalloc.start(); weekly(q, None, TODAY); peak = tracemalloc.get_traced_memory()[1]; tracemalloc.stop()
    q.execute("SELECT table_name, ROUND((data_length+index_length)/1048576,1) FROM information_schema.tables WHERE table_schema=%s", (DB,))
    size = dict(q.fetchall())
    grouped = (f"SELECT COUNT(*), SUM(d) FROM (SELECT MAX({DONE.replace('status', 's.status')}) d FROM exercise_sessions s JOIN users u ON u.id = s.member_id "
               "WHERE u.role = 'USER' GROUP BY s.member_id, CAST(s.start_time AS DATE)) x")
    rolled = "SELECT COUNT(*), SUM(r.done) FROM roll_daily r JOIN users u ON u.id = r.member_id WHERE u.role = 'USER'"
    db = defaultdict(list)       # 줄을 옮기고 파이썬으로 세는 시간을 뺀 DB 시간
    for _ in range(3):
        for k, sql in (("매번", grouped), ("하루씩", rolled), ("하루씩", rolled), ("매번", grouped)):
            db[k].append(timed(lambda: (q.execute(sql), q.fetchall()))[0])
    show = lambda v: f"{statistics.median(v):.0f}ms ({min(v):.0f}~{max(v):.0f})"
    print(f"회원 {members:,} 세션 {members * per:,} 읽는 줄 {rows:,} | " + " · ".join(f"{k} {show(v)}" for k, v in got.items())
          + " | DB만 " + " · ".join(f"{k} {show(v)}" for k, v in db.items()) + f" | 하루치 {show(one)} · 3일치 {show(three)} · 전부 다시 {rebuild:.0f}ms | 집계 메모리 {peak / 1048576:.0f}MB(파이썬) | "
          f"크기 세션 {size['exercise_sessions']}MB, 쌓은 표 {size['roll_daily']}MB | 값 같음 {same}", flush=True)


if __name__ == "__main__":
    if sys.argv[1] == "correctness":
        for s in range(1, 6):
            correctness(s)
    else:
        for n in sys.argv[2:]:
            speed(int(n))
