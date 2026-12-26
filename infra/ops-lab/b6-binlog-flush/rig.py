"""B6 binlog 를 넘기는 순간 쓰기가 얼마나 멈추나 (이슈 1207) — 시험용 EC2(t3.medium) 한 대에서 root 로 돌린다.

    python3 rig.py base
    python3 rig.py <none|flush|purge|ship>-<w9|w90|w200>-<주기 초> <판>
none   아무것도 안 한다. 같은 시각에 SELECT 1 만 보내 «FLUSH 가 없었을 때의 같은 창» 을 만든다 — 대조군
flush  FLUSH BINARY LOGS 만
purge  3초 앞에 FLUSH 해 둔 뒤 PURGE BINARY LOGS(지난 파일 지우기)만 잰다
ship   운영의 ship-binlogs.sh 를 그대로(FLUSH + 닫힌 파일 읽어 올리기. 올리기는 S3 대신 파일을 끝까지 읽기만 한다)
w<n>   초당 커밋 수. 한 커밋 = 좌표 5행(약 11KB) + last_active_at 갱신. w9 는 결정 문서의 가정 피크(초당 45행). 400 은 점검 판에서 대조군부터 밀려(p99 864ms) 뺐다
한 판: 20초 예열 → 주기마다 한 번씩 → 끝. 주기 6초는 30번, 300초(운영 주기)는 5번.
Claude 선택(사용자 미확정): 부하 세 단계, 주기 6초로 줄여 여러 번 본 것, 접속 16개, 5판.
"""
import json, os, random, subprocess, sys, threading, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "b1-table-restore"))
from rig import C, PW, REPO, conn, q, sh, up  # noqa: E402

W = Path("/root/b6")
OUT, DATA = W / "out", W / "run/mysql"


def base():
    OUT.mkdir(parents=True, exist_ok=True)
    sh(f"docker rm -f {C}; rm -rf {W}/base; mkdir -p {W}/base {W}/mnt; L=$(losetup -f --show /root/a1/base.img); mount $L {W}/mnt; cp -a {W}/mnt/mysql {W}/base/; umount {W}/mnt; losetup -d $L")
    up(W / "base/mysql")
    c = conn()
    q(c, "DELETE FROM users WHERE id > 1000000")
    q(c, "INSERT INTO users (id,email,password,username) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<500) SELECT 5000+i, CONCAT('b6-',i,'@lab.invalid'), 'x', CONCAT('b6u',i) FROM n")
    q(c, "INSERT INTO exercise_sessions (id,member_id,exercise_id,start_time,status) SELECT id, id, (SELECT MIN(id) FROM exercises), NOW(), 'IN_PROGRESS' FROM users WHERE id > 5000")
    v = q(c, "SELECT @@sync_binlog, @@innodb_flush_log_at_trx_commit, @@max_binlog_size, @@binlog_format, @@version")
    sh(f"docker stop {C}; docker rm {C}")
    (OUT / "manifest.txt").write_text(json.dumps({"head": sh(f"git -C {REPO} rev-parse HEAD"), "설정": str(v), "메모리": sh("free -m | sed -n 2p")}, ensure_ascii=False))


def main(arm, k):
    how, load, every = arm.split("-")
    rate, every = int(load[1:]), int(every)
    times = 30 if every < 60 else 5
    d = OUT / f"{arm}-{k}"
    d.mkdir(parents=True)
    sh(f"docker rm -f {C}", check=False)
    sh(f"rm -rf {W}/run {W}/state; mkdir -p {W}/run {W}/bin; cp -a --reflink=always {W}/base/mysql {W}/run/")
    (W / "bin/aws").write_text("#!/usr/bin/env bash\ncat \"$3\" > /dev/null\n")  # aws s3 cp <파일> <주소> 자리
    (W / "bin/aws").chmod(0o755)
    up(DATA)
    pose = json.dumps([{"x": round(.31 + i / 90, 5), "y": round(.12 + i / 45, 5), "z": -0.10234, "v": 0.98765} for i in range(33)])
    halt, t0, n, lock = threading.Event(), time.time() + 2, [0], threading.Lock()
    rows, errs = [], []

    def worker():
        c = conn()
        while not halt.is_set():
            with lock:
                i = n[0]
                n[0] += 1
            due = t0 + i / rate
            while due > time.time():
                if halt.is_set():
                    return
                time.sleep(min(.5, max(0, due - time.time())))
            s = 5001 + i % 500
            try:
                a = time.time()
                c.begin()
                with c.cursor() as x:
                    x.execute("INSERT INTO pose_data (session_id,rep_number,timestamp_sec,joint_coordinates,sync_rate,created_at) VALUES " + ",".join(["(%s,%s,%s,%s,80,NOW())"] * 5),
                              [v for f in range(5) for v in (s, i // 500 % 40, i + f / 10, pose)])
                    x.execute("UPDATE exercise_sessions SET last_active_at=NOW() WHERE id=%s", (s,))
                b = time.time()
                c.commit()
                e = time.time()
                rows.append((due, a, b, e))
            except Exception as x:
                errs.append(f"{time.time():.3f}\t{str(x)[:150]}")
                c = conn()

    th = [threading.Thread(target=worker, daemon=True) for _ in range(16)]
    [t.start() for t in th]
    ctl, ev = conn(), open(d / "flush.tsv", "w", buffering=1)
    start = t0 + 20
    for j in range(times):
        at = start + j * every + (0 if every > 60 else random.Random(j).random())  # 초의 같은 자리에만 걸리지 않게
        time.sleep(max(0, at - time.time()))
        size = q(ctl, "SHOW BINARY LOG STATUS")[0][1]
        if how == "purge":
            q(ctl, "FLUSH BINARY LOGS")
            time.sleep(3)
            now = q(ctl, "SHOW BINARY LOG STATUS")[0][0]
        a = time.time()
        if how == "none":
            q(ctl, "SELECT 1")
        elif how == "purge":
            q(ctl, f"PURGE BINARY LOGS TO '{now}'")
        elif how == "flush":
            q(ctl, "FLUSH BINARY LOGS")
        else:
            env = {**os.environ, "PATH": f"{W}/bin:" + os.environ["PATH"], "BACKUP_S3_URI": "s3://lab/mysql", "MYSQL_DATA_DIR": str(DATA), "MYSQL_CONTAINER": C, "STATE_DIR": f"{W}/state"}
            r = subprocess.run(["bash", str(REPO / "infra/host/db/ship-binlogs.sh")], env=env, capture_output=True, text=True)
            if r.returncode:
                raise RuntimeError(r.stderr[-300:])
        ev.write(f"{a:.4f}\t{time.time():.4f}\t{size}\n")
    time.sleep(every if every < 60 else 20)
    halt.set()
    [t.join(10) for t in th]
    with open(d / "commits.tsv", "w") as f:
        for r in sorted(rows):
            f.write("\t".join(f"{x - t0:.4f}" for x in r) + "\n")
    (d / "t0").write_text(f"{t0:.4f}")
    (d / "errors.txt").write_text("\n".join(errs))
    print(time.strftime("%T"), f"{arm}-{k}", len(rows), "커밋, 오류", len(errs), "최대", round(max(r[3] - r[0] for r in rows) * 1000), "ms", flush=True)
    sh(f"gzip {d}/commits.tsv; docker rm -f {C}; rm -rf {W}/run")
    (d / "DONE").touch()


base() if sys.argv[1] == "base" else main(sys.argv[1], sys.argv[2])
