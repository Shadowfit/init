"""E57 정기 작업 잠금 겹침 (#1562) — 백엔드 컨테이너 2대에서 docker pause 로 본다.

    python rig.py <결과 파일.tsv> <백엔드 이미지> [스택 수=3] [스택마다 판 수=2]

한 판: 되살아난 탈퇴 회원 둘(x·y)과 오래 쉰 세션 둘(x·y)을 넣고, 바깥 트랜잭션으로 x 의 행을 잠근다. A 는 목록을 읽고
x 에서 멈춘다. 그때 A 를 pause 하고 바깥 잠금을 푼다. 잠금 시간(30분·5분)은 기다리지 않고 shedlock.lock_until 을 당긴다.
그 사이 y 세션에 좌표가 다시 들어오고(PoseDataService 가 쓰는 SQL), B 가 y 회원을 지운 뒤 같은 이메일로 새로 가입한다.
A 를 깨우고 새 계정과 y 세션이 남는지 본다.
Claude 선택(사용자 미확정): 탈퇴 작업 주기 하루 → 5초. 행 잠금 대기 50초 → A 200초(x 에서 기다리는 동안 포기하지 않게), B 3초(A 가 쥔 x 를 빨리 넘어가게).
"""
import base64, json, subprocess, sys, threading, time, urllib.error, urllib.request
from pathlib import Path

OUT, IMAGE = Path(sys.argv[1]), sys.argv[2]
LANES, ROUNDS = int((sys.argv[3:4] or [3])[0]), int((sys.argv[4:5] or [2])[0])
REPO, PW = Path(__file__).resolve().parents[3], "rigonly"
rows, guard = [], threading.Lock()


def sh(*a, check=True):
    r = subprocess.run(a, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
    if check and r.returncode:
        raise RuntimeError(f"{a[:4]}: {r.stderr[-400:]}")
    return r.stdout.strip()


class Lane:
    def __init__(self, n):
        self.n, self.net, self.db = n, f"e57-{n}", f"e57-db-{n}"
        self.app = [f"e57-a-{n}", f"e57-b-{n}"]
        self.port = [18600 + n * 10, 18601 + n * 10]

    def up(self):
        self.down()
        sh("docker", "network", "create", self.net)
        sh("docker", "run", "-d", "--name", self.db, "--network", self.net, "--memory", "1g", "-e", f"MYSQL_ROOT_PASSWORD={PW}",
           "-e", "MYSQL_DATABASE=shadowfit", "-e", "TZ=Asia/Seoul", "-v", f"{(REPO / 'mysql/my.cnf').as_posix()}:/etc/mysql/conf.d/charset.cnf:ro",
           "mysql:8.4.13", "--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci", "--innodb-lock-wait-timeout=200")
        self.wait(lambda: subprocess.run(["docker", "exec", self.db, "mysql", "-h127.0.0.1", "-uroot", f"-p{PW}", "-e", "SELECT 1", "shadowfit"],
                                         capture_output=True).returncode == 0, 120, "MySQL")
        env = {"SPRING_PROFILES_ACTIVE": "dev", "TZ": "Asia/Seoul", "DB_HOST": self.db, "DB_NAME": "shadowfit", "DB_USERNAME": "root", "DB_PASSWORD": PW,
               "INTERNAL_API_TOKEN": "rig-only-token", "AI_SERVER_HOST": "localhost", "AI_CHANNEL_POOL_SIZE": "1", "CORS_ALLOWED_ORIGINS": "http://localhost",
               "JWT_SECRET": base64.b64encode(("rig-only-secret-" * 5)[:72].encode()).decode(),
               "HEALTH_DATA_KEY": base64.b64encode(b"rig-only-health-data-key-32bytes").decode(),
               "SPRING_APPLICATION_JSON": json.dumps({"shadowfit.erasure.replay-cron": "*/5 * * * * *"})}
        for name, port in zip(self.app, self.port):  # 둘이 같이 뜨면 Flyway 가 겹친다
            sh("docker", "run", "-d", "--name", name, "--hostname", name, "--network", self.net, "--memory", "900m", "-p", f"127.0.0.1:{port}:8080",
               *[x for k, v in env.items() for x in ("-e", f"{k}={v}")], IMAGE)
            self.wait(lambda: self.started(name), 180, name)
            # 이미 열린 A 의 연결은 200초로 남고, 이 뒤에 뜨는 B 의 연결만 3초가 된다
            self.wait(lambda: int(self.sql("SELECT COUNT(*) FROM information_schema.processlist WHERE command = 'Sleep'")) >= 15, 30, "연결 풀")
            self.sql("SET GLOBAL innodb_lock_wait_timeout = 3")

    def started(self, name):
        if sh("docker", "inspect", "-f", "{{.State.Running}}", name) != "true":
            raise RuntimeError(f"{name} 이 꺼졌다")
        return "Started " in sh("docker", "logs", name, check=False)

    def down(self):
        sh("docker", "rm", "-f", "-v", *self.app, self.db, check=False)
        sh("docker", "network", "rm", self.net, check=False)

    def sql(self, q):
        return sh("docker", "exec", self.db, "mysql", "-uroot", f"-p{PW}", "--default-character-set=utf8mb4", "-N", "-e", q, "shadowfit")

    def wait(self, cond, sec, what):
        end = time.time() + sec
        while time.time() < end:
            if cond():
                return
            time.sleep(0.5)
        raise RuntimeError(f"스택 {self.n}: {sec}초 안에 «{what}» 이 되지 않았다")

    def expire(self):
        self.sql("UPDATE shedlock SET lock_until = UTC_TIMESTAMP(3) - INTERVAL 1 SECOND WHERE name IN ('erasureReplay','sessionTimeout')")

    def signup(self, email):
        body = json.dumps({"username": f"n{time.time_ns() % 10**9}", "email": email, "password": "Rig0passw0rd!", "sex": "MALE", "birthDate": "2000-01-01"}).encode()
        req = urllib.request.Request(f"http://127.0.0.1:{self.port[1]}/member/signup", body, {"Content-Type": "application/json"})
        try:
            return urllib.request.urlopen(req, timeout=20).status
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"가입 실패 {e.code} {e.read()[:300]}")

    def round(self, k):
        a, b = self.app
        sh("docker", "pause", b)  # A 가 먼저 돌게 한다
        tag = f"r{self.n}{k}"
        ids = {}
        for w in "xy":
            self.sql(f"INSERT INTO users (email, username, password, role, created_at, updated_at) VALUES ('{tag}{w}@rig.test','{tag}{w}','x','USER',NOW(),NOW()),"
                     f"('{tag}{w}s@rig.test','{tag}{w}s','x','USER',NOW(),NOW());"
                     f"INSERT INTO exercise_sessions (member_id, exercise_id, start_time, last_active_at, status) SELECT u.id, (SELECT MIN(id) FROM exercises), "
                     f"NOW() - INTERVAL 25 MINUTE, NOW() - INTERVAL 15 MINUTE, 'IN_PROGRESS' FROM users u WHERE u.username = '{tag}{w}s'")
            ids[w] = self.sql(f"SELECT u.id, (SELECT s.id FROM exercise_sessions s JOIN users o ON o.id = s.member_id WHERE o.username = '{tag}{w}s') FROM users u WHERE u.username = '{tag}{w}'").split()
        hold = subprocess.Popen(["docker", "exec", self.db, "mysql", "-uroot", f"-p{PW}", "-e", f"BEGIN; SELECT id FROM users WHERE id = {ids['x'][0]} FOR UPDATE; "
                                 f"SELECT id FROM exercise_sessions WHERE id = {ids['x'][1]} FOR UPDATE; DO SLEEP(300)", "shadowfit"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.wait(lambda: self.sql("SELECT COUNT(*) FROM information_schema.processlist WHERE info LIKE 'DO SLEEP(300)'") == "1", 10, "바깥 잠금")
        def stuck(tables):
            self.expire()
            return self.sql("SELECT COUNT(DISTINCT object_name) FROM performance_schema.data_locks WHERE lock_status = 'WAITING' "
                            "AND object_name IN ('users','exercise_sessions')") == str(tables)
        # 한 행을 60초 넘게 기다리면 소켓 제한에 걸린다. 1분마다 도는 세션 작업이 멈춘 뒤에 5초마다 도는 탈퇴 작업을 걸리게 한다
        self.wait(lambda: stuck(1), 100, "A 의 세션 작업이 x 에서 기다림")
        # INSERT … SELECT 는 바깥 트랜잭션이 잠근 x 회원 행을 기다리므로 값을 먼저 읽는다
        born = [self.sql(f"SELECT created_at FROM users WHERE id = {ids[w][0]}") for w in "xy"]
        self.sql("INSERT INTO member_erasures (member_id, member_created_at, erased_at) VALUES "
                 + ",".join(f"({ids[w][0]},'{b}',NOW())" for w, b in zip("xy", born)))
        self.wait(lambda: stuck(2), 30, "A 의 탈퇴 작업이 x 에서 기다림")
        assert self.sql(f"SELECT COUNT(*) FROM users WHERE id = {ids['y'][0]}") == "1", "A 가 x 보다 y 를 먼저 지웠다"
        sh("docker", "pause", a)
        self.sql("KILL " + self.sql("SELECT id FROM information_schema.processlist WHERE info LIKE 'DO SLEEP(300)'"))
        hold.wait()
        self.sql(f"UPDATE exercise_sessions SET last_active_at = NOW() WHERE id = {ids['y'][1]}")
        self.expire()
        sh("docker", "unpause", b)
        t0 = time.time()

        def b_done():
            n = self.sql(f"SELECT (SELECT COUNT(*) FROM users WHERE id = {ids['y'][0]}), (SELECT COUNT(*) FROM shedlock WHERE locked_by LIKE '%{b}%' "
                         "AND name = 'sessionTimeout' AND locked_at > UTC_TIMESTAMP() - INTERVAL 90 SECOND)").split()
            return n == ["0", "1"]
        self.wait(b_done, 100, "B 가 두 작업을 돎")
        time.sleep(5)
        y_after_b = self.sql(f"SELECT status FROM exercise_sessions WHERE id = {ids['y'][1]}")
        status = self.signup(f"{tag}y@rig.test")
        assert y_after_b == "IN_PROGRESS" and self.sql(f"SELECT COUNT(*) FROM users WHERE email = '{tag}y@rig.test'") == "1", "준비가 틀렸다"
        # A 가 멈췄던 두 실행을 끝냈는지는 끝날 때 남기는 로그로 본다
        ended = ("세션 타임아웃 처리 완료", "탈퇴 회원 재삭제 — ")
        logged = lambda: [subprocess.run(["docker", "logs", a], stdout=subprocess.PIPE, stderr=subprocess.STDOUT).stdout.decode("utf-8", "replace").count(w) for w in ended]
        seen = logged()
        sh("docker", "unpause", a)
        paused = time.time() - t0
        self.wait(lambda: all(n > m for n, m in zip(logged(), seen)), 60, "A 가 멈췄던 두 작업을 끝냄")
        account = self.sql(f"SELECT COUNT(*) FROM users WHERE email = '{tag}y@rig.test'")
        session = self.sql(f"SELECT status FROM exercise_sessions WHERE id = {ids['y'][1]}")
        runs = self.sql("SELECT GROUP_CONCAT(status ORDER BY id) FROM (SELECT id, status FROM job_runs WHERE job_name='erasureReplay' ORDER BY id DESC LIMIT 4) t")
        with guard:
            rows.append([self.n, k, f"{paused:.0f}", status, "남음" if account == "1" else "지워짐", session, runs])
            print(rows[-1], flush=True)
        # 다음 판에 남지 않게 치운다
        self.sql(f"DELETE FROM exercise_sessions WHERE id = {ids['y'][1]}; DELETE FROM users WHERE username LIKE '{tag}%'; DELETE FROM member_erasures")

    def run(self):
        try:
            self.up()
            for k in range(1, ROUNDS + 1):
                self.round(k)
        except Exception as e:
            print(f"스택 {self.n} 실패: {e}", flush=True)
        finally:
            for name in self.app:
                sh("docker", "unpause", name, check=False)
                (OUT.parent / f"{OUT.stem}-{name}.log").write_text(sh("docker", "logs", name, check=False), encoding="utf-8")
            self.down()


OUT.parent.mkdir(parents=True, exist_ok=True)
lanes = [threading.Thread(target=Lane(n).run) for n in range(LANES)]
[t.start() for t in lanes]
[t.join() for t in lanes]
OUT.write_text("\n".join("\t".join(map(str, r)) for r in [["스택", "판", "A 가 멈춘 초(B 가 돈 뒤)", "가입 응답", "새 계정", "활동 중인 세션", "최근 실행 기록"], *sorted(rows)]) + "\n", encoding="utf-8")
sys.exit(len(rows) != LANES * ROUNDS)
