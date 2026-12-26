"""A7 정기 작업 도중 종료 (이슈 1200) — 로컬 도커에서 돌린다.

    python rig.py <결과 폴더> base            Flyway 까지 끝낸 DB 를 한 번 만든다
    python rig.py <결과 폴더> run <팔> <판> <칸>   칸(0·1)은 두 판을 나란히 돌릴 때 이름과 포트를 가른다

pose_data 파티션 정리(운영은 매일 04:00)를 지울 파티션 1개(p2026_10)·만들 파티션 1개(p2027_02)가 있는 상태에서 돌린다.
같은 표를 읽는 트랜잭션을 열어 두어 작업이 DDL 앞에서 기다리게 만들고, 그때 죽인다.
팔: ok         죽이지 않는다(대조군)
    lock-app   잠금을 잡고 아무것도 못 한 때 백엔드만 죽인다
    mid-app    지우기는 끝나고 만들기 전에 백엔드만 죽인다
    lock-host·mid-host  같은 때에 백엔드와 MySQL 을 함께 죽인다(서버가 꺼진 것)
    down       lock-host 와 같되, 감시 작업(운영 04:40)이 지나간 뒤에야 켠다
    real       lock-app 뒤 2분마다 작업을 부르며, 30분 잠금이 풀려 실제로 다시 도는 때를 잰다
Claude 선택(사용자 미확정): 시각 간격. 운영의 04:00·04:40·다음 날 04:00 을 0·4·9분으로 줄였다. 다음 날은 잠금이
이미 풀려 있으므로, 앞 시도 뒤에 lock_until 을 하루 당겨 흉내 낸다(real 은 당기지 않는다).
"""
import base64, datetime, json, re, subprocess, sys, threading, time, urllib.request
from pathlib import Path

OUT, CMD = Path(sys.argv[1]), sys.argv[2]
REPO = Path(__file__).resolve().parents[3]
PW, IMAGE, BASE = "rigonly", "a7-backend:rig", "a7-base"


def sh(*a, check=True, timeout=120):
    r = subprocess.run(a, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
    if check and r.returncode:
        raise RuntimeError(f"{a[:4]}: {r.stderr[-400:]}")
    return r.stdout


class Rig:
    def __init__(self, lane, vol, crons):
        self.db, self.app, self.net, self.vol, self.port = f"a7-mysql-{lane}", f"a7-backend-{lane}", f"a7-{lane}", vol, 19090 + lane
        self.clean()
        sh("docker", "network", "create", self.net)
        sh("docker", "run", "-d", "--name", self.db, "--network", self.net, "--memory", "1g", "-e", f"MYSQL_ROOT_PASSWORD={PW}", "-e", "MYSQL_DATABASE=shadowfit",
           "-e", "MYSQL_USER=app", "-e", f"MYSQL_PASSWORD={PW}", "-e", "TZ=Asia/Seoul", "-v", f"{vol}:/var/lib/mysql",
           "-v", f"{(REPO / 'mysql/my.cnf').as_posix()}:/etc/mysql/conf.d/charset.cnf:ro", "mysql:8.4.13",
           "--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci", "--innodb-buffer-pool-size=256M")
        self.wait_db()
        env = {"SPRING_PROFILES_ACTIVE": "prod", "TZ": "Asia/Seoul", "JAVA_OPTS": "-XX:MaxRAMPercentage=75.0", "DB_HOST": self.db, "DB_NAME": "shadowfit",
               "DB_USERNAME": "app", "DB_PASSWORD": PW, "INTERNAL_API_TOKEN": "rig-only-token", "AI_SERVER_HOST": "localhost", "AI_CHANNEL_POOL_SIZE": "2",
               "JWT_SECRET": base64.b64encode(("rig-only-secret-" * 5)[:72].encode()).decode(),
               "CORS_ALLOWED_ORIGINS": "http://localhost", "SPRING_APPLICATION_JSON": json.dumps(crons)}
        sh("docker", "run", "-d", "--name", self.app, "--network", self.net, "--memory", "1024m", "-p", f"127.0.0.1:{self.port}:9090",
           *[x for k, v in env.items() for x in ("-e", f"{k}={v}")], IMAGE)

    def clean(self):
        sh("docker", "rm", "-f", self.app, self.db, check=False)
        sh("docker", "network", "rm", self.net, check=False)

    def sql(self, q, check=True):
        return sh("docker", "exec", self.db, "mysql", "-uroot", f"-p{PW}", "-N", "-e", q, "shadowfit", check=check).strip()

    def wait_db(self):
        for _ in range(120):
            # 첫 기동의 임시 서버는 TCP 를 열지 않는다 — TCP 로 붙어야 진짜다
            if subprocess.run(["docker", "exec", self.db, "mysql", "-h127.0.0.1", "-uapp", f"-p{PW}", "-e", "SELECT 1", "shadowfit"], capture_output=True).returncode == 0:
                return
            time.sleep(1)
        raise RuntimeError("MySQL 이 뜨지 않았다")

    def get(self, path):
        try:
            return urllib.request.urlopen(f"http://127.0.0.1:{self.port}/actuator/{path}", timeout=3).read().decode()
        except Exception:
            return None

    def wait_app(self):
        for _ in range(300):
            if self.get("health"):
                return
            time.sleep(1)
        raise RuntimeError("백엔드가 뜨지 않았다: " + sh("docker", "logs", "--tail", "30", self.app, check=False))

    def hold(self):
        """pose_data 를 읽고 트랜잭션을 연 채로 둔다. DDL 은 이 트랜잭션이 끝나야 진행한다."""
        return subprocess.Popen(["docker", "exec", self.db, "mysql", "-uroot", f"-p{PW}", "-e",
                                 "BEGIN; SELECT id FROM pose_data LIMIT 1; DO SLEEP(3000)", "shadowfit"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def hold_after_drop(self):
        """지운 것이 보이면 곧바로 읽기 트랜잭션을 연다. 미리 줄을 세우면 지우기 도중에 끼어들어 지우기를 막는다(점검 판에서 확인)."""
        proc = """CREATE DATABASE rig;
USE rig;
DELIMITER //
CREATE PROCEDURE hold_after_drop() BEGIN
  DECLARE n INT DEFAULT 1;
  WHILE n > 0 DO SELECT COUNT(*) INTO n FROM information_schema.partitions WHERE table_schema='shadowfit' AND table_name='pose_data' AND partition_name='p2026_10'; END WHILE;
  START TRANSACTION; SELECT COUNT(*) INTO n FROM shadowfit.pose_data; DO SLEEP(3000);
END//
DELIMITER ;
"""
        subprocess.run(["docker", "exec", "-i", self.db, "mysql", "-uroot", f"-p{PW}"], input=proc.encode(), check=True, capture_output=True)
        subprocess.Popen(["docker", "exec", self.db, "mysql", "-uroot", f"-p{PW}", "-e", "CALL hold_after_drop()", "rig"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def until(self, cond, sec, what):
        end = time.time() + sec
        while time.time() < end:
            if self.sql(f"SELECT COUNT(*) FROM information_schema.processlist WHERE id <> CONNECTION_ID() AND {cond}") != "0":
                return
            time.sleep(0.3)
        raise RuntimeError(f"{sec}초 안에 «{what}» 상태가 되지 않았다")

    def release(self, only=""):
        for i in self.sql(f"SELECT id FROM information_schema.processlist WHERE info LIKE 'DO SLEEP(3000)%' {only}").split():
            self.sql(f"KILL {i}", check=False)


def base():
    sh("docker", "volume", "rm", "-f", BASE)
    r = Rig(9, BASE, {})
    r.wait_app()
    r.sql("ALTER TABLE pose_data DROP PARTITION " + ",".join(f"p2026_{m:02d}" for m in range(1, 10)))
    sh("docker", "stop", r.app)
    r.sql("SET GLOBAL innodb_fast_shutdown=0")
    sh("docker", "stop", "-t", "60", r.db)
    r.clean()


def run(arm, k, lane):
    d = OUT / f"{arm}-{k}"
    d.mkdir(parents=True)
    ev_f = open(d / "events.tsv", "w", encoding="utf-8", buffering=1)
    r, stop = None, threading.Event()

    def ev(name, note=""):
        ev_f.write(f"{time.time():.1f}\t{name}\t{note}\n")
        print(f"{datetime.datetime.now():%H:%M:%S} {arm}-{k} {name} {note}", flush=True)

    def state():
        parts = r.sql("SELECT GROUP_CONCAT(partition_name ORDER BY partition_ordinal_position) FROM information_schema.partitions WHERE table_schema='shadowfit' AND table_name='pose_data'")
        lock = r.sql("SELECT CONCAT('잠금(UTC) ', locked_at, ' ~ ', lock_until, IF(lock_until > UTC_TIMESTAMP(3), ' (잡힘)', ' (풀림)')) FROM shedlock WHERE name='poseDataPartition'")
        return f"{parts} | {lock or '잠금 행 없음'}"

    def sampler():
        while not stop.is_set():
            m = r.get("prometheus")
            v = {x: float(y) for x, y in re.findall(r'^shadowfit_data_rule_violations\{.*rule="(\w+)".*\} (\S+)', m or "", re.M)}
            with open(d / "samples.tsv", "a", encoding="utf-8") as f:
                f.write(f"{time.time():.1f}\t{'up' if m else 'down'}\t{sum(v.values()) if v else ''}\t{' '.join(a for a, b in v.items() if b)}\n")
            stop.wait(2)

    vol = f"a7-run-{lane}"
    sh("docker", "rm", "-f", f"a7-backend-{lane}", f"a7-mysql-{lane}", check=False)
    sh("docker", "volume", "rm", "-f", vol)
    sh("docker", "run", "--rm", "-v", f"{BASE}:/a:ro", "-v", f"{vol}:/b", "--entrypoint", "cp", "mysql:8.4.13", "-a", "/a/.", "/b/")
    # 0분은 백엔드가 뜨고도 여유가 남게 5분 뒤의 정각으로 잡는다
    t0 = (int(time.time()) // 60 + 6) * 60
    at = lambda mins: "0 " + ",".join(str((t0 // 60 + m) % 60) for m in mins) + " * * * *"
    job, watch = (range(0, 40, 2), [38]) if arm == "real" else ((0, 5, 9), (4, 10))
    try:
        r = Rig(lane, vol, {"pose-data.partition.check-cron": at(job), "data-rule-monitor.cron": at(watch)})
        r.wait_app()
        threading.Thread(target=sampler, daemon=True).start()
        ev("ready", state())
        if time.time() > t0 - 15:
            raise RuntimeError("0분 전에 준비하지 못했다 — 이 판을 버린다")
        if arm != "ok":
            r.hold()
            r.until("info LIKE 'DO SLEEP(3000)%'", 20, "읽기 트랜잭션")
        time.sleep(max(0, t0 - time.time()))
        ev("job", "0분")
        if arm == "ok":
            time.sleep(5)
        else:
            r.until("info LIKE 'ALTER TABLE pose_data DROP%'", 30, "지우기 대기")
            if arm.startswith("mid"):
                old = r.sql("SELECT id FROM information_schema.processlist WHERE info LIKE 'DO SLEEP(3000)%'")
                r.hold_after_drop()
                r.until("db = 'rig'", 20, "지우기 감시")
                r.release(f"AND id = {old}")
                r.until("info LIKE 'ALTER TABLE pose_data REORGANIZE%'", 30, "만들기 대기")
            ev("before-kill", state())
            host = arm.endswith("host") or arm == "down"
            sh("docker", "kill", r.app, *([r.db] if host else []))
            ev("killed", "백엔드+MySQL" if host else "백엔드")
            if host:
                if arm == "down":
                    time.sleep(max(0, t0 + 260 - time.time()))  # 감시 작업(4분)이 지나간 뒤
                sh("docker", "start", r.db)
                r.wait_db()
            else:
                time.sleep(3)
                left = r.sql("SELECT CONCAT(id, ' ', state, ' ', LEFT(info, 60)) FROM information_schema.processlist WHERE info LIKE 'ALTER TABLE pose_data%'")
                ev("orphan-ddl", left or "없음")  # 보낸 쪽이 죽은 DDL 이 DB 에 남아 있나
                r.release()
                time.sleep(3)
            ev("after-kill", state())
            sh("docker", "start", r.app)
            r.wait_app()
            ev("restarted", state())
        if arm == "real":
            while time.time() < t0 + 38 * 60:
                if "p2027_02" in (s := state()):  # 남은 DDL 이 지우기만 끝내므로 만들기까지 본다
                    ev("recovered", s)
                    break
                time.sleep(2)
        else:
            time.sleep(max(0, t0 + 4 * 60 + 15 - time.time()))
            ev("watched", state())       # 감시 작업 뒤(운영 04:40)
            time.sleep(max(0, t0 + 5 * 60 + 15 - time.time()))
            ev("second", state())        # 30분 안에 다시 부른 때
            if arm == "lock-host":       # 위반이 남은 채 백엔드가 다시 뜨면(배포 등) 감시 값은?
                sh("docker", "restart", "-t", "60", r.app)
                r.wait_app()
                ev("redeployed", state())
            time.sleep(max(0, t0 + 8 * 60 + 15 - time.time()))
            r.sql("UPDATE shedlock SET locked_at = locked_at - INTERVAL 1 DAY, lock_until = lock_until - INTERVAL 1 DAY")
            time.sleep(max(0, t0 + 9 * 60 + 15 - time.time()))
            ev("nextday", state())       # 다음 날 04:00
            time.sleep(max(0, t0 + 10 * 60 + 15 - time.time()))
        time.sleep(4)
        ev("end", state())
        (d / "DONE").touch()
    finally:
        stop.set()
        if r:
            (d / "backend.log").write_text(sh("docker", "logs", r.app, check=False), encoding="utf-8")
            r.clean()
        sh("docker", "volume", "rm", "-f", vol, check=False)


base() if CMD == "base" else run(sys.argv[3], sys.argv[4], int(sys.argv[5]))
