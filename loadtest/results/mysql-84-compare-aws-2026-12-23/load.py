"""판 하나의 부하. 계획·결과 대조 → 읽기(리포트 경로) → 쓰기(앱의 배치 저장) 순서."""
import argparse, hashlib, json, random, threading, time
import pymysql
p = argparse.ArgumentParser(); p.add_argument("--tag"); p.add_argument("--secs", type=int); p.add_argument("--warm", type=int)
a = p.parse_args()
def con(): return pymysql.connect(host="127.0.0.1", user="root", password="rigonly", database="shadowfit", charset="utf8mb4", autocommit=False,
    init_command="SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED")
main = con(); c = main.cursor()
def q(s): c.execute(s); return c.fetchall()
def status(): return {k: int(v) for k, v in q("SHOW GLOBAL STATUS") if str(v).isdigit()}
SESS = q("SELECT id,start_time FROM rig_sess ORDER BY id"); JSONV = q("SELECT joint_coordinates FROM _pose_template LIMIT 1")[0][0]
INS = ("INSERT INTO pose_data (session_id,rep_number,timestamp_sec,joint_coordinates,sync_rate,smoothed_knee_angle,feedback_message,created_at) VALUES "
       + ",".join(["(%s,%s,%s,%s,75,90,'',%s)"] * 6) + " ON DUPLICATE KEY UPDATE session_id=session_id")
FR = "SELECT id,rep_number,timestamp_sec,sync_rate,smoothed_knee_angle,feedback_message FROM pose_data WHERE session_id=%s AND created_at=%s ORDER BY timestamp_sec"
RP = "SELECT rep_number,AVG(sync_rate),MIN(timestamp_sec),MAX(timestamp_sec) FROM pose_data WHERE session_id=%s AND created_at=%s AND rep_number>0 GROUP BY rep_number ORDER BY rep_number"
def write(k, rng, cn, cu, n):
    s = SESS[rng.randrange(len(SESS))]; v = []
    for i in range(6): v += [s[0], 1000 + n, 1000 + k * 50000 + n + i / 10, JSONV, s[1]]
    cu.execute(INS, v); cu.execute("UPDATE exercise_sessions SET last_active_at=NOW() WHERE id=%s", (s[0],)); cn.commit()
def read(k, rng, cn, cu, n):
    # 회차 요약만 쓴다: 프레임 조회(FR)는 750행을 돌려줘 파이썬 해석이 먼저 막힌다(예행에서 확인). 읽는 행은 둘 다 750 이다
    s = SESS[rng.randrange(len(SESS))]; cu.execute(RP, s); cu.fetchall(); cn.commit()
def phase(fn, workers):
    lat, errs = [], []; t0 = time.perf_counter() + a.warm; end = t0 + a.secs
    def run(k):
        try:
            cn = con(); cu = cn.cursor(); rng = random.Random(1000 + k); n = 0
            while (t := time.perf_counter()) < end:
                fn(k, rng, cn, cu, n); n += 1
                if t >= t0: lat.append((time.perf_counter() - t) * 1000)
        except Exception as e: errs.append(repr(e)[:300])
    th = [threading.Thread(target=run, args=(k,)) for k in range(workers)]
    [t.start() for t in th]; time.sleep(a.warm); s0 = status(); m0 = time.perf_counter()
    time.sleep(a.secs); s1 = status(); dt = time.perf_counter() - m0; [t.join() for t in th]
    lat.sort(); pc = lambda x: round(lat[min(len(lat) - 1, int(len(lat) * x))], 2) if lat else None
    keys = ["Innodb_data_read", "Innodb_data_written", "Innodb_data_fsyncs", "Innodb_os_log_fsyncs", "Innodb_buffer_pool_reads", "Innodb_buffer_pool_pages_flushed", "Innodb_buffer_pool_wait_free", "Innodb_row_lock_waits"]
    return dict(tps=round(len(lat) / a.secs, 1), p50=pc(.5), p95=pc(.95), p99=pc(.99), errs=errs, per_sec={x: round((s1[x] - s0[x]) / dt, 1) for x in keys if x in s1})
mid = q("SELECT MIN(member_id) FROM exercise_sessions")[0][0] + 77; S = SESS[len(SESS) // 2]; ids = ",".join(str(mid + i) for i in range(20)); M = "(total_reps>0 OR avg_sync_rate IS NOT NULL)"
W6 = "start_time>='2026-06-01' AND start_time<'2026-07-01'"
Q = {
 "frames": FR % (S[0], "'%s'" % S[1]), "rep_summary": RP % (S[0], "'%s'" % S[1]),
 "max_rep": f"SELECT COALESCE(MAX(rep_number),0) FROM pose_data WHERE session_id={S[0]} AND created_at='{S[1]}'",
 "active_session": f"SELECT id,start_time FROM exercise_sessions WHERE member_id={mid} AND status='IN_PROGRESS' ORDER BY start_time DESC LIMIT 1",
 "prev_same_exercise": f"SELECT id,start_time FROM exercise_sessions WHERE member_id={mid} AND exercise_id=(SELECT MIN(id) FROM exercises) AND status='COMPLETED' ORDER BY start_time DESC LIMIT 5",
 "month_range": f"SELECT start_time FROM exercise_sessions WHERE member_id={mid} AND {W6} ORDER BY id",
 "active_dates": f"SELECT DISTINCT CAST(start_time AS date) d FROM exercise_sessions WHERE member_id={mid} AND status='COMPLETED' AND start_time<'2026-12-01' AND {M} ORDER BY d",
 "timeout_candidates": "SELECT s.id,s.start_time,e.name FROM exercise_sessions s JOIN exercises e ON e.id=s.exercise_id WHERE s.status='IN_PROGRESS' ORDER BY s.id",
 "admin_count": f"SELECT COUNT(*) FROM exercise_sessions WHERE {W6}",
 "admin_by_status": "SELECT status,COUNT(*) FROM exercise_sessions GROUP BY status ORDER BY status",
 "admin_avg": f"SELECT AVG(avg_sync_rate) FROM exercise_sessions WHERE status='COMPLETED' AND {W6}",
 "admin_dau": f"SELECT COUNT(DISTINCT member_id) FROM exercise_sessions WHERE {W6}",
 "group_by_day": f"SELECT CAST(start_time AS date) d,COUNT(DISTINCT member_id) FROM exercise_sessions WHERE member_id IN ({ids}) AND status='COMPLETED' AND {W6} AND {M} GROUP BY d ORDER BY d",
 "streak_lateral": f"SELECT m.member_id,s.start_time FROM (SELECT id member_id FROM users WHERE id IN ({ids})) m JOIN LATERAL (SELECT start_time FROM exercise_sessions WHERE member_id=m.member_id AND status='COMPLETED' AND start_time<'2026-12-01' AND {M} ORDER BY start_time DESC LIMIT 30) s ORDER BY m.member_id,s.start_time DESC",
}
def plans():
    out = {}
    for name, s in Q.items():
        c.execute("EXPLAIN " + s); cols = [d[0] for d in c.description]
        plan = [{k: r[cols.index(k)] for k in ("table", "partitions", "type", "key", "key_len", "rows", "Extra")} for r in c.fetchall()]
        ts = []
        for _ in range(6): t = time.perf_counter(); rows = q(s); ts.append((time.perf_counter() - t) * 1000)
        q("FLUSH LOCAL STATUS"); q(s); h = {k: int(v) for k, v in q("SHOW SESSION STATUS LIKE 'Handler_read%'") if int(v)}
        out[name] = dict(plan=plan, ms=round(sorted(ts[1:])[2], 3), handler=h, n=len(rows), md5=hashlib.md5(repr(rows).encode()).hexdigest())
    return out
# 계획·결과 대조는 데이터가 바뀌기 전(시드 상태)에 한다
r = dict(tag=a.tag, version=q("SELECT VERSION()")[0][0]); r["plans"] = plans(); main.commit()
r["read"] = phase(read, 8); main.commit(); r["write"] = phase(write, 16)
json.dump(r, open(f"/out/{a.tag}.json", "w"), ensure_ascii=False, indent=1, default=str)
print(a.tag, "read", r["read"]["tps"], r["read"]["p95"], "write", r["write"]["tps"], r["write"]["p95"], "errs", len(r["read"]["errs"]) + len(r["write"]["errs"]), (r["read"]["errs"] + r["write"]["errs"])[:1], flush=True)
