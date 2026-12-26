"""B7 조회를 복제본으로 보내면 방금 저장한 기록이 안 보이나 (이슈 1208) — 시험용 EC2(t3.medium) 한 대에 원본·복제본 MySQL 8.4.13 을 띄운다. root 로 돌린다.

    python3 rig.py base
    python3 rig.py <지연>-<대책> <판>
지연: 0(그대로) · 100 · 1000(ms, 원본 → 복제본 패킷만 늦춘다) · stall(10초마다 5초씩 복제본의 적용이 멈춘다 — 큰 트랜잭션·과부하 흉내)
대책:
  source   모든 조회를 원본으로 — 대조군
  replica  모든 조회를 복제본으로
  sticky   그 사용자가 쓴 지 2초 안이면 원본, 아니면 복제본
  gtid     저장 직후 원본에서 GTID 위치를 받아 두고, 복제본이 거기까지 따라올 때까지 최대 1초 기다린 뒤 조회. 못 따라오면 원본
한 판 60초, 사용자 100명, 초당 30건. 한 건 = 저장(커밋) → 정한 시간 뒤 같은 사용자가 조회.
  새 기록: 운동 종료 + 리포트 저장 → 리포트 조회(없으면 «안 보임»)   고친 값: 운동 횟수 수정 → 조회(예전 값이면 «옛 값»)
저장 → 조회 간격은 0·50·300·1500·2500ms 를 돌아가며 쓴다(2500 은 sticky 의 2초를 넘기는 경우). 조회 시간은 조회를 시작해서 값을 받기까지다(gtid 는 대기를 포함).
Claude 선택(사용자 미확정): 부하, 간격 다섯 가지, sticky 2초, gtid 대기 상한 1초, stall 모양, 5판.
"""
import json, queue, sys, threading, time
from pathlib import Path

import pymysql

sys.path.insert(0, str(Path(__file__).parent.parent / "b1-table-restore"))
from rig import PW, REPO, q, sh  # noqa: E402

W = Path("/root/b7")
OUT, WAITS = W / "out", (0, 50, 300, 1500, 2500)
S, R = "b7-src", "b7-rep"


def conn(port, db="shadowfit"):
    return pymysql.connect(host="127.0.0.1", port=port, user="root", password=PW, database=db, autocommit=True, charset="utf8mb4")


def up(name, port, sid, data):
    sh(f"docker run -d --name {name} --network b7 --stop-timeout 60 -p 127.0.0.1:{port}:3306 -e MYSQL_ROOT_PASSWORD={PW} -e TZ=Asia/Seoul -v {data}:/var/lib/mysql "
       f"-v {REPO}/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro mysql:8.4.13 --server-id={sid} --gtid-mode=ON --enforce-gtid-consistency=ON "
       f"--character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=256M")
    for _ in range(180):
        try:
            return conn(port)
        except Exception:
            time.sleep(1)
    raise RuntimeError(f"{name} 이 뜨지 않았다")


def base():
    OUT.mkdir(parents=True, exist_ok=True)
    sh("modprobe sch_netem")
    sh(f"docker network inspect b7 >/dev/null 2>&1 || docker network create b7; docker rm -f {S} {R}; rm -rf {W}/base; mkdir -p {W}/base {W}/mnt; L=$(losetup -f --show /root/a1/base.img); mount $L {W}/mnt; "
       f"cp -a {W}/mnt/mysql {W}/base/; umount {W}/mnt; losetup -d $L; rm -f {W}/base/mysql/auto.cnf")
    c = up(S, 3311, 1, W / "base/mysql")
    q(c, "INSERT INTO users (id,email,password,username) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<100) SELECT 5000+i, CONCAT('b7-',i,'@lab.invalid'), 'x', CONCAT('b7u',i) FROM n")
    q(c, "INSERT INTO exercise_sessions (id,member_id,exercise_id,start_time,status,total_reps) SELECT id, id, (SELECT MIN(id) FROM exercises), NOW(), 'COMPLETED', 0 FROM users WHERE id > 5000")
    q(c, "CREATE USER 'repl'@'%' IDENTIFIED BY 'rigonly'")
    q(c, "GRANT REPLICATION SLAVE ON *.* TO 'repl'@'%'")
    q(c, "RESET BINARY LOGS AND GTIDS")
    sh(f"docker stop {S}; docker rm {S}; rm -f {W}/base/mysql/auto.cnf")
    (OUT / "manifest.txt").write_text(sh(f"git -C {REPO} rev-parse HEAD; uname -r; free -m | sed -n 2p"))


def main(arm, k):
    delay, how = arm.split("-")
    d = OUT / f"{arm}-{k}"
    d.mkdir(parents=True)
    sh(f"docker rm -f {S} {R}", check=False)
    sh(f"rm -rf {W}/s {W}/r; mkdir -p {W}/s {W}/r; cp -a --reflink=always {W}/base/mysql {W}/s/; cp -a --reflink=always {W}/base/mysql {W}/r/")
    src, rep = up(S, 3311, 1, W / "s/mysql"), up(R, 3312, 2, W / "r/mysql")
    q(rep, f"CHANGE REPLICATION SOURCE TO SOURCE_HOST='{S}', SOURCE_USER='repl', SOURCE_PASSWORD='rigonly', SOURCE_AUTO_POSITION=1, GET_SOURCE_PUBLIC_KEY=1")
    q(rep, "START REPLICA")
    ex = q(src, "SELECT MIN(id) FROM exercises")[0][0]
    if delay in ("100", "1000"):  # 복제본으로 가는 패킷만 늦춘다. 앱의 연결은 그대로다
        ip = sh(f"docker inspect -f '{{{{range .NetworkSettings.Networks}}}}{{{{.IPAddress}}}}{{{{end}}}}' {R}")
        ns = f"nsenter -t $(docker inspect -f '{{{{.State.Pid}}}}' {S}) -n tc"
        sh(f"{ns} qdisc add dev eth0 root handle 1: prio; {ns} qdisc add dev eth0 parent 1:3 handle 30: netem limit 100000 delay {delay}ms; "
           f"{ns} filter add dev eth0 parent 1:0 protocol ip prio 1 u32 match ip dst {ip}/32 flowid 1:3")
    # 따라오는지, 지연이 정말 그만큼인지 먼저 잰다
    lag = []
    for i in range(6):
        q(src, "UPDATE exercise_sessions SET total_reps=%s WHERE id=5001", (-1 - i,))
        a = time.time()
        while q(rep, "SELECT total_reps FROM exercise_sessions WHERE id=5001")[0][0] != -1 - i:
            if time.time() - a > 30:
                raise RuntimeError(str(q(rep, "SELECT * FROM performance_schema.replication_connection_status")))
            time.sleep(.001)
        lag.append(round((time.time() - a) * 1000, 1))
    q(src, "UPDATE exercise_sessions SET total_reps=0")
    time.sleep(2)
    halt, todo, rows, errs, lock = threading.Event(), queue.Queue(), [], [], threading.Lock()
    last, val = {}, {}

    def stall():
        while not halt.wait(5):
            c = conn(3312)
            q(c, "STOP REPLICA SQL_THREAD")
            halt.wait(5)
            q(c, "START REPLICA SQL_THREAD")

    def worker():
        s, r = conn(3311), conn(3312)
        while True:
            i = todo.get()
            if i is None:
                return
            u, wait, kind = 5001 + i % 100, WAITS[i % 5], "새 기록" if i // 5 % 2 else "고친 값"
            try:
                a = time.time()
                s.begin()
                with s.cursor() as x:
                    if kind == "새 기록":
                        x.execute("INSERT INTO exercise_sessions (member_id,exercise_id,start_time,end_time,status,total_reps) VALUES (%s,%s,NOW(),NOW(),'COMPLETED',30)", (u, ex))
                        sid = x.lastrowid
                        x.execute("INSERT INTO session_reports (member_id,session_id,summary,updated_at) VALUES (%s,%s,'새 리포트',NOW())", (u, sid))
                    else:
                        with lock:
                            val[u] = v = val.get(u, 0) + 1
                        x.execute("UPDATE exercise_sessions SET total_reps=GREATEST(total_reps,%s) WHERE id=%s", (v, u))
                s.commit()
                b = last[u] = time.time()
                pos = q(s, "SELECT @@GLOBAL.gtid_executed")[0][0] if how == "gtid" else None
                g = time.time()
                time.sleep(max(0, b + wait / 1000 - time.time()))
                t, c, where = time.time(), r, "복제본"
                if how == "source" or how == "sticky" and t - last[u] < 2:
                    c, where = s, "원본"
                elif how == "gtid" and q(r, "SELECT WAIT_FOR_EXECUTED_GTID_SET(%s, 1)", (pos,))[0][0]:
                    c, where = s, "원본"
                if kind == "새 기록":
                    bad = not q(c, "SELECT id, summary, detailed_analysis FROM session_reports WHERE session_id=%s", (sid,))
                else:
                    bad = q(c, "SELECT total_reps FROM exercise_sessions WHERE id=%s", (u,))[0][0] < v
                e = time.time()
                with lock:
                    rows.append((f"{a:.3f}", kind, wait, where, int(bad), f"{(e - t) * 1000:.2f}", f"{(b - a) * 1000:.2f}", f"{(g - b) * 1000:.2f}"))
            except Exception as x:
                errs.append(str(x)[:150])
                s, r = conn(3311), conn(3312)

    th = [threading.Thread(target=worker, daemon=True) for _ in range(80)]
    [x.start() for x in th]
    if delay == "stall":
        threading.Thread(target=stall, daemon=True).start()
    t0 = time.time()
    for i in range(1800):
        time.sleep(max(0, t0 + i / 30 - time.time()))
        todo.put(i)
    [todo.put(None) for _ in th]
    [x.join(20) for x in th]
    halt.set()
    (d / "ops.tsv").write_text("\n".join("\t".join(map(str, r)) for r in rows))
    (d / "info.json").write_text(json.dumps({"재본 지연 ms": lag, "오류": errs[:20], "오류 수": len(errs), "건수": len(rows)}, ensure_ascii=False))
    print(time.strftime("%T"), f"{arm}-{k}", "지연", lag, "건수", len(rows), "안 맞음", sum(r[4] for r in rows), "오류", len(errs), flush=True)
    sh(f"docker rm -f {S} {R}; rm -rf {W}/s {W}/r")
    (d / "DONE").touch()


base() if sys.argv[1] == "base" else main(sys.argv[1], sys.argv[2])
