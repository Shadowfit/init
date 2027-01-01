"""실제 요청이 낸 SQL 을 general_log 에서 뽑아 EXPLAIN ANALYZE 로 읽은 행과 시간을 본다 (#1568)."""
import json, re, statistics, subprocess, sys, time
from datetime import date, timedelta
sys.path.insert(0, ".github/scripts")
import api_latency as L
SIDE = "head"; N = 1_000_000; USERS = 200_000
def raw(sql):
    p = subprocess.run(["docker", "exec", "-i", "-e", "MYSQL_PWD=latency", "latency-mysql-head", "mysql", "-uroot", "-N", "-B", "--raw",
        "--default-character-set=utf8mb4", "shadowfit"], input=sql.encode(), capture_output=True)
    if p.returncode: raise SystemExit(p.stderr.decode()[-800:])
    return p.stdout.decode(errors="replace")
def step(name, sql):
    t = time.time(); raw(sql); print(f"  {name} {time.time()-t:.0f}s", flush=True)
api = L.Api(SIDE, 18080); heavy = L.signup(api); today = date.today()
raw(L.seed_sql(heavy, today))
base = int(raw("SELECT MAX(id) FROM users")); top = int(raw("SELECT MAX(id) FROM exercise_sessions"))
SEQ = "(SELECT a.d+10*b.d+100*c.d+1000*e.d+10000*f.d+100000*g.d n FROM dg a,dg b,dg c,dg e,dg f,dg g)"
step("회원", f"CREATE TABLE dg(d INT); INSERT INTO dg VALUES(0),(1),(2),(3),(4),(5),(6),(7),(8),(9);"
     f"INSERT INTO users(id,email,password,username,onboarding_completed,preferred_url,weight,height,created_at) SELECT {base}+1+n,CONCAT('b',n,'@example.com'),'x',CONCAT('bulk',n),1,'u',70,175,NOW()-INTERVAL MOD(n*7919,31536000) SECOND FROM {SEQ} s WHERE n<{USERS};")
# 상태는 완료 90 · 실패 8 · 취소 2. 진행 중은 타임아웃 스케줄러가 바꾸므로 넣지 않는다.
step("세션", f"INSERT INTO exercise_sessions(id,member_id,exercise_id,start_time,end_time,last_active_at,total_reps,avg_sync_rate,max_sync_rate,min_sync_rate,calories_burned,target_reps_per_set,target_sets,status)"
     f" SELECT {top}+1+n,{base}+1+FLOOR(r1*{USERS}),1+FLOOR(r2*3),t,t+INTERVAL 12 MINUTE,t+INTERVAL 12 MINUTE,10+FLOOR(r2*40),60+FLOOR(r3*40),99,50,45,10,3,CASE WHEN r4<0.9 THEN 'COMPLETED' WHEN r4<0.98 THEN 'FAILED' ELSE 'CANCELLED' END"
     f" FROM (SELECT n,RAND(1) r1,RAND(2) r2,RAND(3) r3,RAND(4) r4,NOW()-INTERVAL (1+FLOOR(RAND(5)*31536000)) SECOND t FROM {SEQ} q) s;")
ids = raw(f"SELECT id FROM exercise_sessions WHERE member_id={heavy} ORDER BY start_time DESC LIMIT 200").split()
step("좌표", f"INSERT INTO pose_data(session_id,timestamp_sec,joint_coordinates,sync_rate,rep_number,created_at) SELECT s.id,q.n/5,JSON_ARRAY(JSON_OBJECT('index',0,'x',0.5)),80,1+FLOOR(q.n/15),s.start_time FROM exercise_sessions s JOIN {SEQ} q ON q.n<300 WHERE s.id IN ({','.join(ids)});")
step("통계", "ANALYZE TABLE users,exercise_sessions,pose_data; UPDATE users SET role='ADMIN' WHERE id=%d;" % heavy)
api.conn.close(); api.login()
sid, deep = ids[0], N // 20 * 8 // 10
d = lambda n: (today - timedelta(days=n)).isoformat()
S = "/admin/sessions?size=20&page="
paths = {
 "세션 목록 1쪽": S + "0", "세션 목록 뒤쪽": S + str(deep), "세션 목록 · 완료": S + "0&status=COMPLETED", "세션 목록 · 완료 뒤쪽": S + str(deep) + "&status=COMPLETED",
 "세션 목록 · 실패": S + "0&status=FAILED", "세션 목록 · 기간 30일": S + f"0&startedFrom={d(30)}&startedTo={d(0)}", "세션 목록 · 종목": S + "0&exerciseId=2",
 "세션 목록 · 실패+기간": S + f"0&status=FAILED&startedFrom={d(30)}&startedTo={d(0)}", "세션 목록 · 검색": S + "0&keyword=bulk1234", "세션 목록 · 점수순": S + "0&sort=AVG_SYNC_RATE",
 "회원 목록 1쪽": "/admin/members?size=20&page=0", "회원 목록 뒤쪽": "/admin/members?size=20&page=8000", "회원 상세": f"/admin/members/{heavy}",
 "대시보드 요약": "/admin/stats/overview", "대시보드 날짜별 90일": "/admin/stats/daily?days=90", "대시보드 활성화 26주": "/admin/stats/activation?weeks=26",
 "대시보드 운동 단계 30일": "/admin/stats/exercise-funnel?days=30", "대시보드 커뮤니티": "/admin/stats/community", "전달 요약 7일": "/admin/sessions/delivery?days=7",
 "운동 시간표": f"/admin/sessions/{sid}/timeline", "앱 · 세션 리포트": f"/reports/session/{sid}", "앱 · 주간 리포트": "/reports/weekly-report"}
old = L.Api(SIDE, 18081)
for k, v in vars(api).items():
    if k not in ("conn", "port", "base"): setattr(old, k, v)
def key(name, body):
    d = json.loads(body) if isinstance(body, (bytes, str)) else body
    if "쪽" in name or name.startswith("세션 목록"): return [d["totalElements"], [(i.get("startTime"), i.get("avgSyncRate") if "점수" in name else None) for i in d["content"]]] if name.startswith("세션") else d
    return d
print("\n### 전후 비교 (중앙값 ms, 전 → 후, 7회 번갈아)")
for name, p in paths.items():
    if not name.startswith("세션 목록"): continue
    a, b = [], []
    x, y = old.call("GET", p)[1], api.call("GET", p)[1]
    for _ in range(7): a.append(old.call("GET", p)[0]); b.append(api.call("GET", p)[0])
    print(f"| {name} | {statistics.median(a):.1f} | {statistics.median(b):.1f} | 결과 {'같음' if key(name, x) == key(name, y) else '다름'} |", flush=True)
SKIP = re.compile(r"outbox_events|shedlock|daily_job|general_log", re.I)
rows = []; plans = []
for name, p in [(n, q) for n, q in paths.items() if n.startswith('세션 목록')]:
    try:
        api.call("GET", p); api.call("GET", p)
        ms = statistics.median(api.call("GET", p)[0] for _ in range(5))
        raw("SET GLOBAL log_output='TABLE'; TRUNCATE mysql.general_log; SET GLOBAL general_log=ON;")
        body = api.call("GET", p)[1]
    except SystemExit as e:
        print("건너뜀", name, str(e)[:200]); api.conn.close(); continue
    finally: raw("SET GLOBAL general_log=OFF;")
    sqls = [s for s in raw("SELECT REPLACE(REPLACE(CONVERT(argument USING utf8mb4),'\\n',' '),'\\t',' ') FROM mysql.general_log WHERE command_type IN ('Query','Execute')").splitlines() if re.match(r"\s*select ", s, re.I) and " from " in s.lower() and not SKIP.search(s)]
    print(f"\n### {name}: 요청 {ms:.1f}ms, SELECT {len(sqls)}개")
    for q in sqls:
        t = raw("EXPLAIN ANALYZE " + q.rstrip("; "))
        t = raw("EXPLAIN ANALYZE " + q.rstrip("; "))
        read = sum(round(float(r) * int(l)) for r, l in re.findall(r"(?:scan|lookup|search|search for|scan for)[^\n]*?\(actual time=[^)]*?rows=([\d.e+]+) loops=(\d+)\)", t))
        m = re.search(r"actual time=[\d.e+-]+\.\.([\d.e+-]+)", t); took = float(m.group(1)) if m else 0
        if took >= 2 or read >= 2000:
            print(f"- {took:.1f}ms, 읽은 행 {read}: {q[:1400]}"); print("```\n" + re.sub(r"\(cost=[^)]*\) ?", "", t)[:1800] + "```", flush=True)
if ids:
    print("\n### 탈퇴 좌표 삭제\n" + raw(f"EXPLAIN DELETE FROM pose_data WHERE session_id IN ({','.join(ids[:50])})"))
print("버퍼풀", raw("SELECT @@innodb_buffer_pool_size, @@version"), raw("SELECT table_name,ROUND(data_length/1048576),ROUND(index_length/1048576) FROM information_schema.tables WHERE table_schema='shadowfit' AND table_name IN('users','exercise_sessions','pose_data')"))
