"""B1 실수로 지운 표를 이후 쓰기를 살린 채 되돌리기 (이슈 1202) — 시험용 EC2(t3.medium) 한 대에서 root 로 돌린다.

    python3 rig.py base               스키마(A1 의 base.img)에 운동 기록 100만 건을 넣고 덤프를 한 번 뜬다
    python3 rig.py run <팔> <판>
팔: until-short · until-long · pos-short · pos-long
    until  지금 문서의 방법. mysql-restore.sh --until 에 DELETE 가 시작된 시각(초)을 준다
    pos    binlog 에서 DELETE 트랜잭션의 시작 위치를 찾아 그 앞까지 재생한다
    두 팔 모두 원본이 아니라 patch() 로 고친 사본을 쓴다 — 원본은 시간대 버그로 --until 이 DELETE 를 지나친다(2026-12-25 확인)
    short·long  지운 뒤 복구를 시작할 때까지 1분·15분
한 판: 쓰기 60초 → WHERE 없는 DELETE(딸린 표까지 연쇄 삭제) → 대기 → 다른 DB 에 직전 상태를 만든다 → 없는 행만 옮긴다 → 대조.
쓰기는 끝까지 멈추지 않는다. 지운 뒤 회원 한 명이 탈퇴한다 — 그 회원의 기록은 되살리면 안 된다.
Claude 선택(사용자 미확정): 행 수, 초당 쓰기 10건, 대기 1·15분, 한 번에 옮기는 5,000건, 대표 좌표는 최근 10% 리포트에만.
"""
import json, random, re, subprocess, sys, threading, time
from pathlib import Path

import pymysql

W, REPO, PW, C = Path("/root/b1"), Path("/root/init"), "rigonly", "b1-mysql"
N, USERS, GONE = 1_000_000, 10_000, 777
OUT = W / "out"
CHILD = [  # 옮기는 순서 = 부모 먼저. (표, 세션 id 를 얻는 식, 딸린 표의 조인)
    ("exercise_sessions", "t.id", ""),
    ("session_reports", "t.session_id", ""),
    ("session_report_poses", "r.session_id", "JOIN {db}.session_reports r ON r.id = t.report_id"),
    ("exercise_session_sets", "t.session_id", ""),
    ("session_feedback_logs", "t.session_id", ""),
    ("exercise_rejected_attempts", "t.session_id", ""),
]


def sh(cmd, check=True, **k):
    r = subprocess.run(cmd, shell=True, executable="/bin/bash", capture_output=True, text=True, **k)
    if check and r.returncode:
        raise RuntimeError(f"{cmd[:120]}\n{r.stdout[-1500:]}\n{r.stderr[-1500:]}")
    return r.stdout.strip()


def conn(db="shadowfit"):
    return pymysql.connect(host="127.0.0.1", port=3307, user="root", password=PW, database=db, autocommit=True, charset="utf8mb4")


def up(data):
    sh(f"docker rm -f {C}", check=False)
    sh(f"docker run -d --name {C} --stop-timeout 120 -p 127.0.0.1:3307:3306 -e MYSQL_ROOT_PASSWORD={PW} -e TZ=Asia/Seoul -v {data}:/var/lib/mysql "
       f"-v {REPO}/mysql/my.cnf:/etc/mysql/conf.d/charset.cnf:ro mysql:8.4.13 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --innodb-buffer-pool-size=1G")
    for _ in range(180):
        try:
            conn().close()
            return
        except Exception:
            time.sleep(1)
    raise RuntimeError("MySQL 이 뜨지 않았다")


def q(c, s, a=None):
    with c.cursor() as k:
        k.execute(s, a)
        return k.fetchall()


def cols(c, t):
    return [r[0] for r in q(c, "SELECT column_name FROM information_schema.columns WHERE table_schema='shadowfit' AND table_name=%s "
                               "AND extra NOT LIKE '%%GENERATED%%' ORDER BY ordinal_position", (t,))]


def fingerprint(c):
    """처음부터 있던 행의 지문. 탈퇴할 회원의 것은 뺀다."""
    out = {}
    for t, sid, j in CHILD:
        cs = ",".join(f"COALESCE(CAST(t.`{x}` AS CHAR),'∅')" for x in cols(c, t))
        r = q(c, f"SELECT COUNT(*), CAST(COALESCE(BIT_XOR(CRC32(CONCAT_WS('|',{cs}))),0) AS CHAR), CAST(COALESCE(SUM(CRC32(CONCAT_WS('|',{cs}))),0) AS CHAR) FROM {t} t {j.format(db='shadowfit')} "
                 f"JOIN exercise_sessions s ON s.id = {sid} WHERE s.id <= {N} AND s.member_id <> {GONE}")[0]
        out[t] = [str(x) for x in r]
    return out


def patch(src):
    """실험용 사본 restore-fix.sh: mysqlbinlog 컨테이너에 시간대를 넘기고(원본은 빠져 있어 --until 이 UTC 로 읽힌다), 위치로도 멈출 수 있게 한다."""
    for a, b in (('  [ -z "$UNTIL" ] || args+=(--stop-datetime="$UNTIL")\n', '  [ -z "${STOP_POS:-}" ] || args+=(--stop-position="$STOP_POS")\n'),
                 ('  docker run --rm ', '-e TZ="$(docker exec "$CONTAINER" printenv TZ || echo UTC)" ')):
        assert src.count(a) == 1
        src = src.replace(a, a + b)
    (W / "restore-fix.sh").write_text(src)


def base():
    W.mkdir(exist_ok=True); OUT.mkdir(exist_ok=True)
    sh(f"docker rm -f {C}; rm -rf {W}/base; mkdir -p {W}/base {W}/mnt; L=$(losetup -f --show /root/a1/base.img); mount $L {W}/mnt; cp -a {W}/mnt/mysql {W}/base/; umount {W}/mnt; losetup -d $L")
    up(W / "base/mysql")
    c = conn()
    ex = q(c, "SELECT MIN(id) FROM exercises")[0][0]
    q(c, "SET cte_max_recursion_depth = 2000000")
    nums = "WITH RECURSIVE n(i) AS (SELECT %d UNION ALL SELECT i+1 FROM n WHERE i < %d) "
    q(c, "DELETE FROM users")
    q(c, f"INSERT INTO users (id,email,password,username) {nums % (1, USERS)} SELECT i, CONCAT('b1-',i,'@lab.invalid'), 'x', CONCAT('b1u',i) FROM n")
    pose = json.dumps([{"x": round(.31 + i / 90, 5), "y": round(.12 + i / 45, 5), "z": -0.10234, "v": 0.98765} for i in range(33)])
    for a in range(1, N, 50_000):
        b = a + 49_999
        n = nums % (a, b)
        q(c, f"INSERT INTO exercise_sessions (id,member_id,exercise_id,start_time,end_time,last_active_at,total_reps,avg_sync_rate,max_sync_rate,min_sync_rate,calories_burned,status,created_at) {n} "
             f"SELECT i, 1+i%{USERS}, {ex}, '2025-12-01'+INTERVAL i*30 SECOND, '2025-12-01'+INTERVAL i*30+600 SECOND, '2025-12-01'+INTERVAL i*30+590 SECOND, 30, 60+i%40, 99, 40, i%1000/10, 'COMPLETED', '2025-12-01'+INTERVAL i*30 SECOND FROM n")
        q(c, f"INSERT INTO session_reports (id,member_id,session_id,summary,detailed_analysis,created_at,updated_at) {n} "
             f"SELECT i, 1+i%{USERS}, i, CONCAT('요약 ',i), JSON_OBJECT('reps',30,'score',i%100,'note',REPEAT('가',40)), '2025-12-01'+INTERVAL i*30+600 SECOND, '2025-12-01'+INTERVAL i*30+600 SECOND FROM n")
        q(c, f"INSERT INTO exercise_session_sets (session_id,set_no,reps,avg_sync_rate,started_sec,ended_sec) {n} SELECT i, s.k, 15, 60+i%40, s.k*100, s.k*100+60 FROM n JOIN (SELECT 1 k UNION ALL SELECT 2) s")
        q(c, f"INSERT INTO session_feedback_logs (session_id,feedback_type,sync_rate_at_trigger,occurred_at{', rep_number' if 'rep_number' in cols(c, 'session_feedback_logs') else ''}) {n} SELECT i, 'KNEE', 55.5, '2025-12-01'+INTERVAL i*30+60 SECOND{', 3' if 'rep_number' in cols(c, 'session_feedback_logs') else ''} FROM n")
        q(c, f"INSERT INTO exercise_rejected_attempts (session_id,attempt_no,reason,sync_rate,timestamp_sec) {n} SELECT i, 1, 'DEPTH_NOT_CONFIRMED', 41.5, 12.345 FROM n WHERE i%5=0")
        if a > N * .9:
            with c.cursor() as k:
                k.execute(f"INSERT INTO session_report_poses (report_id,joint_coordinates) {n} SELECT i, %s FROM n", (pose,))
        print("채움", b, flush=True)
    for t, *_ in CHILD:
        q(c, f"ANALYZE TABLE {t}")
    fp = fingerprint(c)
    (W / "fingerprint.json").write_text(json.dumps(fp))
    size = q(c, "SELECT table_name, ROUND((data_length+index_length)/1048576) FROM information_schema.tables WHERE table_schema='shadowfit' ORDER BY 2 DESC LIMIT 6")
    q(c, "FLUSH BINARY LOGS")
    t = time.time()
    print(sh(f"mkdir -p {W}/dump && MYSQL_CONTAINER={C} BACKUP_DIR={W}/dump bash {REPO}/scripts/backup/mysql-backup.sh"))
    first = re.search(r"LOG_FILE='([^']+)'", sh(f"zcat {W}/dump/*.sql.gz 2>/dev/null | head -60", check=False))[1]
    q(c, "PURGE BINARY LOGS TO '%s'" % first)
    sh(f"docker stop {C}; docker rm {C}")
    src = (REPO / "scripts/backup/mysql-restore.sh").read_text()
    patch(src)
    (OUT / "manifest.txt").write_text(json.dumps({"head": sh(f"git -C {REPO} rev-parse HEAD"), "덤프초": round(time.time() - t), "덤프": sh(f"ls -l {W}/dump/*.gz"),
                                                  "표MB": [list(map(str, x)) for x in size], "지문": fp, "메모리": sh("free -m | sed -n 2p"), "du": sh(f"du -sm {W}/base")}, ensure_ascii=False, indent=1))
    (W / "READY").touch()


class Writer(threading.Thread):
    """초당 10건. 넣기(운동 1건 + 리포트·세트 2·피드백) 8, 방금 넣은 운동 고치기 2. 커밋이 확인된 것만 장부에 적는다."""

    def __init__(self, path, ex):
        super().__init__(daemon=True)
        self.f, self.ex, self.halt = open(path, "w", buffering=1), ex, threading.Event()
        self.mine, self.want = [], {}

    def run(self):
        c, i, rnd = conn(), 0, random.Random(1)
        due = time.time()
        while not self.halt.is_set():
            due = max(due + .1, time.time() - 1)
            time.sleep(max(0, due - time.time()))
            i += 1
            a, op, sid, n, err = time.time(), "ins", None, 1, ""
            try:
                c.begin()
                with c.cursor() as k:
                    if i % 5 == 0 and self.mine:
                        op, sid = "upd", rnd.choice(self.mine[-20:])
                        n = k.execute("UPDATE exercise_sessions SET total_reps=total_reps+1, calories_burned=%s WHERE id=%s", (i % 90000 / 100, sid))
                    else:
                        k.execute("INSERT INTO exercise_sessions (member_id,exercise_id,start_time,total_reps,calories_burned,status) VALUES (%s,%s,NOW(),0,%s,'COMPLETED')", (1000 + i % 5000, self.ex, i % 90000 / 100))
                        sid = k.lastrowid
                        k.execute("INSERT INTO session_reports (member_id,session_id,summary,updated_at) VALUES (%s,%s,'새 기록',NOW())", (1000 + i % 5000, sid))
                        k.executemany("INSERT INTO exercise_session_sets VALUES (%s,%s,15,70,1,2)", [(sid, 1), (sid, 2)])
                        k.execute("INSERT INTO session_feedback_logs (session_id,rep_number,feedback_type,occurred_at) VALUES (%s,1,'KNEE',NOW())", (sid,))
                c.commit()
                if op == "ins":
                    self.mine.append(sid)
            except Exception as e:
                err = str(e)[:120].replace("\t", " ")
                try:
                    c.rollback()
                except Exception:
                    c = conn()
            self.f.write(f"{a:.3f}\t{time.time():.3f}\t{op}\t{sid}\t{i % 90000 / 100}\t{n}\t{err}\n")


def find_delete(c):
    """binlog 에서 exercise_sessions 를 지운 트랜잭션의 시작(Gtid 이벤트)을 찾는다. 새 파일부터 거꾸로."""
    for (name, *_) in reversed(q(c, "SHOW BINARY LOGS")):
        gtid = tid = None
        with pymysql.connect(host="127.0.0.1", port=3307, user="root", password=PW, cursorclass=pymysql.cursors.SSCursor) as s, s.cursor() as k:
            k.execute(f"SHOW BINLOG EVENTS IN '{name}'")
            for _, pos, typ, _, _, info in k:
                if "gtid" in typ.lower():
                    gtid = pos
                elif typ == "Table_map" and "(shadowfit.exercise_sessions)" in info:
                    tid = re.search(r"table_id: (\d+)", info)[1]
                elif typ == "Delete_rows" and tid and f"table_id: {tid}" in info:
                    return name, gtid
    raise RuntimeError("DELETE 를 찾지 못했다")


def move(c, ev):
    """직전 상태(shadowfit_pitr)에서 지금 없는 행만 옮긴다. 탈퇴한 회원의 것은 뺀다. 쓰기를 오래 막지 않게 세션 id 5,000개씩."""
    top = q(c, "SELECT MAX(id) FROM shadowfit_pitr.exercise_sessions")[0][0]
    for t, sid, j in CHILD:
        cs, a, n = ",".join(f"`{x}`" for x in cols(c, t)), time.time(), 0
        pk = [r[0] for r in q(c, "SELECT column_name FROM information_schema.key_column_usage WHERE table_schema='shadowfit' AND table_name=%s AND constraint_name='PRIMARY' ORDER BY ordinal_position", (t,))]
        same = " AND ".join(f"x.`{p}`=t.`{p}`" for p in pk)
        parent = "JOIN shadowfit.users u ON u.id = t.member_id" if t == "exercise_sessions" else f"JOIN shadowfit.exercise_sessions p ON p.id = {sid}"
        for lo in range(0, top + 1, 5000):
            with c.cursor() as k:
                n += k.execute(f"INSERT INTO shadowfit.{t} ({cs}) SELECT {','.join('t.' + x for x in cs.split(','))} FROM shadowfit_pitr.{t} t {j.format(db='shadowfit_pitr')} {parent} "
                               f"WHERE {sid} > {lo} AND {sid} <= {lo + 5000} AND NOT EXISTS (SELECT 1 FROM shadowfit.{t} x WHERE {same})")
        ev(f"moved {t}", f"{n}행 {time.time() - a:.0f}초")


def run(arm, k):
    how, wait = arm.split("-")
    d = OUT / f"{arm}-{k}"
    d.mkdir(parents=True)
    f = open(d / "events.tsv", "w", buffering=1)

    def ev(name, note=""):
        f.write(f"{time.time():.3f}\t{name}\t{note}\n")
        print(f"{time.strftime('%T')} {arm}-{k} {name} {note}", flush=True)

    sh(f"docker rm -f {C}", check=False)
    sh(f"rm -rf {W}/run {W}/dl; mkdir -p {W}/run {W}/dl; cp -a --reflink=always {W}/base/mysql {W}/run/")
    up(W / "run/mysql")
    c = conn()
    w = Writer(d / "writes.tsv", q(c, "SELECT MIN(id) FROM exercises")[0][0])
    w.start()
    ev("start")
    time.sleep(60 + random.random())  # 초의 어느 자리에서 지워질지 판마다 다르게
    if any(l.rstrip("\n").split("\t")[6] for l in open(d / "writes.tsv")):
        raise RuntimeError("지우기 전부터 쓰기가 실패한다")
    t_del = time.time()
    ev("delete")
    gone = conn()
    with gone.cursor() as x:
        n = x.execute("DELETE FROM exercise_sessions")
    ev("deleted", f"{n}행")
    q(c, f"DELETE FROM users WHERE id = {GONE}")
    time.sleep(60 if wait == "short" else 900)
    ev("recover")
    q(c, "FLUSH BINARY LOGS")
    dump = sh(f"ls {W}/dump/*.sql.gz")
    if how == "pos":
        name, pos = find_delete(c)
        ev("found", f"{name}:{pos}")
        last, env, until = name, f"STOP_POS={pos} ", ""
    else:
        last, env = "binlog.999999", ""
        until = f"--until '{time.strftime('%Y-%m-%d %H:%M:%S', time.gmtime(t_del + 9 * 3600))}'"
    active = q(c, "SHOW BINARY LOG STATUS")[0][0]
    for p in sorted((W / "run/mysql").glob("binlog.[0-9]*")):
        if p.name <= last and p.name < active:
            sh(f"cp {p} {W}/dl/")
    ev("binlogs", sh(f"du -sm {W}/dl | cut -f1") + "MB")
    (d / "restore.log").write_text(sh(f"{env}MYSQL_CONTAINER={C} bash {W}/restore-fix.sh {dump} --into shadowfit_pitr --binlogs {W}/dl {until} 2>&1"))
    ev("restored", f"{q(c, 'SELECT COUNT(*) FROM shadowfit_pitr.exercise_sessions')[0][0]}행")
    move(c, ev)
    ev("done")
    time.sleep(20)
    w.halt.set()
    w.join()
    ev("stopped")
    # 대조
    fp, want = fingerprint(c), json.loads((W / "fingerprint.json").read_text())
    rows = [l.rstrip("\n").split("\t") for l in open(d / "writes.tsv")]
    have = {r[0]: r for r in q(c, f"SELECT s.id, s.calories_burned, s.total_reps, (SELECT COUNT(*) FROM session_reports r WHERE r.session_id=s.id), (SELECT COUNT(*) FROM exercise_session_sets e WHERE e.session_id=s.id), "
                                  f"(SELECT COUNT(*) FROM session_feedback_logs l WHERE l.session_id=s.id) FROM exercise_sessions s WHERE s.id > {N}")}
    evs = {l.split("\t")[1]: float(l.split("\t")[0]) for l in open(d / "events.tsv")}
    val, reps, lost = {}, {}, {"지우기 전": 0, "지우는 중": 0, "지운 뒤": 0}
    for a, b, op, sid, v, n, err in rows:
        if err or n == "0":
            continue
        sid = int(sid)
        val[sid], reps[sid] = float(v), reps.get(sid, -1) + 1
        if op == "ins" and (sid not in have or tuple(have[sid][3:]) != (1, 2, 1)):
            lost["지우기 전" if float(b) < evs["delete"] else "지우는 중" if float(b) < evs["deleted"] else "지운 뒤"] += 1
    res = {"처음 행 일치": {t: fp[t] == want[t] for t in fp}, "행 수": {t: [fp[t][0], want[t][0]] for t in fp},
           "넣은 운동": sum(r[2] == "ins" and not r[6] for r in rows), "잃은 운동": lost,
           "값이 다른 운동": sum(1 for s in val if s in have and (abs(float(have[s][1]) - val[s]) > .001 or have[s][2] != reps[s])),
           "대상이 없어 사라진 수정": sum(r[2] == "upd" and r[5] == "0" for r in rows), "실패한 쓰기": sum(bool(r[6]) for r in rows),
           "모르는 운동": sum(1 for s in have if s not in val), "탈퇴 회원 기록": q(c, f"SELECT COUNT(*) FROM exercise_sessions WHERE member_id={GONE}")[0][0]}
    (d / "result.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
    print(json.dumps(res, ensure_ascii=False), flush=True)
    sh(f"docker rm -f {C}; rm -rf {W}/run {W}/dl")
    (d / "DONE").touch()


if __name__ == "__main__":
    {"base": base, "patch": lambda: patch((REPO / "scripts/backup/mysql-restore.sh").read_text()), "run": lambda: run(sys.argv[2], sys.argv[3])}[sys.argv[1]]()
