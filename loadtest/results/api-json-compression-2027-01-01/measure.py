"""실제 백엔드 + 실제 앞단 설정으로 압축 전후 크기, SSE, WebSocket 을 본다."""
import base64, gzip, http.client, json, os, socket, ssl, statistics, sys, time
from datetime import date
ROOT = sys.argv[1]; sys.path.insert(0, ROOT + "/.github/scripts")
import api_latency as L
api = L.Api("head", 18080)
heavy = L.signup(api); today = date.today()
L.mysql("head", L.seed_sql(heavy, today))
L.mysql("head", f"UPDATE users SET role='TRAINER' WHERE id={heavy}; INSERT INTO trainer_assignments(trainer_id,user_id) VALUES({heavy},{heavy+1});")
api.login()
ctx = ssl._create_unverified_context()
def raw():
    return ctx.wrap_socket(socket.create_connection(("127.0.0.1", 18443), 40), server_hostname="api.check.internal")
class C(http.client.HTTPSConnection):
    def connect(self): self.sock = raw()
con = C("api.check.internal")
def get(path, enc):
    h = {"Authorization": "Bearer " + api.token}
    if enc: h["Accept-Encoding"] = "gzip"
    t = time.perf_counter(); con.request("GET", path, headers=h); r = con.getresponse(); b = r.read()
    assert r.status == 200, (path, r.status, b[:200])
    return b, r.getheader("Content-Encoding"), (time.perf_counter() - t) * 1000
paths = dict(L.reads(heavy, today)); paths["운동 목록"] = "/exercises"
print("| 응답 | 전(B) | 후(B) | 줄어든 비율 | 중앙값 전→후 ms |\n|---|---|---|---|---|")
T = [0, 0]
for n, p in paths.items():
    for _ in range(20): get(p, True); get(p, False)
    a, e0, _ = get(p, False); z, e1, _ = get(p, True)
    assert e0 is None
    if e1: assert json.loads(gzip.decompress(z)) == json.loads(a), n
    m = [[], []]
    for i in range(40):
        for k in ((0, 1) if i % 2 else (1, 0)): m[k].append(get(p, bool(k))[2])
    T[0] += len(a); T[1] += len(z)
    print(f"| {n} | {len(a)} | {len(z)}{'' if e1 else ' (압축 안 함)'} | {100-100*len(z)/len(a):.0f}% | {statistics.median(m[0]):.1f} → {statistics.median(m[1]):.1f} |")
print("합계", T)
# SSE·WebSocket: 압축 전 설정(18444)과 후 설정(18443)을 같은 요청으로 비교한다
def raw_at(port):
    return ctx.wrap_socket(socket.create_connection(("127.0.0.1", port), 40), server_hostname="api.check.internal")
for name, port in (("전", 18444), ("후", 18443), ("전", 18444), ("후", 18443)):
    s = raw_at(port); s.settimeout(11); t = time.time()
    s.sendall(f"GET /coaching/trainer/{heavy+1}/stream HTTP/1.1\r\nHost: api.check.internal\r\nAccept-Encoding: gzip\r\nAccept: text/event-stream\r\nAuthorization: Bearer {api.token}\r\n\r\n".encode())
    at, buf = [], b""
    while time.time() - t < 10:
        try: d = s.recv(4096)
        except TimeoutError: break
        if not d: break
        buf += d; at.append((round(time.time() - t, 2), d.split(b"\r\n\r\n")[-1][:60]))
    print("SSE", name, "gzip=", b"content-encoding" in buf.lower(), at)
    assert b"content-encoding" not in buf.lower() and b"connected" in buf.split(b"\r\n\r\n", 1)[1] and buf.count(b"heartbeat") >= 2
    s = raw_at(port); s.settimeout(10)
    s.sendall(f"GET /ws/groups/1?token={api.token} HTTP/1.1\r\nHost: api.check.internal\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nAccept-Encoding: gzip\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\n\r\n".encode())
    head = s.recv(600)
    s.sendall(bytes([0x89, 0x80 | 2]) + b"\0\0\0\0hi")   # ping -> pong 이 돌아오는가
    print("WS", name, head.split(b"\r\n")[0].decode(), "pong=", s.recv(50))
    assert b" 101 " in head.split(b"\r\n")[0]
