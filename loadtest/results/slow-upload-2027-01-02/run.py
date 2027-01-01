"""본문을 천천히 보내는 연결이 있을 때 다른 사용자가 응답을 받나 (#1218). CI 전용.   python3 run.py <앱 jar> <IP 당 동시 요청 한도>

운영과 같은 Caddy 이미지와 infra/edge/Caddyfile 을 앞에 두고 인증서만 자체 발급한다. 느린 연결은 127.0.0.2 부터, 정상 사용자는 127.0.0.1 에서 보낸다.
"""
import concurrent.futures as cf, http.client, json, os, re, socket, ssl, statistics, subprocess, sys, threading, time, urllib.request
from pathlib import Path
ROOT = Path(__file__).resolve().parents[3]; JAR, LIMIT = sys.argv[1:3]; W = Path("/tmp/slow"); W.mkdir(exist_ok=True); HOST = "api.lab.test"; CTX = ssl._create_unverified_context()
subprocess.run(["bash", ".github/scripts/api_latency_up.sh", "head", JAR, "3311", "8080", "9091"], cwd=ROOT, check=True, env={**os.environ, "CONCURRENT_REQUESTS_PER_IP": LIMIT, "FORWARD_HEADERS_STRATEGY": "framework", "SERVER_FORWARD_HEADERS_STRATEGY": "framework", "SERVER_TOMCAT_MBEANREGISTRY_ENABLED": "true"})
subprocess.run("echo '127.0.0.1 shadowfit-backend ai-nginx admin-web api.lab.test' | sudo tee -a /etc/hosts >/dev/null", shell=True, check=True)
c = (ROOT / "infra/edge/Caddyfile").read_text(encoding="utf-8"); (W / "Caddyfile").write_text(re.sub(r"(?m)^\tadmin off$", "\tadmin off\n\tlocal_certs", c, count=1), encoding="utf-8")
image = re.search(r"caddy:2[^ ]*@sha256:[0-9a-f]*", (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")).group(0)
subprocess.run(["docker", "run", "-d", "--name", "edge", "--restart", "on-failure", "--memory", "128m", "--network", "host", "-e", "SITE_DOMAIN=lab.test", "-v", f"{W}/Caddyfile:/etc/caddy/Caddyfile:ro", image], check=True, stdout=subprocess.DEVNULL)
def req(method, path, body=None, token=None, timeout=5):
    """(상태, 걸린 초). 5초 안에 답이 없으면 상태 0."""
    t = time.time(); k = http.client.HTTPSConnection("127.0.0.1", 443, timeout=timeout, context=CTX); k.sock = None
    try:
        s = CTX.wrap_socket(socket.create_connection(("127.0.0.1", 443), timeout=timeout), server_hostname=HOST); k.sock = s
        k.request(method, path, json.dumps(body) if body else None, {"Host": HOST, "Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})})
        r = k.getresponse(); return r.status, time.time() - t, r.read()
    except OSError: return 0, time.time() - t, b""
    finally: k.close()
while req("GET", "/exercises")[0] in (0, 502): time.sleep(1)
mail = "slow@t.t"; assert req("POST", "/member/signup", {"username": "slow", "email": mail, "password": "Passw0rd!", "sex": "MALE", "birthDate": "2000-01-01"}, timeout=20)[0] in (200, 201)
token = json.loads(req("POST", "/member/login", {"email": mail, "password": "Passw0rd!"}, timeout=20)[2])["accessToken"]; assert req("GET", "/goals", token=token)[0] == 200, req("GET", "/goals", token=token)
def busy():
    m = urllib.request.urlopen("http://127.0.0.1:9091/actuator/prometheus", timeout=10).read().decode(); g = re.search(r"(?m)^tomcat_threads_busy_threads\{[^}]*8080[^}]*\} ([\d.]+)", m) or re.search(r"(?m)^tomcat_threads_busy_threads\S* ([\d.]+)", m)
    return int(float(g.group(1))) if g else "?"
def slow(n, ips, stream=False):
    def one(i):
        try:
            s = CTX.wrap_socket(socket.create_connection(("127.0.0.1", 443), timeout=10, source_address=(f"127.0.0.{2 + i % ips}", 0)), server_hostname=HOST)
            if stream: s.sendall(f"GET {stream} HTTP/1.1\r\nHost: {HOST}\r\nAccept: text/event-stream\r\nAuthorization: Bearer {token}\r\n\r\n".encode())
            else: s.sendall(f"POST /goals HTTP/1.1\r\nHost: {HOST}\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nContent-Length: 100000\r\n\r\n{{".encode())
            return s
        except OSError: return None
    with cf.ThreadPoolExecutor(32) as ex: return [s for s in ex.map(one, range(n)) if s]
def round_(label, socks):
    """10초 동안 초당 10번 조회. 그동안 느린 연결은 1초에 1바이트씩 보낸다."""
    stop = threading.Event(); dead = set()
    def drip():
        while not stop.wait(1):
            for i, s in enumerate(socks):
                if i in dead: continue
                try: s.sendall(b" ")
                except OSError: dead.add(i)
    th = threading.Thread(target=drip); th.start(); time.sleep(2); got = []
    with cf.ThreadPoolExecutor(64) as ex:
        fs = []
        for _ in range(100): fs.append(ex.submit(req, "GET", "/goals", None, token)); time.sleep(0.1)
        b = busy(); got = [f.result() for f in fs]
    stop.set(); th.join(); ok = [t for s, t, _ in got if s == 200]; n = len(socks)
    print(f"| {LIMIT} | {label} | {len(ok)}/100 | {statistics.quantiles(ok, n=20)[18] * 1000:.0f}ms | {b} | {n - len(dead)}/{n} |" if len(ok) > 1 else f"| {LIMIT} | {label} | {len(ok)}/100 | - | {b} | {n - len(dead)}/{n} |", flush=True)
    for s in socks: s.close()
    time.sleep(3)
print("| IP 당 한도 | 느린 연결 | 정상 조회 성공 | p95 | 쓰는 스레드 | 끝까지 남은 느린 연결 |\n|---|---|---|---|---|---|", flush=True)
for n, ips in ((0, 1), (100, 1), (200, 1), (400, 1), (0, 1), (200, 4), (400, 8)): round_(f"{n}개 / IP {ips}곳" if n else "없음", slow(n, ips))
me = json.loads(subprocess.run(["docker", "exec", "-e", "MYSQL_PWD=latency", "latency-mysql-head", "mysql", "-uroot", "-N", "shadowfit", "-e", "SELECT id FROM users WHERE email='slow@t.t'"], capture_output=True, text=True, check=True).stdout)
round_("없음 (코칭 스트림 100개를 한 IP 에서 열어 둠)", slow(100, 1, f"/coaching/trainer/{me}/stream"))
round_("없음", [])
