"""서버 밖(부하기)에서 공개 경로로 계속 묻는다: api /sessions/active(로그인·DB 조회) 와 ai /health 를 초당 5번씩, 제한 시간 5초.
라운드 내내 돌고 판은 시각으로 자른다. probe.py <서버 사설 IP> <out.tsv>   열: 보낸 시각, 종류, 상태 코드(0=끊김·시간 초과), 걸린 초"""
import json, secrets, socket, ssl, sys, threading, time, urllib.error, urllib.request

IP, OUT = sys.argv[1], open(sys.argv[2], "a")
CTX = ssl._create_unverified_context()  # 시험용 자체 인증서
real = socket.getaddrinfo
socket.getaddrinfo = lambda h, *a, **k: real(IP if h.endswith("lab.internal") else h, *a, **k)
lock, MAIL, PW, tok = threading.Lock(), f"p{secrets.token_hex(4)}@lab.invalid", "Rig-only-1234", [None]


def call(host, path, body=None, auth=False, timeout=5):
    h = {"Content-Type": "application/json", **({"Authorization": "Bearer " + tok[0]} if auth and tok[0] else {})}
    r = urllib.request.Request(f"https://{host}.lab.internal{path}", None if body is None else json.dumps(body).encode(), h)
    with urllib.request.urlopen(r, timeout=timeout, context=CTX) as x:
        return x.status, x.read()


def login():
    while True:
        try:
            try:
                call("api", "/member/signup", {"username": MAIL[:9], "email": MAIL, "password": PW, "sex": "MALE", "birthDate": "2000-01-01"}, timeout=20)
            except urllib.error.HTTPError:
                pass  # 이미 있는 회원
            tok[0] = json.loads(call("api", "/member/login", {"email": MAIL, "password": PW}, timeout=20)[1])["accessToken"]
            return
        except Exception:
            time.sleep(1)


def relogin():
    while True:
        time.sleep(1200)
        login()


def one(kind, *a):
    t = time.time()
    try:
        st = call(*a)[0]
    except urllib.error.HTTPError as e:
        st = e.code
    except Exception:
        st = 0
    with lock:
        OUT.write(f"{t:.3f}\t{kind}\t{st}\t{time.time() - t:.3f}\n")
        OUT.flush()


login()
threading.Thread(target=relogin, daemon=True).start()
n, t0 = 0, time.time()
while True:
    threading.Thread(target=one, args=("api", "api", "/sessions/active", None, True), daemon=True).start()
    threading.Thread(target=one, args=("ai", "ai", "/health"), daemon=True).start()
    n += 1
    time.sleep(max(0, t0 + n / 5 - time.time()))
