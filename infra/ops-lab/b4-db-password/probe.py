"""앞단(https://api.localhost)으로 R(안 읽은 답변 수, 초당 5)·U(운동 목표값 고치기, 초당 2)를 일정한 속도로 보낸다. 다시 보내지 않는다.
TSV: 보낸 시각, 종류, 상태 코드(0=응답 없음), 걸린 초, 오류"""
import json, os, ssl, sys, threading, time, urllib.error, urllib.request

OUT, BASE, TIMEOUT = sys.argv[1], "https://api.localhost", 40  # 풀 대기 30초보다 길게
ctx = ssl._create_unverified_context()  # 시험용 서버의 자체 발급 인증서
lock, f = threading.Lock(), open(OUT, "w", encoding="utf-8")


def call(method, path, body=None, token=None):
    h = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    r = urllib.request.Request(BASE + path, json.dumps(body).encode() if body else None, h, method=method)
    with urllib.request.urlopen(r, timeout=TIMEOUT, context=ctx) as x:
        return x.status, x.read()


login = lambda: json.loads(call("POST", "/member/login", {"email": "rig@lab.invalid", "password": "Rig-only-1234"})[1])["accessToken"]
tok = [login(), time.time()]
goal = json.loads(call("POST", "/goals", {"goalType": "WEEKLY_MINUTES", "targetValue": 1}, tok[0])[1])
ID = goal.get("id") or goal["goalId"]


def one(kind, i):
    t, err = time.time(), ""
    try:
        st, _ = call("GET", "/inquiries/unread-count", token=tok[0]) if kind == "R" else call("PATCH", f"/goals/{ID}", {"targetValue": 1 + i % 500}, tok[0])
    except urllib.error.HTTPError as e:
        st, err = e.code, e.read()[:100].decode(errors="replace").replace("\n", " ").replace("\t", " ")
    except Exception as e:
        st, err = 0, type(e).__name__ + " " + str(e)[:80]
    with lock:
        f.write(f"{t:.3f}\t{kind}\t{st}\t{time.time() - t:.3f}\t{err}\n")
        f.flush()


def refresh():  # 토큰 수명 30분 — 10분마다 다시 로그인한다. 실패하면 10초 뒤 다시
    while True:
        time.sleep(10)
        if time.time() - tok[1] > 600:
            try:
                tok[0], tok[1] = login(), time.time()
            except Exception:
                pass


threading.Thread(target=refresh, daemon=True).start()
n, t0, th = 0, time.time(), []
while not os.path.exists(OUT + ".stop"):
    for kind in ("R", "U") if n % 5 in (0, 2) else ("R",):
        x = threading.Thread(target=one, args=(kind, n), daemon=True)
        x.start()
        th.append(x)
    n += 1
    time.sleep(max(0, t0 + n / 5 - time.time()))
for x in th[-400:]:
    x.join(TIMEOUT)
