"""마이그레이션이 중간에 실패했을 때 무엇이 남고 어떻게 되돌리나 (#1219). CI 전용, 운영에 돌리지 않는다.

  python3 infra/ops-lab/e1-migration-fail/run.py <백엔드 app.jar>

SQL 3개짜리 V9001 을 jar 에 넣는다: users 에 열 추가 / 표 만들기 / users 에 열 추가. 1·2·3번째가 실패하는 판과 고친 판을 만든다.
판마다: 실패한 배포 → 직전 버전으로 롤백 → (그사이 가입 한 건) → 고친 버전 재배포 → 손으로 정리 또는 백업 복원 → 다시 재배포.
마지막 스키마를 처음부터 고친 판을 적용한 것(대조군)과 비교한다. 끝으로 DDL 이 도는 중에 앱을 죽인다.
"""
import difflib, json, os, re, shutil, subprocess, sys, tempfile, time, urllib.request, zipfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[3]; JAR = Path(sys.argv[1]).resolve(); W = Path(tempfile.mkdtemp()); C = "migfail-mysql"; PORT, MG, DB = 8080, 9090, 3307
GOOD = ["ALTER TABLE users ADD COLUMN lab_a INT NULL", "CREATE TABLE lab_t (id BIGINT PRIMARY KEY)", "ALTER TABLE users ADD COLUMN lab_b INT NULL"]
UNDO = {1: "", 2: "ALTER TABLE users DROP COLUMN lab_a;", 3: "ALTER TABLE users DROP COLUMN lab_a; DROP TABLE lab_t;"}

def run(*a, **k): return subprocess.run(a, text=True, capture_output=True, **k)
def sql(q, db="shadowfit"):
    r = run("docker", "exec", "-i", "-e", "MYSQL_PWD=lab", C, "mysql", "-uroot", "-N", "-B", db, input=q); assert r.returncode == 0, r.stderr
    return [l.split("\t") for l in r.stdout.splitlines()]
def jar(name, stmts):
    p = W / f"{name}.jar"; shutil.copy(JAR, p)
    with zipfile.ZipFile(p, "a") as z: z.writestr("BOOT-INF/classes/db/migration/V9001__lab.sql", ";\n".join(stmts) + ";\n")
    return p
def boot(path, until=None):
    env = {**os.environ, "DB_HOST": "127.0.0.1", "DB_PORT": str(DB), "DB_USERNAME": "root", "DB_PASSWORD": "lab", "FLYWAY_USERNAME": "root", "FLYWAY_PASSWORD": "lab",
           "JWT_SECRET": "lab-only-secret-lab-only-secret-lab-only-secret-lab-only-00000000", "JWT_EXPIRATION_TIME": "7200", "INTERNAL_API_TOKEN": "lab", "AUTH_RATE_LIMIT_ENABLED": "false",
           "SERVER_PORT": str(PORT), "MANAGEMENT_SERVER_PORT": str(MG), "FEED_PHOTO_DIR": str(W / "p"), "REFERENCE_VIDEO_DIR": str(W / "v")}
    log = W / f"app-{time.time_ns()}.log"; t = time.time()
    p = subprocess.Popen(["java", "-Xmx1g", "-Duser.timezone=Asia/Seoul", "-jar", str(path)], env=env, stdout=open(log, "w"), stderr=subprocess.STDOUT)
    while time.time() - t < 150:
        if p.poll() is not None: return p, False, time.time() - t, log.read_text(errors="replace")
        if until and until(): return p, None, time.time() - t, ""
        try: urllib.request.urlopen(f"http://127.0.0.1:{MG}/actuator/health", timeout=2); return p, True, time.time() - t, log.read_text(errors="replace")
        except Exception: time.sleep(.5)
    p.kill(); p.wait(); return p, False, 150, log.read_text(errors="replace")
def stop(p): p.terminate(); p.wait()
def why(log):
    for pat in (r"Schema .* contains a failed migration[^\n]*", r"Duplicate column[^\n]*|Table '[^']*' already exists[^\n]*|Table '[^']*' doesn't exist[^\n]*", r"Validate failed[^\n]*", r"APPLICATION FAILED[^\n]*"):
        m = re.search(pat, log)
        if m: return m.group(0)[:110]
    return log[-200:].replace("\n", " ")
def tail_has_sql(log): return "no_such_table" in "\n".join(log.splitlines()[-40:])
def signup(name):
    b = json.dumps({"username": name, "email": f"{name}@t.t", "password": "Passw0rd!", "sex": "MALE", "birthDate": "2000-01-01"}).encode()
    try: return urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{PORT}/member/signup", b, {"Content-Type": "application/json"}), timeout=15).status
    except urllib.error.HTTPError as e: return f"{e.code} {e.read()[:120]}"
def members(): return int(sql("SELECT COUNT(*) FROM users")[0][0])
def history(): return [f"V{v} success={s}" for v, s in sql("SELECT version,success FROM flyway_schema_history WHERE version='9001'")] or ["기록 없음"]
def schema():
    o = run("docker", "exec", "-e", "MYSQL_PWD=lab", C, "mysqldump", "-uroot", "--no-data", "--skip-comments", "shadowfit").stdout
    return re.sub(r" AUTO_INCREMENT=\d+", "", o)
def reset():
    sql("DROP DATABASE shadowfit; CREATE DATABASE shadowfit CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci", "mysql")
    r = subprocess.run(["docker", "exec", "-i", "-e", "MYSQL_PWD=lab", C, "mysql", "-uroot", "shadowfit"], stdin=open(W / "base.sql"), capture_output=True); assert r.returncode == 0, r.stderr
def leftovers(base):
    return [l[1:].strip()[:60] for l in difflib.unified_diff(base.splitlines(), schema().splitlines(), lineterm="", n=0) if l[:1] in "+-" and l[:3] not in ("+++", "---") and "lab_" in l]

image = re.search(r"mysql:8[^ ]*@sha256:[0-9a-f]*", (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")).group(0)
run("docker", "rm", "-fv", C); r = run("docker", "run", "-d", "--name", C, "-e", "MYSQL_ROOT_PASSWORD=lab", "-e", "MYSQL_DATABASE=shadowfit", "-e", "TZ=Asia/Seoul", "-p", f"127.0.0.1:{DB}:3306", image,
    "--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci", "--innodb-buffer-pool-size=1G"); assert r.returncode == 0, r.stderr
for _ in range(90):
    if run("docker", "exec", "-e", "MYSQL_PWD=lab", C, "mysqladmin", "ping", "-h127.0.0.1", "-uroot", "--silent").returncode == 0: break
    time.sleep(1)
bad = {i: jar(f"bad{i}", GOOD[:i - 1] + [f"ALTER TABLE no_such_table ADD COLUMN x INT"] + GOOD[i:]) for i in (1, 2, 3)}; good = jar("good", GOOD)

p, ok, s, log = boot(JAR); assert ok, log[-3000:]
assert signup("before") in (200, 201); stop(p); base_schema = schema()
with open(W / "base.sql", "w") as f: subprocess.run(["docker", "exec", "-e", "MYSQL_PWD=lab", C, "mysqldump", "-uroot", "--single-transaction", "shadowfit"], stdout=f, check=True)
reset(); p, ok, s, log = boot(good); assert ok, log[-3000:]; stop(p); want = schema(); assert "lab_t" in want
print(f"대조군(처음부터 고친 판): 기동 {s:.0f}초, 새 스키마 확인")

print("\n| 실패한 문장 | 남은 것 | 실패 기록 | 마지막 40줄에 원인 SQL (첫 기동 / 재시작) | 직전 버전 기동 | 롤백 뒤 가입 | 고친 판을 그냥 재배포 | 복구 방법 | 복구 시간 | 그 뒤 재배포 | 대조군과 스키마 | 롤백 뒤 가입한 회원 |\n|" + "---|" * 12, flush=True)
for i, how in ((1, "손"), (2, "손"), (3, "손"), (2, "flyway repair"), (2, "백업"), (3, "백업"), (3, "백업+표 지우기")):
    reset(); bdir = W / f"b{time.time_ns()}"
    env = {**os.environ, "MYSQL_CONTAINER": C, "BACKUP_DIR": str(bdir), "BACKUP_S3_URI": ""}
    r = run("bash", str(ROOT / "scripts/backup/mysql-backup.sh"), env=env); assert r.returncode == 0, r.stdout + r.stderr
    _, ok, _, l1 = boot(bad[i]); assert ok is False
    _, ok, _, l2 = boot(bad[i]); assert ok is False
    left, hist = leftovers(base_schema), history()
    p, old_ok, _, lo = boot(JAR); su = signup("after") if old_ok else "-"
    if old_ok: stop(p)
    p, re_ok, _, lr = boot(good); redeploy = "뜸" if re_ok else why(lr)
    if re_ok: stop(p)
    t = time.time(); note = ""
    if how == "손": sql(UNDO[i] + "DELETE FROM flyway_schema_history WHERE version='9001' AND success=0")
    elif how == "flyway repair":
        sql(UNDO[i]); m = W / "mig"; m.mkdir(exist_ok=True)
        with zipfile.ZipFile(good) as z:
            for n in z.namelist():
                if re.search(r"db/migration/V[^/]*\.sql$", n): (m / n.split("/")[-1]).write_bytes(z.read(n))
        r = run("docker", "run", "--rm", "--network", f"container:{C}", "-v", f"{m}:/flyway/sql", "flyway/flyway:latest", "-url=jdbc:mysql://127.0.0.1:3306/shadowfit?allowPublicKeyRetrieval=true&useSSL=false", "-user=root", "-password=lab", "repair")
        note = " ✔" if r.returncode == 0 else " 실패: " + (r.stdout + r.stderr)[-160:].replace("\n", " ")
    else:
        if "표" in how: sql("DROP TABLE lab_t")
        r = run("bash", str(ROOT / "scripts/backup/mysql-restore.sh"), str(next(bdir.glob("*.sql.gz"))), "--into", "shadowfit", "--force", env=env)
        note = "" if r.returncode == 0 else " 복원 실패: " + (r.stdout + r.stderr)[-200:].replace("\n", " ")
    took = time.time() - t
    p, fin, s, lf = boot(good)
    if fin: stop(p)
    same = "같음" if fin and schema() == want else "다름"
    if fin and same == "다름": print("\n".join(list(difflib.unified_diff(want.splitlines(), schema().splitlines(), lineterm="", n=0))[:12]), file=sys.stderr)
    kept = "있음" if sql("SELECT COUNT(*) FROM users WHERE email='after@t.t'")[0][0] == "1" else "없음"
    print(f"| {i}번째 | {'<br>'.join(left) or '없음'} | {' '.join(hist)} | {'있음' if tail_has_sql(l1) else '없음'} / {'있음' if tail_has_sql(l2) else '없음'} | {'뜸' if old_ok else why(lo)} | {su} | {redeploy} | {how}{note} | {took:.1f}초 | {'뜸 %.0f초' % s if fin else why(lf)} | {same} | {kept} |", flush=True)

print("\n### DDL 이 도는 중에 앱이 죽으면", flush=True)
reset()
sql("SET SESSION cte_max_recursion_depth=1000001; CREATE TABLE seq (n INT PRIMARY KEY); INSERT INTO seq WITH RECURSIVE s(n) AS (SELECT 0 UNION ALL SELECT n+1 FROM s WHERE n<399999) SELECT n FROM s;"
    "INSERT INTO pose_data (session_id,rep_number,timestamp_sec,joint_coordinates,sync_rate,smoothed_knee_angle,created_at) SELECT 900000+n DIV 100, n MOD 100 DIV 10+1, n MOD 100, JSON_OBJECT('pad',REPEAT('x',800)),80,90,TIMESTAMP('2026-06-01')+INTERVAL (n MOD 150) DAY FROM seq; DROP TABLE seq")
slow = jar("slow", ["ALTER TABLE pose_data ADD COLUMN lab_c INT NULL, ALGORITHM=COPY"])
running = lambda: bool(sql("SELECT 1 FROM information_schema.processlist WHERE info LIKE 'ALTER TABLE pose_data%'"))
has = lambda: sql("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='shadowfit' AND table_name='pose_data' AND column_name='lab_c'")[0][0] == "1"
p, st, s, log = boot(slow, until=running); assert st is None, log[-2000:]
time.sleep(1); p.kill(); p.wait(); t = time.time(); print("앱을 죽인 직후 — DDL 도는 중:", running(), "/ 기록:", history(), flush=True)
p, ok, s, log = boot(slow); print(f"바로 재시작: {'뜸' if ok else why(log)} ({s:.0f}초 걸림)", flush=True)
if ok: stop(p)
while running(): time.sleep(.5)
print(f"DDL 은 앱이 죽은 뒤 {time.time() - t:.0f}초 안에 끝남. 열이 생겼나: {has()} / 기록: {history()}")
p, ok, s, log = boot(JAR); print("직전 버전 기동:", "뜸" if ok else why(log))
if ok: stop(p)
p, ok, s, log = boot(slow); print("같은 판 재배포:", "뜸" if ok else why(log), "/ 기록:", history())
if ok: stop(p)
else:
    sql("ALTER TABLE pose_data DROP COLUMN lab_c; DELETE FROM flyway_schema_history WHERE version='9001' AND success=0")
    p, ok, s, log = boot(slow); print("열과 실패 기록을 지우고 재배포:", "뜸" if ok else why(log), "/ 기록:", history())
    if ok: stop(p)
run("docker", "rm", "-fv", C)
