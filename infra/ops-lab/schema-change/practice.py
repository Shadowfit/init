"""스키마 변경 절차(docs/28)의 나머지 단계 연습 (#1384): 배포에 싣는 길, 조건부 마이그레이션, KILL QUERY, pt-osc 중단·완료·되돌리기, 백업 복원.

  python3 infra/ops-lab/schema-change/practice.py <백엔드 app.jar> [행 수(백만, 기본 2)]
빈 MySQL 컨테이너 하나를 만들어 쓰고 끝나면 지운다. 로컬·CI 전용 — 운영에 돌리지 않는다. Docker 와 Java 21 이 필요하다.
"""
import difflib, glob, itertools, os, re, shutil, subprocess as sp, sys, tempfile, threading, time, urllib.error, urllib.request, zipfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[3]; JAR = Path(sys.argv[1]).resolve(); M = int(sys.argv[2]) if len(sys.argv) > 2 else 2
W = Path(tempfile.mkdtemp()); C, NET, DB = f"schema-practice-{os.getpid()}", f"schema-practice-{os.getpid()}", 3317
def run(*a, **k): return sp.run(a, text=True, encoding="utf-8", capture_output=True, **k)
def raw(q): return run("docker", "exec", "-i", "-e", "MYSQL_PWD=lab", C, "mysql", "-h127.0.0.1", "-uroot", "-N", "-B", "shadowfit", input=q)
def sql(q):
    r = raw(q); assert r.returncode == 0, r.stderr
    return [l.split("\t") for l in r.stdout.splitlines()]
def one(q): return sql(q)[0][0]
def say(s): print("\n## " + s, flush=True)
def out(s): print("- " + s, flush=True)
def ddl(): return re.sub(r" AUTO_INCREMENT=\d+", "", sql("SHOW CREATE TABLE pose_data")[0][1]).replace("\\n", "\n")
def jar(name, files):
    p = W / f"{name}.jar"; shutil.copy(JAR, p)
    with zipfile.ZipFile(p, "a") as z:
        for f, s in files.items(): z.writestr(f"BOOT-INF/classes/db/migration/{f}", s)
    return p
def boot(path):
    """띄워 보고 바로 내린다 → (떴나, 걸린 초, 로그)"""
    env = {**os.environ, "DB_HOST": "127.0.0.1", "DB_PORT": str(DB), "DB_USERNAME": "root", "DB_PASSWORD": "lab", "FLYWAY_USERNAME": "root", "FLYWAY_PASSWORD": "lab", "JWT_SECRET": "x" * 64, "JWT_EXPIRATION_TIME": "7200",
           "INTERNAL_API_TOKEN": "lab", "HEALTH_DATA_KEY": "A" * 43 + "=", "SERVER_PORT": "18088", "MANAGEMENT_SERVER_PORT": "19099", "FEED_PHOTO_DIR": str(W / "p"), "REFERENCE_VIDEO_DIR": str(W / "v")}
    log = W / f"app-{time.time_ns()}.log"; t = time.time(); f = open(log, "w"); ok = False
    p = sp.Popen(["java", "-Xmx1g", "-Duser.timezone=Asia/Seoul", "-Dfile.encoding=UTF-8", "-jar", str(path)], env=env, stdout=f, stderr=sp.STDOUT)
    while time.time() - t < 300 and p.poll() is None and not ok:
        try: urllib.request.urlopen("http://127.0.0.1:19099/actuator/health", timeout=2); ok = True
        except urllib.error.HTTPError: ok = True
        except Exception: time.sleep(.5)
    s = time.time() - t; p.kill(); p.wait(); f.close(); return ok, s, log.read_text(encoding="utf-8", errors="replace")
def applied(v): return sql(f"SELECT success, execution_time FROM flyway_schema_history WHERE version='{v}'") or [["기록 없음", "-"]]
SEQ = itertools.count(1)
def same(): d = [l for l in difflib.unified_diff(base.splitlines(), ddl().splitlines(), lineterm="", n=0) if l[:1] in "+-" and l[:3] not in ("+++", "---")]; return "스키마가 처음과 " + ("같다" if not d else "다르다: " + " / ".join(x[:150] for x in d[:6]))
class Writer(threading.Thread):
    """운영의 쓰기 대신 0.1초마다 한 줄씩 넣는다. 연결 하나를 계속 쓴다."""
    def __init__(s): super().__init__(daemon=True); s.on, s.ms, s.bad = True, [], []; s.start()
    def run(s):
        p = sp.Popen(["docker", "exec", "-i", "-e", "MYSQL_PWD=lab", C, "mysql", "-h127.0.0.1", "-uroot", "-N", "-B", "--force", "--unbuffered", "shadowfit"], stdin=sp.PIPE, stdout=sp.PIPE, stderr=sp.STDOUT, text=True)
        while s.on:
            i = next(SEQ); t = time.perf_counter()
            p.stdin.write(f"INSERT INTO pose_data (session_id, rep_number, timestamp_sec, joint_coordinates, sync_rate, created_at) VALUES (99999999, 1, {i}, '{{}}', 80, '2026-05-01');SELECT 'done';\n"); p.stdin.flush()
            while (l := p.stdout.readline().strip()) != "done":
                if l.startswith("ERROR"): s.bad.append(l[:110])
                if not l and p.poll() is not None: return
            s.ms.append((time.perf_counter() - t) * 1000); time.sleep(.1)
        p.stdin.close(); p.wait()
    def stop(s): s.on = False; s.join(); return f"그동안 쓰기 {len(s.ms)}건, 실패 {len(s.bad)}건{' (' + s.bad[0] + ')' if s.bad else ''}, 가장 느린 것 {max(s.ms):.0f}ms"
def osc(alter, *opts, name="osc"):
    return ["docker", "run", "--rm", "--name", f"{C}-{name}", "--network", NET, "percona/percona-toolkit", "pt-online-schema-change", f"--alter={alter}", "--recursion-method=none", *opts,
            f"h={C},u=root,p=lab,D=shadowfit,t=pose_data"]
def left(): return {"트리거": [r[0] for r in sql("SELECT trigger_name FROM information_schema.triggers WHERE trigger_schema='shadowfit'")], "표": [r[0] for r in sql("SELECT table_name FROM information_schema.tables WHERE table_schema='shadowfit' AND table_name LIKE '\\_pose%'")]}
def drop_triggers(): sql("".join(f"DROP TRIGGER `{t}`;" for t in left()["트리거"]) or "DO 0")
def ddl_threads(): return [r[0] for r in sql("SELECT id FROM information_schema.processlist WHERE info LIKE 'ALTER TABLE pose_data%'")]

try:
    image = re.search(r"mysql:8[^ ]*@sha256:[0-9a-f]*", (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")).group(0)
    run("docker", "network", "create", NET)
    r = run("docker", "run", "-d", "--name", C, "--network", NET, "-e", "MYSQL_ROOT_PASSWORD=lab", "-e", "MYSQL_DATABASE=shadowfit", "-e", "TZ=Asia/Seoul", "-p", f"127.0.0.1:{DB}:3306", image,
            "--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci", "--innodb-buffer-pool-size=1G"); assert r.returncode == 0, r.stderr
    for _ in range(120):
        if run("docker", "exec", "-e", "MYSQL_PWD=lab", C, "mysqladmin", "ping", "-h127.0.0.1", "-uroot", "--silent").returncode == 0: break
        time.sleep(1)
    ok, s, log = boot(JAR); assert ok, log[-3000:]
    sql("SET SESSION cte_max_recursion_depth=1000001; CREATE TABLE seq (n INT PRIMARY KEY); INSERT INTO seq WITH RECURSIVE s(n) AS (SELECT 0 UNION ALL SELECT n+1 FROM s WHERE n<999999) SELECT n FROM s;")
    for m in range(M): sql(f"INSERT INTO pose_data (session_id,rep_number,timestamp_sec,joint_coordinates,sync_rate,smoothed_knee_angle,created_at) SELECT {m}*10000+n DIV 100, n MOD 100 DIV 10+1, n MOD 100, JSON_OBJECT('pad',REPEAT('x',800)),80,90,TIMESTAMP('2026-01-01')+INTERVAL (n MOD 150) DAY FROM seq")
    sql("DROP TABLE seq; ANALYZE TABLE pose_data"); base = ddl()
    say(f"무대: pose_data {one('SELECT COUNT(*) FROM pose_data')}행, {one('''SELECT ROUND(SUM(data_length+index_length)/1048576) FROM information_schema.tables WHERE table_name='pose_data' AND table_schema='shadowfit' ''')}MiB")

    say("1. 백업"); t = time.time()
    r = run("bash", str(ROOT / "scripts/backup/mysql-backup.sh"), env={**os.environ, "MYSQL_CONTAINER": C, "BACKUP_DIR": (W / "b").as_posix(), "BACKUP_S3_URI": ""}); assert r.returncode == 0, r.stdout + r.stderr
    dump = sorted(glob.glob(str(W / "b" / "*.sql.gz")))[-1]; out(f"덤프 {time.time()-t:.0f}초, {os.path.getsize(dump)/2**20:.0f}MiB"); rows0 = int(one("SELECT COUNT(*) FROM pose_data"))

    say("2. 배포에 싣는 변경 (§3-1)")
    bad = jar("bad", {"V9001__lab.sql": "ALTER TABLE pose_data MODIFY rep_number BIGINT NOT NULL DEFAULT 0, ALGORITHM=INSTANT;\n"}); ok, s, log = boot(bad)
    out(f"INSTANT 로 못 하는 변경을 INSTANT 로 적음: {'떴다' if ok else '기동 실패'}, 스키마 {'그대로' if ddl() == base else '바뀜'}, 이유 {(re.search(r'ALGORITHM=INSTANT is not supported[^\n]*', log) or [''])[0][:140]}, 기록 {applied('9001')}")
    ok, s, _ = boot(JAR); out(f"직전 버전으로 되돌림: {'떴다' if ok else '실패'}")
    good = jar("good", {"V9001__lab.sql": "ALTER TABLE pose_data ADD COLUMN lab_note VARCHAR(20) NULL, ALGORITHM=INSTANT;\n"}); ok, _, _ = boot(good); out(f"고친 판을 실패 기록을 둔 채 배포: {'떴다' if ok else '기동 실패'}")
    sql("DELETE FROM flyway_schema_history WHERE version='9001' AND success=0"); ok, s, log = boot(good); assert ok, log[-2000:]
    out(f"실패 기록을 지우고 배포: 떴다, 마이그레이션 {applied('9001')[0][1]}ms, 열 {'생김' if 'lab_note' in ddl() else '없음'}"); ok, _, _ = boot(JAR); out(f"열이 더해진 뒤 직전 버전: {'떴다' if ok else '실패'}")

    say("3. 배포 밖에서 먼저 하고 조건부로 싣는 변경 (§3-2)")
    cond = """SET @ddl = IF((SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'pose_data' AND index_name = 'ix_lab') = 0,
              'ALTER TABLE pose_data ADD INDEX ix_lab (rep_number), ALGORITHM=INPLACE, LOCK=NONE', 'DO 0');\nPREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;\n"""
    two = jar("two", {"V9001__lab.sql": "ALTER TABLE pose_data ADD COLUMN lab_note VARCHAR(20) NULL, ALGORITHM=INSTANT;\n", "V9002__lab_index.sql": cond})
    w = Writer(); t = time.time(); sql("SET SESSION lock_wait_timeout=5; ALTER TABLE pose_data ADD INDEX ix_lab (rep_number), ALGORITHM=INPLACE, LOCK=NONE"); full = time.time() - t; out(f"손으로 먼저: {full:.1f}초. {w.stop()}")
    ok, _, log = boot(two); assert ok, log[-2000:]; out(f"그다음 배포: 떴다, 마이그레이션 {applied('9002')[0][1]}ms (이미 있어 건너뜀)")
    sql("ALTER TABLE pose_data DROP INDEX ix_lab, ALGORITHM=INPLACE, LOCK=NONE; DELETE FROM flyway_schema_history WHERE version='9002'")
    ok, _, log = boot(two); assert ok, log[-2000:]; out(f"인덱스가 없는 환경: 떴다, 마이그레이션 {applied('9002')[0][1]}ms, 인덱스 {'생김' if 'ix_lab' in ddl() else '없음'}")
    sql("ALTER TABLE pose_data DROP INDEX ix_lab, ALGORITHM=INPLACE, LOCK=NONE; ALTER TABLE pose_data DROP COLUMN lab_note, ALGORITHM=INSTANT; DELETE FROM flyway_schema_history WHERE version IN ('9001','9002')"); out(f"되돌림: {same()}")

    say("4. 실행 중에 멈추기 (§4)")
    A = "ALTER TABLE pose_data ADD INDEX ix_kill (rep_number, sync_rate), ALGORITHM=INPLACE, LOCK=NONE"
    def start(): p = sp.Popen(["docker", "exec", "-e", "MYSQL_PWD=lab", C, "mysql", "-h127.0.0.1", "-uroot", "shadowfit", "-e", A], stdout=sp.PIPE, stderr=sp.STDOUT, text=True); time.sleep(max(1, full * .3)); return p
    p = start(); p.kill(); p.wait(); run("docker", "exec", C, "sh", "-c", "for d in /proc/[0-9]*; do [ \"$(cat $d/comm)\" = mysql ] && kill -9 ${d#/proc/}; done"); time.sleep(.5)
    alive = bool(ddl_threads()); t = time.time()
    while ddl_threads() and time.time() - t < 600: time.sleep(.2)
    made = "ix_kill" in ddl(); out(f"클라이언트를 강제로 끊음: 0.5초 뒤 DDL 이 서버에서 {'계속 돈다' if alive else '안 보인다'}, {time.time()-t:.1f}초 뒤 사라짐, 인덱스 {'생김' if made else '안 생김'}")
    if made: sql("ALTER TABLE pose_data DROP INDEX ix_kill, ALGORITHM=INPLACE, LOCK=NONE")
    w = Writer(); p = start(); ids = ddl_threads(); assert ids; t = time.time(); sql(f"KILL QUERY {ids[0]}"); msg = p.communicate()[0]
    out(f"KILL QUERY: {time.time()-t:.1f}초 만에 멈춤, {re.search(r'ERROR[^\n]*', msg)[0] if 'ERROR' in msg else msg}, 스키마 {'그대로' if ddl() == base else '바뀜'}. {w.stop()}")

    say("5. pt-osc 로 타입 변경 (§0·§4)"); run("docker", "pull", "-q", "percona/percona-toolkit")
    alter = "MODIFY rep_number BIGINT NOT NULL DEFAULT 0"; r = run(*osc(alter, "--dry-run")); out(f"--dry-run: {'통과' if r.returncode == 0 else '실패 ' + (r.stdout + r.stderr)[-300:]}")
    def broken():
        p = sp.Popen(osc(alter, "--execute"), stdout=sp.DEVNULL, stderr=sp.DEVNULL); t = time.time()
        while len(left()["트리거"]) < 3 and p.poll() is None and time.time() - t < 120: time.sleep(.3)
        time.sleep(2); run("docker", "kill", f"{C}-osc"); p.wait(); return left()
    w = Writer(); l = broken(); time.sleep(1); out(f"복사하다 도구를 강제로 죽임: 남은 것 {l}. {w.stop()}")
    out("트리거 본문: " + sql("SELECT action_statement FROM information_schema.triggers WHERE trigger_schema='shadowfit' AND event_manipulation='INSERT'")[0][0][:260].replace("\\n", " "))
    w = Writer(); time.sleep(.5); sql("DROP TABLE _pose_data_new"); time.sleep(1); out(f"새 표를 먼저 지우면: {w.stop()}"); drop_triggers(); w = Writer(); time.sleep(1); out(f"트리거까지 지우면: {w.stop()}")
    broken(); w = Writer(); time.sleep(.5); drop_triggers(); sql("DROP TABLE _pose_data_new"); time.sleep(1); out(f"트리거를 먼저 지우면: {w.stop()}, 남은 것 {left()}, 스키마 {'그대로' if ddl() == base else '바뀜'}")
    w = Writer(); t = time.time(); r = run(*osc(alter, "--execute", "--no-drop-old-table")); s = time.time() - t; msg = w.stop(); assert r.returncode == 0, (r.stdout + r.stderr)[-1500:]
    out(f"끝까지: {s:.0f}초. {msg}. 타입 {re.search(r'`rep_number` (\w+)', ddl())[1]}, 남은 것 {left()}"); new, old = int(one("SELECT COUNT(*) FROM pose_data")), int(one("SELECT COUNT(*) FROM _pose_data_old")); out(f"행 수: 새 표 {new}, 옛 표 {old}")
    w = Writer(); time.sleep(1); msg = w.stop(); out(f"바꾼 뒤에 쓴 {len(w.ms)}건은 옛 표에 {int(one('SELECT COUNT(*) FROM _pose_data_old')) - old}건 들어감 → 옛 표로 되돌리면 잃는다"); sql("DROP TABLE _pose_data_old"); n = int(one("SELECT COUNT(*) FROM pose_data"))
    w = Writer(); t = time.time(); r = run(*osc("MODIFY rep_number INT NOT NULL DEFAULT 0", "--execute")); s = time.time() - t; msg = w.stop(); assert r.returncode == 0, (r.stdout + r.stderr)[-1500:]
    n2 = int(one("SELECT COUNT(*) FROM pose_data")); out(f"거꾸로 한 번 더 돌려 되돌림: {s:.0f}초. {msg}. 행 {n} → {n2}(그동안 쓴 {len(w.ms)}건 포함), {same()}")

    say("6. 값을 망가뜨린 변경을 백업으로 되살리기 (§4)"); now = int(one("SELECT COUNT(*) FROM pose_data")); sql("UPDATE pose_data SET sync_rate = 0 WHERE session_id < 1000"); t = time.time()
    r = run("bash", str(ROOT / "scripts/backup/mysql-restore.sh"), Path(dump).as_posix(), "--into", "shadowfit", "--force", env={**os.environ, "MYSQL_CONTAINER": C}); assert r.returncode == 0, (r.stdout + r.stderr)[-1500:]
    back = int(one("SELECT COUNT(*) FROM pose_data")); out(f"복원 {time.time()-t:.0f}초. 망가진 값 {one('SELECT COUNT(*) FROM pose_data WHERE sync_rate = 0')}건 남음, 백업 뒤에 쓴 {now - rows0}건 중 {back - rows0}건 남음, {same()}"); ok, s, _ = boot(JAR); out(f"복원한 DB 로 백엔드: {'떴다' if ok else '실패'}")
    print("\n끝까지 돌았다", flush=True)
finally:
    run("docker", "rm", "-fv", C, f"{C}-osc"); run("docker", "network", "rm", NET); shutil.rmtree(W, ignore_errors=True)
