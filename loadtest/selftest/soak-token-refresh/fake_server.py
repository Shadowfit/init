"""#689 검증용 가짜 백엔드 — 짧은 access TTL, 로그인 레이트리밋, 세션 시작/종료의 401 을 센다."""
import base64, itertools, json, os, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TTL = int(os.environ.get("TTL", "25"))
LIMIT = int(os.environ.get("LIMIT", "20"))      # 로그인·가입: WINDOW 초에 LIMIT 건
WINDOW = int(os.environ.get("WINDOW", "10"))
lock = threading.Lock()
auth_times = []
stats = {"login": 0, "login_429": 0, "start_ok": 0, "start_401": 0, "end_ok": 0, "end_401": 0}
open_sessions = set()
max_open = 0
timeline = []  # (t, open)
ids = itertools.count(1)


def b64(d):
    return base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=").decode()


def token(email):
    now = int(time.time())
    return f"{b64({'alg': 'none'})}.{b64({'sub': email, 'iat': now, 'exp': now + TTL})}.sig"


def valid(h):
    try:
        payload = h.split(" ")[1].split(".")[1]
        payload += "=" * (-len(payload) % 4)
        return json.loads(base64.urlsafe_b64decode(payload))["exp"] > time.time()
    except Exception:
        return False


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body=b"{}"):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def rate_ok(self):
        now = time.time()
        with lock:
            while auth_times and auth_times[0] < now - WINDOW:
                auth_times.pop(0)
            if len(auth_times) >= LIMIT:
                return False
            auth_times.append(now)
            return True

    def do_POST(self):
        global max_open
        n = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(n) or b"{}")
        if self.path == "/member/signup":
            return self.send(200) if self.rate_ok() else self.send(429)
        if self.path == "/member/login":
            if not self.rate_ok():
                with lock:
                    stats["login_429"] += 1
                return self.send(429)
            with lock:
                stats["login"] += 1
            return self.send(200, json.dumps({"accessToken": token(body["email"])}, separators=(",", ":")).encode())
        if self.path == "/exercises/sessions":
            if not valid(self.headers.get("Authorization", "")):
                with lock:
                    stats["start_401"] += 1
                return self.send(401)
            sid = next(ids)
            with lock:
                stats["start_ok"] += 1
                open_sessions.add(sid)
                max_open = max(max_open, len(open_sessions))
            return self.send(200, json.dumps({"sessionId": sid}, separators=(",", ":")).encode())
        self.send(404)

    def do_PATCH(self):
        if self.path.startswith("/member/onboarding/"):
            return self.send(200 if valid(self.headers.get("Authorization", "")) else 401)
        if self.path.startswith("/sessions/") and self.path.endswith("/end"):
            sid = int(self.path.split("/")[2])
            if not valid(self.headers.get("Authorization", "")):
                with lock:
                    stats["end_401"] += 1
                return self.send(401)
            with lock:
                stats["end_ok"] += 1
                open_sessions.discard(sid)
            return self.send(200)
        if self.path == "/__stats":
            pass
        self.send(404)

    def do_GET(self):
        if self.path == "/__stats":
            with lock:
                return self.send(200, json.dumps({**stats, "max_open": max_open, "timeline": timeline}).encode())
        self.send(404)


def sampler():
    t0 = time.time()
    while True:
        with lock:
            timeline.append((round(time.time() - t0), len(open_sessions)))
        time.sleep(2)


threading.Thread(target=sampler, daemon=True).start()
ThreadingHTTPServer(("127.0.0.1", 8099), H).serve_forever()
