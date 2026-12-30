"""부하: 2초마다 사용자 한 명이 운동을 시작 → 4초 뒤 이어하기 → 10초 뒤 종료. 옆에서 AI 와 무관한 조회 둘을 초당 5건씩.
load.py <out.tsv> — 회원 준비가 끝나면 <out>.ready 를 만들고, <out>.stop 이 생기면 끝낸다.
열: 보낸 시각, 종류, 세션 id, 상태 코드(0=타임아웃·끊김), 걸린 초"""
import json, os, sys, threading, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor

OUT, BASE, TIMEOUT, USERS = sys.argv[1], "http://127.0.0.1:8080", 15, 130
lock, f = threading.Lock(), open(OUT, "w")


def call(method, path, body=None, token=None):
    h = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    r = urllib.request.Request(BASE + path, None if body is None else json.dumps(body).encode(), h, method=method)
    with urllib.request.urlopen(r, timeout=TIMEOUT) as x:
        b = x.read()
        return x.status, json.loads(b) if b else None


def timed(kind, sid, *a):
    t, st, b = time.time(), 0, None
    try:
        st, b = call(*a)
    except urllib.error.HTTPError as e:
        st = e.code
    except Exception:
        pass
    with lock:
        f.write(f"{t:.3f}\t{kind}\t{sid or (b or {}).get('sessionId', '-') if not isinstance(b, list) else '-'}\t{st}\t{time.time() - t:.3f}\n")
        f.flush()
    return st, b


def member(i):
    mail, pw = f"u{i}@lab.invalid", "Rig-only-1234"
    call("POST", "/member/signup", {"username": f"lab{i}", "email": mail, "password": pw, "sex": "MALE", "birthDate": "2000-01-01"})
    tok = call("POST", "/member/login", {"email": mail, "password": pw})[1]["accessToken"]
    call("PATCH", f"/member/onboarding/{mail}", {"selectedPersona": "BEGINNER", "workoutLevel": "BEGINNER", "height": 175.0, "weight": 70.0,
                                                 "preferredUrl": "https://example.com/squat"}, tok)
    return tok


with ThreadPoolExecutor(4) as ex:
    TOK = list(ex.map(member, range(USERS)))
EX = next(e["id"] for e in call("GET", "/exercises", token=TOK[0])[1] if e.get("analysisSupported") and "squat" in (e.get("code") or "").lower())
open(OUT + ".ready", "w").close()


def workout(tok):
    t0 = time.time()
    st, b = timed("start", None, "POST", "/exercises/sessions", {"exerciseId": EX, "depthMode": "FULL", "inputSource": "DEVICE"}, tok)
    if st not in (200, 202):
        return
    sid = b["sessionId"]
    time.sleep(max(0, t0 + 4 - time.time()))
    timed("reattach", sid, "POST", f"/sessions/{sid}/reattach", {}, tok)
    time.sleep(max(0, t0 + 10 - time.time()))
    timed("end", sid, "PATCH", f"/sessions/{sid}/end", {}, tok)


n, t0, th = 0, time.time(), []
go = lambda fn, *a: (th.append(threading.Thread(target=fn, args=a, daemon=True)), th[-1].start())
while not os.path.exists(OUT + ".stop"):
    if n % 10 == 0:  # 끝낸 회원부터 다시 쓴다(운동은 10초 남짓이고 한 바퀴는 2*(USERS-1)초다)
        go(workout, TOK[n // 10 % (USERS - 1)])
    go(timed, "list", "-", "GET", "/exercises", None, TOK[-1])
    go(timed, "active", "-", "GET", "/sessions/active", None, TOK[-1])
    n += 1
    time.sleep(max(0, t0 + n / 5 - time.time()))
for x in th[-300:]:
    x.join(TIMEOUT * 3)
