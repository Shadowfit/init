"""본문을 천천히 보내는 로그인 연결이 있을 때 정상 로그인이 되나.   python3 slow_body.py <API 포트> <이름>"""
import json, socket, sys, time, urllib.error, urllib.request
port, name = int(sys.argv[1]), sys.argv[2]; PW = "Passw0rd!"; mail = f"slow{int(time.time())}@t.t"
def post(path, body):
    t = time.time()
    try: s = urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}{path}", json.dumps(body).encode(), {"Content-Type": "application/json"}), timeout=20).status
    except urllib.error.HTTPError as e: s = e.code
    return s, time.time() - t
assert post("/member/signup", {"username": mail.split("@")[0], "email": mail, "password": PW, "sex": "MALE", "birthDate": "2000-01-01"})[0] in (200, 201)
for n in (0, 2, 20, 0):
    ss = []
    for _ in range(n):
        s = socket.create_connection(("127.0.0.1", port)); s.sendall(b"POST /member/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{"); ss.append(s)
    time.sleep(1); got = []
    for _ in range(10):
        for s in ss: s.sendall(b" ")
        got.append(post("/member/login", {"email": mail, "password": PW}))
    for s in ss: s.close()
    time.sleep(1); print(f"| {name} | {n} | {sum(c == 200 for c, _ in got)}/10 | {max(t for _, t in got):.2f}초 |", flush=True)
