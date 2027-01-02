"""탈퇴한 회원의 좌표를 지우는 동안 다른 회원의 좌표 저장이 얼마나 늦어지나 (#1361).

  sudo -E python3 measure.py <탈퇴 회원의 세션 수> <판 수>        (리눅스·cgroup v2, pip install pymysql)

- MySQL 은 운영과 같은 이미지·버퍼풀(1G)·기본값(ROW binlog, 커밋마다 디스크 기록)이고 CPU 2개다.
- 디스크는 측정하는 동안만 gp3 기본값(125MB/s, 3000 IOPS)으로 묶는다.
- 세션 하나는 10분 × 초당 3행 = 1,800행이다.
- 저장: 20행 INSERT + 세션 시각 UPDATE. 초당 20번을 정해진 시각에 보내고, 그 시각부터 끝날 때까지를 잰다.
  일반 = 이미 좌표가 있는 세션. 이웃 = 탈퇴 회원의 마지막 세션 바로 다음 번호로 방금 시작한 세션.
"""
import glob, json, os, random, re, subprocess, sys, threading, time
from pathlib import Path
import pymysql

SESSIONS, ROUNDS = int(sys.argv[1]), int(sys.argv[2])
ROOT = Path(__file__).resolve().parents[3]
IMAGE = re.search(r"image: (mysql:\S+)", (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")).group(1)
NAME, ROWS = "purge-impact", 1800
ARMS = ["없음", "지금", "세션마다", "500행씩"]
sh = lambda *a: subprocess.run(a, check=True, capture_output=True, text=True).stdout.strip()

def connect(**kw):
    return pymysql.connect(host="127.0.0.1", port=13361, user="root", password="x", database="shadowfit", charset="utf8mb4", autocommit=True, **kw)

def start():
    sh("docker", "run", "-d", "--name", NAME, "--cpus=2", "-p", "13361:3306", "-e", "MYSQL_ROOT_PASSWORD=x", "-e", "MYSQL_DATABASE=shadowfit",
       "-e", "TZ=Asia/Seoul", IMAGE, "--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci", "--innodb-buffer-pool-size=1G")
    for _ in range(90):
        try: connect().close(); break
        except Exception: time.sleep(1)
    files = sorted((ROOT / "backend/src/main/resources/db/migration").glob("V*__*.sql"), key=lambda p: int(p.name.split("__")[0][1:]))
    for f in files:
        subprocess.run(["docker", "exec", "-i", "-e", "MYSQL_PWD=x", NAME, "mysql", "-uroot", "--default-character-set=utf8mb4", "shadowfit"],
                       input=f.read_text(encoding="utf-8"), text=True, check=True, capture_output=True)

def throttle(on):
    cg = glob.glob(f"/sys/fs/cgroup/system.slice/docker-{sh('docker', 'inspect', '-f', '{{.Id}}', NAME)}.scope/io.max")[0]
    part = sh("findmnt", "-no", "SOURCE", "-T", sh("docker", "info", "-f", "{{.DockerRootDir}}"))
    disk = sh("lsblk", "-no", "PKNAME", part).split("\n")[0] or os.path.basename(part)
    dev = Path(f"/sys/class/block/{disk}/dev").read_text().strip()
    lim = "rbps=125000000 wbps=125000000 riops=3000 wiops=3000" if on else "rbps=max wbps=max riops=max wiops=max"
    Path(cg).write_text(f"{dev} {lim}\n")
    return Path(cg).read_text().strip()

base = json.loads((ROOT / "samples/pose-json/user-frame.json").read_text(encoding="utf-8"))
def frame():
    j = lambda v: round(v + random.uniform(-.05, .05), 6)
    return json.dumps([{**p, "x": j(p["x"]), "y": j(p["y"]), "z": j(p["z"])} for p in base], separators=(",", ":"))

COLS = "(session_id,rep_number,timestamp_sec,joint_coordinates,sync_rate,smoothed_knee_angle,feedback_message,created_at,lead_leg,torso_tilt_deg,stagger_ratio)"
SAVE = f"INSERT INTO pose_data {COLS} VALUES (%s,%s,%s,%s,80,90,NULL,%s,NULL,0,NULL) ON DUPLICATE KEY UPDATE session_id = session_id"
VICTIM, NOW = 1_000_000, "2027-01-20 20:00:00"
ids = [VICTIM + i * 1000 for i in range(SESSIONS)]
OTHERS = [ids[-1] + 500 + i for i in range(20)]

def seed_once(c):
    c.execute("SET sql_mode='', foreign_key_checks=0")
    for s in OTHERS: c.execute("INSERT INTO exercise_sessions(id, member_id) VALUES(%s,%s)", (s, s))
    c.execute("CREATE TABLE seed_rows(n INT PRIMARY KEY, j JSON)")
    c.executemany("INSERT INTO seed_rows VALUES(%s,%s)", [(n, frame()) for n in range(ROWS)])

def seed_victim(c):
    """앞의 절반은 지난달, 뒤의 절반은 이번 달에 한 운동이다. 세션 사이마다 다른 회원의 행이 있다."""
    c.execute("SET sql_log_bin=0")
    c.execute("TRUNCATE pose_data")
    for i, s in enumerate(ids):
        day = f"2026-12-{1 + i % 28:02d} 20:00:00" if i < SESSIONS // 2 else f"2027-01-{1 + i % 19:02d} 20:00:00"
        c.execute(f"INSERT INTO pose_data {COLS} SELECT %s, n DIV 12, n/3, j, 80, 90, NULL, %s, NULL, 0, NULL FROM seed_rows", (s, day))
        c.execute(SAVE, (s + 500, 1, 0, frame(), day))
    for s in OTHERS: c.execute(SAVE, (s, 1, 0, frame(), NOW))
    c.execute("SET sql_log_bin=1")

def settle(c):
    c.execute("SET GLOBAL innodb_max_dirty_pages_pct=0")
    for _ in range(120):
        c.execute("SELECT COUNT FROM information_schema.INNODB_METRICS WHERE NAME='trx_rseg_history_len'"); h = c.fetchone()[0]
        c.execute("SHOW GLOBAL STATUS LIKE 'Innodb_buffer_pool_pages_dirty'"); d = int(c.fetchone()[1])
        if h < 100 and d < 200: break
        time.sleep(.5)
    c.execute("SET GLOBAL innodb_max_dirty_pages_pct=90")
    c.execute("FLUSH BINARY LOGS"); c.execute("SHOW BINARY LOGS"); c.execute("PURGE BINARY LOGS TO %s", (c.fetchall()[-1][0],))

def saver(k, period, t0, stop, out, neighbor):
    con = connect(); c = con.cursor(); c.execute("SET SESSION transaction_isolation='READ-COMMITTED'")
    frames = [frame() for _ in range(40)]; i = 0
    while True:
        due = t0 + (i + k / 5) * period
        if due > stop[0]: return
        time.sleep(max(0, due - time.time()))
        sid = ids[-1] + 1 + i if neighbor else OTHERS[(k * 5 + i) % 20]
        try:
            con.begin()
            c.executemany(SAVE, [(sid, 1, round(1 + i * 7 + r / 3 + k / 100, 3), random.choice(frames), NOW) for r in range(20)])
            c.execute("UPDATE exercise_sessions SET last_active_at=NOW() WHERE id=%s", (OTHERS[i % 20] if neighbor else sid,))
            con.commit(); ok = True
        except pymysql.err.MySQLError as e:
            con.rollback(); ok = str(e.args[0])
        out.append((due, time.time() - due, ok)); i += 1

def purge(arm):
    con = connect(read_timeout=600); c = con.cursor(); n = 0
    if arm == "지금":
        con.begin(); n = c.execute(f"DELETE FROM pose_data WHERE session_id IN ({','.join(map(str, ids))})"); con.commit(); return n
    c.execute("SET SESSION transaction_isolation='READ-COMMITTED'")
    for s in ids:
        while True:
            got = c.execute("DELETE FROM pose_data WHERE session_id=%s" + (" LIMIT 500" if arm == "500행씩" else ""), (s,)); n += got
            if arm == "세션마다" or got < 500: break
    return n

def trial(c, arm):
    seed_victim(c); settle(c); throttle(True); time.sleep(2)
    t0 = time.time() + .2; stop = [t0 + 9999]; normal, neigh = [], []
    ts = [threading.Thread(target=saver, args=(k, .25, t0, stop, normal, False)) for k in range(5)] + [threading.Thread(target=saver, args=(0, .25, t0, stop, neigh, True))]
    for t in ts: t.start()
    time.sleep(3); a = time.time(); n = 0
    if arm == "없음": time.sleep(12)
    else: n = purge(arm)
    b = time.time(); time.sleep(5); stop[0] = time.time()
    for t in ts: t.join()
    throttle(False)
    assert arm == "없음" or n == SESSIONS * ROWS, n
    # 삭제를 시작한 때부터 끝나고 2초 뒤까지 보낸 저장만 본다
    pick = lambda xs: [(l, ok) for d, l, ok in xs if a - .3 <= d <= b + 2]
    return b - a, pick(normal), pick(neigh)

def main():
    start(); c = connect().cursor(); seed_once(c); print("디스크 한도:", throttle(True)); throttle(False)
    c.execute("SELECT @@transaction_isolation, @@innodb_redo_log_capacity, @@binlog_format, @@sync_binlog, @@innodb_flush_log_at_trx_commit"); print("설정:", c.fetchone())
    res = {a: [] for a in ARMS}
    for r in range(ROUNDS):
        for arm in (ARMS if r % 2 == 0 else ARMS[::-1]):
            d, n, g = trial(c, arm); res[arm].append((d, n, g))
            print(f"  {r + 1}판 {arm}: 삭제 {d:.1f}s 일반 최대 {max(x[0] for x in n) * 1000:.0f}ms 이웃 최대 {max(x[0] for x in g) * 1000:.0f}ms", flush=True)
    def st(xs):
        v = sorted(x[0] * 1000 for x in xs); q = lambda p: v[min(len(v) - 1, int(len(v) * p))]
        return f"{q(.5):.0f} | {q(.95):.0f} | {q(.99):.0f} | {v[-1]:.0f} | {sum(x[1] is not True for x in xs)}/{len(xs)}"
    med = lambda v: sorted(v)[len(v) // 2]
    print(f"\n### 세션 {SESSIONS}개 ({SESSIONS * ROWS:,}행), {ROUNDS}판\n\n| 방식 | 삭제 시간(중앙값, 초) | 일반 p50 | p95 | p99 | 최대 ms | 실패 | 이웃 p50 | p95 | p99 | 최대 ms | 실패 |\n|---|---|---|---|---|---|---|---|---|---|---|---|")
    for a in ARMS:
        print(f"| {a} | {med([x[0] for x in res[a]]):.1f} | {st([y for x in res[a] for y in x[1]])} | {st([y for x in res[a] for y in x[2]])} |")

if __name__ == "__main__":
    try: main()
    finally: subprocess.run(["docker", "rm", "-f", "-v", NAME], capture_output=True)
