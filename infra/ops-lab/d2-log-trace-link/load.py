"""load.py <판 폴더> <잴 초> [찾기 건수] — 부하를 걸고 응답 시간을 잰 뒤, 찾기 건수가 있으면 느린 요청을 하나씩 만들어 원인을 찾게 한다.
부하: 2초마다 운동 1건(시작 → 4초 뒤 재연결 → 10초 뒤 종료), 조회 초당 20건. Claude 선택(사용자 미확정)."""
import itertools, json, subprocess, sys, threading, time, urllib.error, urllib.request, uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

D, SEC, CASES = Path(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]) if len(sys.argv) > 3 else 0
BASE, USERS, HOLD = "http://127.0.0.1:30080", 40, 2.0
lock, f, stop = threading.Lock(), open(D / "requests.tsv", "w"), threading.Event()


def call(method, path, body=None, tok=None, hdr=None):
    h = {"Content-Type": "application/json", **({"Authorization": f"Bearer {tok}"} if tok else {}), **(hdr or {})}
    r = urllib.request.Request(BASE + path, None if body is None else json.dumps(body).encode(), h, method=method)
    with urllib.request.urlopen(r, timeout=15) as x:
        b = x.read()
        return x.status, json.loads(b) if b else None, x.headers


def timed(kind, *a):
    t, st, b, h = time.time(), 0, None, {}
    try:
        st, b, h = call(*a)
    except urllib.error.HTTPError as e:
        st, h = e.code, e.headers
    except Exception:
        pass
    s = time.time() - t
    with lock:
        f.write(f"{t:.3f}\t{kind}\t{st}\t{s:.4f}\n")
    return st, b, h, t, s


def member(i):
    mail, pw = f"d2u{i}@lab.invalid", "Rig-only-1234"
    try:
        call("POST", "/member/signup", {"username": f"d2u{i}", "email": mail, "password": pw, "sex": "MALE", "birthDate": "2000-01-01"})
    except urllib.error.HTTPError:  # 앞 판에서 만든 회원
        pass
    tok = call("POST", "/member/login", {"email": mail, "password": pw})[1]["accessToken"]
    call("PATCH", f"/member/onboarding/{mail}", {"selectedPersona": "BEGINNER", "workoutLevel": "BEGINNER", "height": 175.0, "weight": 70.0, "preferredUrl": "https://example.com/squat"}, tok)
    s = call("GET", "/sessions/active", tok=tok)[1]
    if s and s.get("sessionId"):
        call("PATCH", f"/sessions/{s['sessionId']}/end", {}, tok)
    return tok


with ThreadPoolExecutor(4) as ex:
    TOK = list(ex.map(member, range(USERS)))
EX = next(e["id"] for e in call("GET", "/exercises", tok=TOK[0])[1] if e.get("analysisSupported") and "squat" in (e.get("code") or "").lower())
START = {"exerciseId": EX, "depthMode": "FULL", "inputSource": "DEVICE"}


def workout(tok):
    t0 = time.time()
    st, b, *_ = timed("start", "POST", "/exercises/sessions", START, tok)
    if st not in (200, 202):
        return
    time.sleep(max(0, t0 + 4 - time.time()))
    timed("reattach", "POST", f"/sessions/{b['sessionId']}/reattach", {}, tok)
    time.sleep(max(0, t0 + 10 - time.time()))
    timed("end", "PATCH", f"/sessions/{b['sessionId']}/end", {}, tok)


def background():
    pool, t0 = ThreadPoolExecutor(60), time.time()
    for n in itertools.count():
        if stop.is_set():
            return pool.shutdown()
        if n % 40 == 0:
            pool.submit(workout, TOK[n // 40 % (USERS - 6)])  # 마지막 6명은 찾기와 조회용
        pool.submit(timed, *(("list", "GET", "/exercises") if n % 2 else ("active", "GET", "/sessions/active")), None, TOK[-1])
        time.sleep(max(0, t0 + (n + 1) / 20 - time.time()))


K = ["kubectl", "-n", "shadowfit", "exec", "-i"]


def hold_row(sql):  # 행 하나를 HOLD 초 붙든다. 붙든 것을 확인하고 돌아온다
    p = subprocess.Popen(K + ["shadowfit-mysql-0", "--", "sh", "-c", 'exec mysql -h127.0.0.1 -uroot -p"$MYSQL_ROOT_PASSWORD" -N --unbuffered shadowfit'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    p.stdin.write(f"BEGIN; {sql} FOR UPDATE; SELECT 'held'; SELECT SLEEP({HOLD}); COMMIT;\n")
    p.stdin.close()
    for l in p.stdout:
        if "held" in l:
            return p
    raise RuntimeError("행을 붙들지 못했다")


def delay(sec):
    subprocess.run(K + ["deploy/ai-slow", "--", "sh", "-c", f"echo {sec} > /ctl/delay"], check=True, stdin=subprocess.DEVNULL)
    time.sleep(0.5)


def case(n):
    """원인 셋을 돌아가며 만든다. 요청 ID 는 짝수면 앱이 보내고, 홀수면 서버가 만든 것을 응답에서 읽는다.
    traceparent 는 정답 채점용이다 — 찾는 쪽에는 알려 주지 않는다."""
    why = ("회원 행 잠금", "운동 행 잠금", "AI 지연")[n % 3]
    i = USERS - 6 + n % 5
    tok, tid = TOK[i], uuid.uuid4().hex
    hdr = {"traceparent": f"00-{tid}-{uuid.uuid4().hex[:16]}-01", **({"X-Request-Id": f"d2-{D.name}-{n}"} if n % 2 == 0 else {})}
    if n % 3 == 0:
        p = hold_row(f"SELECT id FROM users WHERE email='d2u{i}@lab.invalid'")
        st, b, h, t, s = timed("case", "POST", "/exercises/sessions", START, tok, hdr)
        op = "POST /exercises/sessions"
    else:
        sid = call("POST", "/exercises/sessions", START, tok)[1]["sessionId"]
        time.sleep(3)
        if n % 3 == 1:
            p = hold_row(f"SELECT id FROM exercise_sessions WHERE id={sid}")
            st, b, h, t, s = timed("case", "PATCH", f"/sessions/{sid}/end", {}, tok, hdr)
            op = "PATCH /sessions/{sessionId}/end"
        else:
            p = delay(HOLD)
            st, b, h, t, s = timed("case", "POST", f"/sessions/{sid}/reattach", {}, tok, hdr)
            delay(0)
            op = "POST /sessions/{sessionId}/reattach"
    if p:
        p.wait()
    if n % 3 != 1:
        sid = b["sessionId"]
        call("PATCH", f"/sessions/{sid}/end", {}, tok)
    return {"n": n, "why": why, "op": op, "t": round(t, 3), "sec": round(s, 3), "status": st, "rid": h.get("X-Request-Id"), "sent": n % 2 == 0, "truth": tid, "session": sid}


bg = threading.Thread(target=background)
bg.start()
time.sleep(120)  # 데우기
mark = lambda k: (D / "events.tsv").open("a").write(f"{time.time():.3f}\t{k}\n")
mark("measure")
subprocess.run(["bash", str(Path(__file__).with_name("rig.sh")), "usage", str(D / "usage-0.txt")], check=True)
time.sleep(SEC)
subprocess.run(["bash", str(Path(__file__).with_name("rig.sh")), "usage", str(D / "usage-1.txt")], check=True)
mark("measured")
with open(D / "cases.jsonl", "w") as o:
    for n in range(CASES):
        try:
            c = case(n)
        except Exception as e:
            c = {"n": n, "error": repr(e)[:200]}
        o.write(json.dumps(c, ensure_ascii=False) + "\n")
        o.flush()
        time.sleep(2)
mark("cased")
if CASES:
    time.sleep(35)  # 스팬 묶어 보내기 5초, 로그 모으기 2초, 30초 뒤 창까지
    subprocess.run([sys.executable, str(Path(__file__).with_name("find.py")), str(D)], check=True)
stop.set()
bg.join()
f.close()
