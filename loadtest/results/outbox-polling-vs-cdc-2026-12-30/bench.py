"""E31 (#1455): 아웃박스를 1초마다 읽는 방식과 binlog 를 읽는 방식(CDC)을 비교한다. 가짜 데이터, 로컬 MySQL 전용.

    python bench.py speed | memory | batch | crash | purge | ddl | snapshot

CDC 쪽은 Debezium 이 아니라 python-mysql-replication 으로 만든 작은 읽기 프로그램이다. 원리(binlog 를 순서대로 읽고 어디까지
읽었는지 저장)는 같지만 메모리와 재시작 시간은 Debezium 의 값이 아니다.
"""
import json
import os
import random
import statistics
import subprocess
import sys
import time
from pathlib import Path

import pymysql

CONN = dict(host="127.0.0.1", port=13307, user="root", password="root")
DB = "lab31"
HERE = Path(__file__).resolve().parent
BATCH = int(os.environ.get("LAB_BATCH", 20))      # 운영 기본값 20
STATE = Path(os.environ.get("LAB_STATE", HERE / "state"))
DDL = """CREATE TABLE outbox_events (id BIGINT PRIMARY KEY AUTO_INCREMENT, aggregate_type VARCHAR(30) NOT NULL, aggregate_id BIGINT NOT NULL,
  event_type VARCHAR(50) NOT NULL, payload JSON NOT NULL, status VARCHAR(20) NOT NULL, retry_count INT NOT NULL DEFAULT 0, next_retry_at DATETIME(6) NULL,
  locked_by VARCHAR(100) NULL, lock_expires_at DATETIME(6) NULL, sent_at DATETIME(6) NULL, created_at DATETIME(6) NOT NULL,
  KEY idx_outbox_dispatch (status, next_retry_at))"""
INSERT = ("INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload, status, created_at) "
          "VALUES ('SESSION', %s, 'STOP_ANALYSIS', %s, 'PENDING', NOW(6))")


def connect(db=DB):
    return pymysql.connect(database=db, autocommit=True, **CONN)


def reset():
    c = connect(None)
    with c.cursor() as q:
        q.execute(f"DROP DATABASE IF EXISTS {DB}")
        q.execute(f"CREATE DATABASE {DB}")
    c = connect()
    c.cursor().execute(DDL)
    STATE.mkdir(exist_ok=True)
    for f in STATE.glob("*"):
        f.unlink()
    return c


def one(c, sql, args=None):
    with c.cursor() as q:
        q.execute(sql, args)
        return q.fetchone()


def position(c):
    r = one(c, "SHOW BINARY LOG STATUS")
    return r[0], int(r[1])


# ── 받는 쪽: 파일에 «번호 받은시각» 한 줄. 실제 전달(HTTP)은 양쪽에 똑같이 들어가는 비용이라 뺐다 ──
def deliver(out, ids):
    now = time.time()
    out.write("".join(f"{i} {now:.6f}\n" for i in ids))
    out.flush()


def poller():
    """AbstractOutboxPublisher 의 한 바퀴: 선점 BATCH건 → 전달 → «보냄» 기록, 1초마다. 다 못 비워도 한 바퀴에 BATCH건이다."""
    c = pymysql.connect(database=DB, autocommit=False, **CONN)
    q = c.cursor()
    out = open(STATE / "out", "a")
    while True:
        started = time.time()
        q.execute("SELECT id FROM outbox_events WHERE status='PROCESSING' AND event_type IN ('STOP_ANALYSIS') AND lock_expires_at <= NOW(6) ORDER BY id LIMIT %s FOR UPDATE SKIP LOCKED", (BATCH,))
        q.fetchall(); c.commit()
        q.execute("SELECT id FROM outbox_events WHERE status='PENDING' AND event_type IN ('STOP_ANALYSIS') AND (next_retry_at IS NULL OR next_retry_at <= NOW(6)) "
                  "ORDER BY id LIMIT %s FOR UPDATE SKIP LOCKED", (BATCH,))
        ids = [r[0] for r in q.fetchall()]
        if ids:
            marks = ",".join(map(str, ids))
            q.execute(f"UPDATE outbox_events SET status='PROCESSING', locked_by='p', lock_expires_at=NOW(6) + INTERVAL 60 SECOND WHERE id IN ({marks})")
        c.commit()
        if ids:
            deliver(out, ids)
            q.execute(f"UPDATE outbox_events SET status='SENT', sent_at=NOW(6) WHERE id IN ({marks})")
            c.commit()
        time.sleep(max(0, 1 - (time.time() - started)))


def cdc(save_every=20):
    """binlog 에서 INSERT 만 골라 전달한다. 전달한 뒤에 위치를 저장하므로 죽으면 다시 보낼 수는 있어도 빠지지는 않는다."""
    from pymysqlreplication import BinLogStreamReader
    from pymysqlreplication.event import XidEvent
    from pymysqlreplication.row_event import WriteRowsEvent
    pos_file = STATE / "pos"
    file, pos = json.loads(pos_file.read_text())
    stream = BinLogStreamReader(connection_settings=CONN, server_id=3100, blocking=True, resume_stream=True, log_file=file, log_pos=pos,
                                only_schemas=[DB], only_tables=["outbox_events"], only_events=[WriteRowsEvent, XidEvent])
    out = open(STATE / "out", "a")
    since = 0
    for e in stream:
        if isinstance(e, WriteRowsEvent):
            ids = [r["values"]["id"] for r in e.rows]
            deliver(out, ids)
            since += len(ids)
        elif since >= save_every or save_every == 1:   # 트랜잭션이 끝난 자리에서만 저장한다
            tmp = pos_file.with_suffix(".tmp")
            tmp.write_text(json.dumps([stream.log_file, stream.log_pos]))
            os.replace(tmp, pos_file)
            since = 0


def spawn(role):
    return subprocess.Popen([sys.executable, __file__, role], stderr=open(STATE / f"{role}.err", "a"))


def received():
    f = STATE / "out"
    got = {}
    n = 0
    for line in (f.read_text().splitlines() if f.exists() else []):
        i, at = line.split()
        n += 1
        got.setdefault(int(i), float(at))
    return got, n


def produce(c, rate, seconds):
    """초당 rate 건. 커밋한 시각을 번호마다 남긴다."""
    sent = {}
    q = c.cursor()
    start = time.time()
    for k in range(int(rate * seconds)):
        wait = start + k / rate - time.time()
        if wait > 0:
            time.sleep(wait)
        q.execute(INSERT, (k, '{"sessionId": 1, "reason": "USER"}'))
        sent[q.lastrowid] = time.time()
    return sent


def status(c):
    with c.cursor() as q:
        q.execute("SHOW GLOBAL STATUS WHERE Variable_name IN ('Questions','Innodb_rows_read','Innodb_data_fsyncs','Com_commit','Bytes_sent')")
        return {k: int(v) for k, v in q.fetchall()}


def rss(pid):
    """윈도의 가상환경 파이썬은 진짜 인터프리터를 자식으로 띄운다 — 둘을 더한다."""
    if os.name != "nt":
        return next(int(l.split()[1]) for l in Path(f"/proc/{pid}/status").read_text().splitlines() if l.startswith("VmRSS")) / 1024
    out = subprocess.run(["powershell", "-NoProfile", "-c", f"(Get-CimInstance Win32_Process -Filter 'ProcessId={pid} OR ParentProcessId={pid}' "
                          "| Measure-Object WorkingSetSize -Sum).Sum"], capture_output=True, text=True).stdout
    return int(out.strip() or 0) / 1048576


def wait_for(count, limit):
    end = time.time() + limit
    while time.time() < end and len(received()[0]) < count:
        time.sleep(0.2)


def run(role, rate, seconds=8):
    c = reset()
    (STATE / "pos").write_text(json.dumps(position(c)))
    p = spawn(role)
    time.sleep(2.5)                      # 뜨는 시간은 빼고 잰다
    before = status(c)
    began = time.time()
    sent = produce(c, rate, seconds)
    took = time.time() - began           # 밀리면 seconds 보다 길어진다 — 초당 값은 실제 걸린 시간으로 나눈다
    after = status(c)
    backlog = len(sent) - len(received()[0])
    wait_for(len(sent), 15 if role == "cdc" else min(15, len(sent) / 20 + 3))
    mem = rss(p.pid)
    p.terminate(); p.wait()
    got, n = received()
    lat = sorted((got[i] - t) * 1000 for i, t in sent.items() if i in got)
    d = {k: after[k] - before[k] for k in before}
    return dict(p50=statistics.median(lat), p95=lat[int(len(lat) * .95) - 1], left=backlog, missing=len(sent) - len(lat), dup=n - len(got),
                q=(d["Questions"] - len(sent)) / took, read=d["Innodb_rows_read"] / took, fsync=d["Innodb_data_fsyncs"] / took, mem=mem, rate=len(sent) / took)


def speed():
    for rate in map(int, sys.argv[2:] or (1, 20, 100)):
        got = {"poller": [], "cdc": []}
        for _ in range(3):                 # A-B-B-A × 3 = 각 6회
            for role in ("poller", "cdc", "cdc", "poller"):
                got[role].append(run(role, rate))
        for role, rs in got.items():
            m = lambda k: statistics.median(r[k] for r in rs)
            r = lambda k: f"{m(k):.0f} ({min(x[k] for x in rs):.0f}~{max(x[k] for x in rs):.0f})"
            print(f"초당 {rate:>3} {role:<6} 실제 {r('rate')}/초 · 전달 p50 {r('p50')}ms · p95 {r('p95')}ms · 끝날 때 밀림 {r('left')} · 전달기 쿼리/초 {m('q'):.1f} · "
                  f"읽은 줄/초 {m('read'):.0f} · fsync/초 {m('fsync'):.0f} · 전달기 메모리 {m('mem'):.0f}MB · 끝까지 안 온 것 {sum(x['missing'] for x in rs)} · 중복 {sum(x['dup'] for x in rs)}", flush=True)


def memory():
    for role in ("poller", "cdc"):
        print(role, " ".join(f"{run(role, 20, 4)['mem']:.0f}MB" for _ in range(3)), flush=True)


def batch():
    """폴링에서 한 번에 읽는 수만 바꾼다. LAB_BATCH 는 발행기 프로세스가 물려받는다."""
    for rate in (100, 300):
        for size in (20, 200, 1000):
            os.environ["LAB_BATCH"] = str(size)
            rs = [run("poller", rate) for _ in range(5)]
            m = lambda k: statistics.median(r[k] for r in rs)
            print(f"초당 {rate} 한 번에 {size:>4}건: 실제 {m('rate'):.0f}/초 · 전달 p50 {m('p50'):.0f}ms · p95 {m('p95'):.0f}ms · 끝날 때 밀림 {m('left'):.0f} · 끝까지 안 온 것 {sum(r['missing'] for r in rs)}", flush=True)


def crash():
    """초당 50건을 넣는 동안 읽기 프로그램을 강제로 끝내고(2초 멈춤) 다시 띄운다."""
    for t in range(3):
        c = reset()
        (STATE / "pos").write_text(json.dumps(position(c)))
        p = spawn("cdc"); time.sleep(2.5)
        import threading
        sent = {}
        th = threading.Thread(target=lambda: sent.update(produce(connect(), 50, 12))); th.start()
        time.sleep(3 + random.Random(t).random() * 2)
        p.kill(); p.wait(); time.sleep(2)
        back = time.time(); p = spawn("cdc")
        th.join(); wait_for(len(sent), 15)
        p.kill(); p.wait()
        got, n = received()
        first = min(at for at in got.values() if at > back) - back
        print(f"강제 종료 {t + 1}회차: 넣은 것 {len(sent)} · 빠짐 {len(sent.keys() - got.keys())} · 두 번 온 것 {n - len(got)} · 다시 띄우고 첫 전달까지 {first:.1f}초", flush=True)


def purge():
    """멈춘 사이에 binlog 가 지워진다. 표에 남은 PENDING 으로 다시 맞춘다."""
    for t in range(3):
        c = reset()
        (STATE / "pos").write_text(json.dumps(position(c)))
        p = spawn("cdc"); time.sleep(2.5)
        a = produce(c, 50, 2); wait_for(len(a), 5)
        p.kill(); p.wait()
        b = produce(c, 50, 2)
        q = c.cursor(); q.execute("FLUSH BINARY LOGS"); q.execute("PURGE BINARY LOGS TO %s", (position(c)[0],))
        (STATE / "cdc.err").write_text("")
        p = spawn("cdc")
        try:
            code = p.wait(10)
        except subprocess.TimeoutExpired:
            code = "계속 떠 있음"; p.kill(); p.wait()
        err = (STATE / "cdc.err").read_text(errors="replace").strip().splitlines()[-1:]
        lost = len((a.keys() | b.keys()) - received()[0].keys())
        # 다시 맞추기: 지금 위치를 먼저 적고, 표에서 아직 안 보낸 것을 읽어 보낸 뒤, 적어 둔 위치부터 이어 읽는다
        (STATE / "pos").write_text(json.dumps(position(c)))
        mid = produce(c, 50, .4)           # 다시 맞추는 사이에 들어온 것
        done = received()[0].keys()
        q.execute("SELECT id FROM outbox_events ORDER BY id")
        with open(STATE / "out", "a") as out:
            deliver(out, [r[0] for r in q.fetchall() if r[0] not in done])
        p = spawn("cdc"); time.sleep(2)
        d = produce(c, 50, 1); allids = a.keys() | b.keys() | mid.keys() | d.keys()
        wait_for(len(allids), 8); p.kill(); p.wait()
        got, n = received()
        print(f"binlog 지워짐 {t + 1}회차: 다시 띄운 결과 «{code}» {err} · 못 받은 것 {lost} → 다시 맞춘 뒤 빠짐 {len(allids - got.keys())} · 두 번 {n - len(got)}", flush=True)


def ddl():
    for t in range(3):
        c = reset()
        (STATE / "pos").write_text(json.dumps(position(c)))
        p = spawn("cdc"); time.sleep(2.5)
        q = c.cursor(); sent = {}
        for sql in ("ALTER TABLE outbox_events ADD COLUMN extra VARCHAR(20) NULL AFTER aggregate_id", "ALTER TABLE outbox_events DROP COLUMN locked_by", None):
            sent.update(produce(c, 50, 1))
            if sql:
                q.execute(sql)
        # 멈춘 사이에 표가 또 바뀐 경우: 옛 모양의 줄을 새 모양의 표를 보고 읽게 된다
        wait_for(len(sent), 5); p.kill(); p.wait()
        sent.update(produce(c, 50, 1)); q.execute("ALTER TABLE outbox_events DROP COLUMN extra"); sent.update(produce(c, 50, 1))
        p = spawn("cdc"); wait_for(len(sent), 8); alive = p.poll() is None; p.kill(); p.wait()
        got, n = received()
        print(f"컬럼 바꾸기 {t + 1}회차: 넣은 것 {len(sent)} · 빠짐 {len(sent.keys() - got.keys())} · 없는 번호 {len(got.keys() - sent.keys())} · 두 번 {n - len(got)} · 살아 있음 {alive}", flush=True)


def snapshot():
    """이미 2만 건이 있는 표를 복사하는 동안 계속 들어온다. 위치를 먼저 적고 복사한 뒤 그 위치부터 읽는다."""
    import threading
    for t in range(3):
        c = reset(); q = c.cursor()
        q.execute("SET SESSION cte_max_recursion_depth = 20000")
        q.execute("INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload, status, created_at) "
                  "WITH RECURSIVE n AS (SELECT 1 i UNION ALL SELECT i + 1 FROM n WHERE i < 20000) "
                  "SELECT 'SESSION', i, 'STOP_ANALYSIS', '{\"a\":1}', 'PENDING', NOW(6) FROM n")
        q.execute("SELECT id FROM outbox_events"); old = {r[0] for r in q.fetchall()}
        sent, stop = {}, threading.Event()

        def write():
            w = connect()
            while not stop.is_set():
                sent.update(produce(w, 100, .5))
        th = threading.Thread(target=write); th.start(); time.sleep(.5)
        (STATE / "pos").write_text(json.dumps(position(c)))
        # 여기까지만 복사한다. 끝을 정하지 않으면 새로 들어오는 것을 계속 쫓아가느라 끝나지 않는다(처음에 그랬다)
        top = one(c, "SELECT MAX(id) FROM outbox_events")[0]
        copied, last = 0, 0
        with open(STATE / "out", "a") as out:
            while True:                    # 1000건씩 나눠 읽어 쓰기를 막지 않는다
                q.execute("SELECT id FROM outbox_events WHERE id > %s AND id <= %s ORDER BY id LIMIT 1000", (last, top))
                ids = [r[0] for r in q.fetchall()]
                if not ids:
                    break
                deliver(out, ids); last = ids[-1]; copied += len(ids); time.sleep(.05)
        p = spawn("cdc"); time.sleep(2); stop.set(); th.join()
        allids = old | sent.keys(); wait_for(len(allids), 10); p.kill(); p.wait()
        got, n = received()
        print(f"처음 복사 {t + 1}회차: 복사 {copied} · 복사 앞뒤로 들어온 것 {len(sent)} · 빠짐 {len(allids - got.keys())} · 두 번 {n - len(got)}", flush=True)


if __name__ == "__main__":
    globals()[sys.argv[1]]()
