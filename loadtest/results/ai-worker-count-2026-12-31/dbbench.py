"""대상에서: 리포트가 세션의 프레임을 읽는 쿼리(PoseDataRepository.findFramesBySessionId)를 세션을 고르게 골라 실행한다.

dbbench.py <호스트> <비밀번호> <라벨>. 예열 4000회 뒤 8스레드로 60초.
"""
import json, random, sys, threading, time
import pymysql

host, pw, label = sys.argv[1:4]
SQL = ("SELECT id,timestamp_sec,sync_rate,rep_number,smoothed_knee_angle,lead_leg,torso_tilt_deg,stagger_ratio "
       "FROM pose_data WHERE session_id=%s AND created_at=%s ORDER BY rep_number, timestamp_sec")

def connect():
    return pymysql.connect(host=host, user="root", password=pw, database="shadowfit", autocommit=True)

c = connect().cursor()
c.execute("SELECT id, start_time FROM exercise_sessions WHERE reference_source='seeddb'")
sessions = c.fetchall()

def status():
    c.execute("SHOW GLOBAL STATUS WHERE Variable_name IN ('Innodb_buffer_pool_reads','Innodb_buffer_pool_read_requests')")
    return {k: int(v) for k, v in c.fetchall()}

def run(seed, until, count, lat):
    rng = random.Random(seed)
    cur = connect().cursor()
    i = 0
    while (count and i < count) or (until and time.time() < until):
        sid, st = rng.choice(sessions)
        t = time.perf_counter()
        cur.execute(SQL, (sid, st))
        rows = cur.fetchall()
        assert rows, sid
        lat.append((time.perf_counter() - t) * 1000)
        i += 1

def go(**kw):
    lat = []
    ts = [threading.Thread(target=run, args=(i, kw.get("until"), kw.get("count"), lat)) for i in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    return lat

go(count=500)
before = status(); t0 = time.time()
lat = go(until=time.time() + 60)
wall = time.time() - t0; after = status()
lat.sort()
c.execute("SELECT @@innodb_buffer_pool_size DIV 1048576, @@innodb_flush_method")
pool, flush = c.fetchone()
print("DB", json.dumps({"label": label, "pool_mib": pool, "flush": flush, "queries": len(lat), "qps": round(len(lat) / wall, 1),
    "p50": round(lat[len(lat) // 2], 2), "p95": round(lat[int(len(lat) * .95)], 2),
    "disk_reads": after["Innodb_buffer_pool_reads"] - before["Innodb_buffer_pool_reads"],
    "page_requests": after["Innodb_buffer_pool_read_requests"] - before["Innodb_buffer_pool_read_requests"]}))
