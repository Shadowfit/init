"""E3 부하와 지표. 조회 4종을 각각 초당 10건(열린 부하) 보내고, 2초마다 관리 포트의 지표를 읽는다.
   load.py <백엔드 주소> <결과 폴더>   — 결과 폴더에 stop 파일이 생기면 끝난다"""
import collections, concurrent.futures as cf, json, pathlib, re, secrets, sys, threading, time, urllib.error, urllib.request

HOST, OUT = sys.argv[1], pathlib.Path(sys.argv[2])
PATHS = ("/notices", "/exercises", "/notifications/unread-count", "/goals")
RATE, TIMEOUT = 10, 10


def call(method, path, body=None, token=None, port=8080):
    h = {"Content-Type": "application/json"}
    if token:
        h["Authorization"] = "Bearer " + token
    r = urllib.request.Request(f"http://{HOST}:{port}{path}", method=method, data=None if body is None else json.dumps(body).encode(), headers=h)
    try:
        with urllib.request.urlopen(r, timeout=TIMEOUT) as x:
            return x.status, x.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except Exception as e:
        return type(e).__name__, b""


def login():
    t, pw = secrets.token_hex(5), secrets.token_urlsafe(18)
    mail = f"e3-{t}@smoke.shadowfit.invalid"
    s1, d1 = call("POST", "/member/signup", {"username": "e" + t, "email": mail, "password": pw, "sex": "MALE", "birthDate": "2000-01-01"})
    s2, d2 = call("POST", "/member/login", {"email": mail, "password": pw})
    j = json.loads(d2)
    token = j.get("data", j).get("accessToken")
    if not token:
        raise SystemExit(f"로그인 실패 {s1} {s2} {d1[:200]}")
    return token


token = login()
first = {p: call("GET", p, token=token)[0] for p in PATHS}
if set(first.values()) != {200}:
    raise SystemExit(f"시작 전 확인 실패 {first}")
lock, rows = threading.Lock(), []


def one(path):
    t = time.time()
    s, _ = call("GET", path, token=token)
    with lock:
        rows.append((t, path, s, time.time() - t))


WANT = {"hikaricp_connections_active": "active", "hikaricp_connections_pending": "pending", "hikaricp_connections_timeout_total": "timeout",
        "tomcat_threads_busy_threads": "busy"}


def sample():
    with open(OUT / "metrics.tsv", "w") as f:
        f.write("t\tactive\tpending\ttimeout\tbusy\theap_mb\tafter_gc_pct\thealth\n")
        while not (OUT / "stop").exists():
            t = time.time()
            s, d = call("GET", "/actuator/prometheus", port=9090)
            v, heap = collections.defaultdict(float), 0.0
            for line in d.decode(errors="replace").splitlines():
                m = re.match(r"([a-z_]+)(\{.*\})? (\S+)$", line)
                if not m:
                    continue
                if m[1] in WANT:
                    v[WANT[m[1]]] += float(m[3])
                if m[1] == "jvm_memory_used_bytes" and 'area="heap"' in (m[2] or ""):
                    heap += float(m[3])
                if m[1] == "jvm_memory_usage_after_gc" or m[1] == "jvm_memory_usage_after_gc_percent":
                    v["after"] = float(m[3])
            hs, _ = call("GET", "/actuator/health", port=9090)
            f.write(f"{t:.1f}\t{v['active']:.0f}\t{v['pending']:.0f}\t{v['timeout']:.0f}\t{v['busy']:.0f}\t{heap / 1048576:.0f}\t{v['after'] * 100:.1f}\t{hs}\n")
            f.flush()
            time.sleep(max(0, 2 - (time.time() - t)))


threading.Thread(target=sample).start()
(OUT / "started").write_text(str(time.time()))
with cf.ThreadPoolExecutor(450) as pool:  # 초당 40건 × 제한 시간 10초
    n, t0 = 0, time.time()
    while not (OUT / "stop").exists():
        pool.submit(one, PATHS[n % 4])
        n += 1
        time.sleep(max(0, t0 + n / (RATE * 4) - time.time()))
with open(OUT / "requests.tsv", "w") as f:
    f.writelines(f"{t:.3f}\t{p}\t{s}\t{d:.3f}\n" for t, p, s, d in sorted(rows))
