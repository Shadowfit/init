"""B3 열어 둔 채 잊은 트랜잭션 (이슈 1204) — 시험용 EC2(t3.medium) 한 대에서 root 로 돌린다. DB 는 B1 의 rig.py base 가 만든 것(운동 100만 건)을 쓴다.

    python3 rig.py <열어 둔 분>-<low|high>[-<함께 볼 분>] <판>
열어 둔 분: 0(대조군) · 10 · 60. 대조군은 «함께 볼 분» 만큼 똑같이 돈다(0-high-60).
한 판: 평소 3분 → 다른 접속이 START TRANSACTION + SELECT 한 번 뒤 가만히 있음 → 정한 시간 뒤 지표로 찾아 KILL → 5분 관찰.
부하는 앱의 흐름을 흉내 낸다. 진행 중인 운동을 늘 100건으로 두고 초당 low 1건 / high 10건이 끝나며 같은 수가 새로 시작한다.
  start   운동 시작(진행 중 행 추가)          beat    좌표 저장 때의 last_active_at 갱신(low 10/초, high 50/초)
  stop    운동 종료 + 종료 알림(outbox) 등록   claim   발행기가 1초마다 PENDING 을 집어 PROCESSING 으로(OutboxEventRepository.lockPendingBatch)
  sent    집은 것을 SENT 로                    active  진행 중 운동 목록(findTimeoutCandidatesByStatus) 1초마다
Claude 선택(사용자 미확정): 부하 두 단계, 진행 중 100건, 앞 3분·뒤 5분, 시간 판정 기준.
"""
import json, os, sys, threading, time
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "b1-table-restore"))
from rig import C, W, conn, q, sh, up  # noqa: E402

OUT, PRE, POST = Path("/root/b3/out"), int(os.getenv("PRE", 180)), int(os.getenv("POST", 300))
MIN = float(os.getenv("MIN", 60))  # «분» 의 길이(초). 점검 때만 줄인다
RATE = {"low": (1, 10), "high": (10, 50)}
halt, lock, lat, errs = threading.Event(), threading.Lock(), defaultdict(list), defaultdict(int)
live, claimed = [], []


def loop(per_sec, fn, name):
    def body():
        c, due = conn(), time.time()
        while not halt.is_set():
            due = max(due + 1 / per_sec, time.time() - 1)
            time.sleep(max(0, due - time.time()))
            a = time.time()
            try:
                fn(c)
                with lock:
                    lat[name].append((time.time() - a) * 1000)
            except Exception as e:
                with lock:
                    errs[f"{name}: {str(e)[:80]}"] += 1
                try:
                    c.rollback()
                except Exception:
                    c = conn()
    threading.Thread(target=body, daemon=True).start()


def tx(c, *stmts):
    c.begin()
    with c.cursor() as k:
        for s, a in stmts:
            k.execute(s, a)
        i = k.lastrowid
    c.commit()
    return i


FIND = """SELECT t.trx_mysql_thread_id id, TIMESTAMPDIFF(SECOND, t.trx_started, NOW()) age, t.trx_state, p.command, p.time idle, p.user, p.host, t.trx_rows_modified
FROM information_schema.innodb_trx t JOIN performance_schema.processlist p ON p.id = t.trx_mysql_thread_id ORDER BY t.trx_started LIMIT 3"""


def main(arm, k):
    mins, load, *watch = arm.split("-")
    mins = int(mins)
    watch = int(watch[0]) if watch else mins
    starts, beats = RATE[load]
    d = OUT / f"{arm}-{k}"
    d.mkdir(parents=True)
    sh(f"docker rm -f {C}", check=False)
    sh(f"rm -rf {W}/run; mkdir -p {W}/run; cp -a --reflink=always {W}/base/mysql {W}/run/")
    up(W / "run/mysql")
    c = conn()
    ex, n = q(c, "SELECT MIN(id) FROM exercises")[0][0], [0]
    ev = open(d / "events.tsv", "w", buffering=1)

    def log(name, note=""):
        ev.write(f"{time.time():.1f}\t{name}\t{note}\n")
        print(time.strftime("%T"), f"{arm}-{k}", name, note, flush=True)

    def start(c):
        n[0] += 1
        live.append(tx(c, ("INSERT INTO exercise_sessions (member_id,exercise_id,start_time,last_active_at,total_reps,status) VALUES (%s,%s,NOW(),NOW(),0,'IN_PROGRESS')", (1 + n[0] % 9000, ex))))

    def stop(c):
        if len(live) <= 100:
            return
        i = live.pop(0)
        tx(c, ("UPDATE exercise_sessions SET status='COMPLETED', end_time=NOW(), total_reps=30 WHERE id=%s", (i,)),
           ("INSERT INTO outbox_events (aggregate_type,aggregate_id,event_type,payload) VALUES ('SESSION',%s,'STOP_ANALYSIS',%s)", (i, json.dumps({"sessionId": i}))))

    def beat(c):
        n[0] += 1
        if len(live) > 50:
            tx(c, ("UPDATE exercise_sessions SET last_active_at=NOW() WHERE id=%s", (live[len(live) // 2 + n[0] % 40],)))

    def claim(c):
        c.begin()
        ids = [r[0] for r in q(c, "SELECT * FROM outbox_events WHERE status='PENDING' AND event_type IN ('STOP_ANALYSIS','REATTACH_ANALYSIS','PUSH_NOTIFICATION','SESSION_COMPLETED') "
                                  "AND (next_retry_at IS NULL OR next_retry_at <= NOW()) ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED")]
        if ids:
            q(c, "UPDATE outbox_events SET status='PROCESSING', locked_by='lab', lock_expires_at=NOW()+INTERVAL 60 SECOND WHERE id IN %s", (ids,))
            claimed.append(ids)
        c.commit()

    def sent(c):
        while claimed:
            tx(c, ("UPDATE outbox_events SET status='SENT', sent_at=NOW(), locked_by=NULL, lock_expires_at=NULL WHERE id IN %s", (claimed.pop(0),)))

    def active(c):
        q(c, "SELECT s.id, s.start_time, s.last_active_at, s.member_id, e.name, e.expected_duration_minutes FROM exercise_sessions s JOIN exercises e ON e.id=s.exercise_id WHERE s.status='IN_PROGRESS'")

    def monitor():
        m, f, cpu0 = conn(), open(d / "metrics.tsv", "w", buffering=1), None
        g = open(d / "latency.tsv", "w", buffering=1)
        q(m, "SET GLOBAL innodb_monitor_enable='trx_rseg_history_len'")
        i, due = 0, time.time()
        while not halt.is_set():
            hist = q(m, "SELECT count FROM information_schema.innodb_metrics WHERE name='trx_rseg_history_len'")[0][0]
            old = q(m, "SELECT COALESCE(MAX(TIMESTAMPDIFF(SECOND,trx_started,NOW())),0) FROM information_schema.innodb_trx")[0][0]
            undo = sum(p.stat().st_size for p in (W / "run/mysql").glob("undo_*")) >> 20
            v = list(map(int, open("/proc/stat").readline().split()[1:]))
            cpu = 100 * (1 - (v[3] + v[4] - cpu0[3] - cpu0[4]) / max(1, sum(v) - sum(cpu0))) if cpu0 else 0
            cpu0 = v
            t = time.time()
            f.write(f"{t:.1f}\t{hist}\t{old}\t{undo}\t{cpu:.0f}\t{len(live)}\n")
            i += 1
            if i % 10 == 0:
                with lock:
                    snap, bad = dict(lat), dict(errs)
                    lat.clear()
                    errs.clear()
                for name, x in snap.items():
                    x.sort()
                    g.write(f"{t:.1f}\t{name}\t{len(x)}\t{x[len(x) // 2]:.2f}\t{x[int(len(x) * .95)]:.2f}\t{x[-1]:.2f}\n")
                for e, z in bad.items():
                    log("error", f"{z} {e}")
            due += 1
            time.sleep(max(0, due - time.time()))

    q(c, "INSERT INTO outbox_events (aggregate_type,aggregate_id,event_type,payload,status,sent_at) WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x WHERE i<1000) SELECT 'SESSION',i,'STOP_ANALYSIS','{}','SENT',NOW() FROM x")
    for _ in range(110):
        start(c)
    pool = [conn() for _ in range(10)]  # 접속 풀의 노는 접속 — 찾을 때 이것과 헷갈리면 안 된다
    for name, fn, r in (("start", start, starts), ("stop", stop, starts * 1.05), ("beat", beat, beats), ("claim", claim, 1), ("sent", sent, 5), ("active", active, 1)):
        loop(r, fn, name)
    mon = threading.Thread(target=monitor, daemon=True)
    mon.start()
    log("start")
    time.sleep(PRE)
    if mins:
        z = conn()
        z.begin()
        q(z, "SELECT COUNT(*) FROM users")
        me = z.thread_id()
        log("open", me)
    time.sleep(watch * MIN)
    if mins:
        top = q(c, FIND)
        log("found", json.dumps([list(map(str, r)) for r in top]))
        q(c, f"KILL {top[0][0]}")
        log("killed", f"{top[0][0]} {'맞음' if top[0][0] == me else '틀림'}")
    else:
        log("killed", "대조군")
    time.sleep(POST)
    halt.set()
    mon.join()
    log("end", q(c, "SELECT COUNT(*) FROM outbox_events")[0][0])
    (d / "rows.txt").write_text(str(q(c, "SELECT status, COUNT(*) FROM outbox_events GROUP BY status")))
    sh(f"docker rm -f {C}; rm -rf {W}/run")
    (d / "DONE").touch()


main(sys.argv[1], sys.argv[2])
