"""서버 밖(같은 서브넷의 다른 서버)에서 본다: probe.py <출력> <대상 사설 IP>. 앞단(https, 443)만 거친다. 다시 보내지 않는다.
  A api /health · I ai /health · M admin / · R 로그인한 조회 — 초당 1번씩, 앞 요청이 막혀도 제시각에 나간다
  W 운동 목표값을 1씩 올린다 — 한 줄로(앞 응답을 받고 다음). 실패한 뒤 처음 성공하면 G 로 DB 에 남은 값을 읽어, 성공 응답을 받은 마지막 값보다 작으면 유실이다
TSV: 보낸 시각, 종류, 상태 코드(0=응답 없음), 걸린 초, 값, 오류. Claude 선택(사용자 미확정): 응답 제한 3초"""
import http.client, json, socket, ssl, sys, threading, time

OUT, IP, TIMEOUT = sys.argv[1], sys.argv[2], 3
ctx = ssl._create_unverified_context()  # 시험용 서버의 자체 발급 인증서
lock, f = threading.Lock(), open(OUT, "a", encoding="utf-8")


def call(host, method, path, body=None, token=None):
    s = ctx.wrap_socket(socket.create_connection((IP, 443), TIMEOUT), server_hostname=f"{host}.localhost")
    c = http.client.HTTPSConnection(f"{host}.localhost")
    c.sock = s
    try:
        h = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
        c.request(method, path, json.dumps(body) if body else None, h)
        r = c.getresponse()
        return r.status, r.read()
    finally:
        s.close()


def rec(kind, *a, val=""):
    t, st, b, err = time.time(), 0, b"", ""
    try:
        st, b = call(*a)
    except Exception as e:
        err = f"{type(e).__name__} {str(e)[:60]}"
    with lock:
        f.write(f"{t:.3f}\t{kind}\t{st}\t{time.time() - t:.3f}\t{val}\t{err}\n")
        f.flush()
    return st, b


tok = [None, 0]


def login():
    st, b = call("api", "POST", "/member/login", {"email": "rig@lab.invalid", "password": "Rig-only-1234"})
    if st != 200:
        raise OSError(st)
    tok[:] = [json.loads(b)["accessToken"], time.time()]


def keep_login():
    while True:
        if time.time() - tok[1] > 600:
            try:
                login()
            except Exception:
                pass
        time.sleep(5)


while not tok[0]:
    try:
        login()
    except Exception:
        time.sleep(3)
threading.Thread(target=keep_login, daemon=True).start()
goals = json.loads(call("api", "GET", "/goals", token=tok[0])[1])
if goals:
    goal, last = goals[0]["id"], goals[0]["targetValue"]
else:
    goal, last = json.loads(call("api", "POST", "/goals", {"goalType": "WEEKLY_MINUTES", "targetValue": 1}, tok[0])[1])["id"], 1


def writer():
    global last
    n, bad = last, False
    while True:
        t = time.time()
        if bad:
            st, b = rec("G", "api", "GET", "/goals", None, tok[0], val=last)
            if st == 200:
                have = next(g["targetValue"] for g in json.loads(b) if g["id"] == goal)
                with lock:
                    f.write(f"{t:.3f}\tV\t{'1' if have >= last else '-1'}\t0\t{last}>{have}\t\n")
                n, bad = max(n, have), False
        else:
            n += 1
            st, _ = rec("W", "api", "PATCH", f"/goals/{goal}", {"targetValue": n}, tok[0], val=n)
            if st == 200:
                last = n
            else:
                bad = True
        time.sleep(max(0, t + 0.2 - time.time()))


threading.Thread(target=writer, daemon=True).start()
n, t0 = 0, time.time()
while True:
    for a in (("A", "api", "GET", "/health"), ("I", "ai", "GET", "/health"), ("M", "admin", "GET", "/"), ("R", "api", "GET", "/inquiries/unread-count", None, tok[0])):
        threading.Thread(target=rec, args=a, daemon=True).start()
    n += 1
    time.sleep(max(0, t0 + n - time.time()))
