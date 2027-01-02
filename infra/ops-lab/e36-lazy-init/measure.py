"""지연 초기화를 켜면 백엔드가 얼마나 빨리 뜨고 무엇이 뒤로 밀리나 (#1222). CI 전용.   measure.py <CPU 한도> <이미지>
지금 이미지(클래스 보관함 있음)를 그대로 쓰고 SPRING_MAIN_LAZY_INITIALIZATION 만 바꾼다. 순서는 A-B-B-A, 각 5회."""
import json, statistics as st, subprocess as sp, sys, time, urllib.error, urllib.request
CPUS, IMAGE = sys.argv[1], sys.argv[2]
JAVA = "-XX:MaxRAMPercentage=50.0 -XX:+UseSerialGC -XX:+ExitOnOutOfMemoryError -Duser.timezone=Asia/Seoul"   # 운영 compose 기본값
ENV = {"DB_HOST": "db", "DB_USERNAME": "root", "DB_PASSWORD": "latency", "JWT_SECRET": "x" * 64, "JWT_EXPIRATION_TIME": "7200", "INTERNAL_API_TOKEN": "t", "TZ": "Asia/Seoul",
       "HEALTH_DATA_KEY": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=", "FEED_PHOTO_DIR": "/tmp/p", "REFERENCE_VIDEO_DIR": "/tmp/v", "JAVA_OPTS": JAVA, "AUTH_RATE_LIMIT_ENABLED": "false"}
def sh(*a): return sp.run(a, check=True, capture_output=True, text=True).stdout.strip()
def call(url, body=None, token=None):
    t = time.perf_counter()
    try: r = urllib.request.urlopen(urllib.request.Request(url, body and json.dumps(body).encode(), {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}), timeout=60); c, b = r.status, r.read()
    except urllib.error.HTTPError as e: c, b = e.code, e.read()
    return c, b, (time.perf_counter() - t) * 1000
n = 0
def boot(lazy, extra={}, full=False):
    global n; n += 1
    env = {**ENV, "SPRING_MAIN_LAZY_INITIALIZATION": str(lazy).lower(), **extra}
    t = time.perf_counter()
    c = sh("docker", "run", "-d", "--network", "m", "--memory", "1024m", "--cpus", CPUS, "--read-only", "--tmpfs", "/tmp:mode=1777", "-p", "127.0.0.1:19090:9090", "-p", "127.0.0.1:18080:8080",
           *[x for k, v in env.items() for x in ("-e", f"{k}={v}")], IMAGE)
    try:
        while time.perf_counter() - t < 240:
            try: call("http://127.0.0.1:19090/actuator/health"); break
            except Exception: time.sleep(0.05)
            if sh("docker", "inspect", "-f", "{{.State.Running}}", c) == "false": return None, sp.run(["docker", "logs", "--tail", "400", c], capture_output=True, text=True).stdout
        else: sys.exit(sh("docker", "logs", "--tail", "40", c))
        up = time.perf_counter() - t
        u = f"u{CPUS.replace('.', '')}{n}"; who = {"email": f"{u}@t.t", "password": "Passw0rd!"}
        s = call("http://127.0.0.1:18080/member/signup", {**who, "username": u, "sex": "MALE", "birthDate": "2000-01-01"}); l = call("http://127.0.0.1:18080/member/login", who)
        l2 = call("http://127.0.0.1:18080/member/login", who); assert s[0] in (200, 201) and l[0] == 200, (s[:2], l[:2])
        mem = int(sh("docker", "exec", c, "sh", "-c", "grep -E '^anon ' /sys/fs/cgroup/memory.stat | cut -d' ' -f2")) / 2**20
        info = None
        if full:
            k = json.loads(l[1])["accessToken"]; a, b = (call("http://127.0.0.1:19090/actuator/" + x, token=k) for x in ("scheduledtasks", "beans"))
            assert a[0] == b[0] == 200, (a[:2], b[0], b[1][:200]); jobs, beans = json.loads(a[1]), json.loads(b[1])
            grpc = sp.run(["docker", "exec", c, "sh", "-c", "cat /proc/net/tcp /proc/net/tcp6 | awk '$4==\"0A\"{print $2}' | grep -ci ':19A5$'"], capture_output=True, text=True).stdout.strip()
            info = {"예약 작업": sum(len(v) for v in jobs.values() if isinstance(v, list)), "빈 정의": sum(len(x["beans"]) for x in beans["contexts"].values()), "gRPC 6565 열림": grpc}
        return (up, s[2], l[2], l2[2], mem), info
    finally: sh("docker", "rm", "-f", c)
boot(False)   # 마이그레이션은 여기서 끝낸다
open_ = {"MANAGEMENT_ENDPOINTS_WEB_EXPOSURE_INCLUDE": "health,scheduledtasks,beans"}
for lazy in (False, True): print("CHECK", CPUS, "지연" if lazy else "지금", json.dumps(boot(lazy, open_, True)[1], ensure_ascii=False), flush=True)
# 잘못된 설정을 기동 때 잡는가
for name, bad in (("건강정보 키가 잘못됨", {"HEALTH_DATA_KEY": "short"}), ("JWT 키가 짧음", {"JWT_SECRET": "x"}), ("JVM 시간대가 다름", {"JAVA_OPTS": JAVA.replace("Asia/Seoul", "UTC")})):
    for lazy in (False, True):
        try: r = boot(lazy, bad); print("BAD", CPUS, name, "지연" if lazy else "지금", "기동 실패" if r[0] is None else "그대로 뜸(가입·로그인 됨)", flush=True)
        except (Exception, SystemExit) as e: print("BAD", CPUS, name, "지연" if lazy else "지금", "health 는 응답했지만 첫 요청이 실패:", type(e).__name__, str(e)[:160], flush=True)
got = {False: [], True: []}
for lazy in (False, True, True, False) * 2 + (False, True): got[lazy].append(boot(lazy)[0])
for lazy, v in got.items():
    print("BOOT", CPUS, "지연" if lazy else "지금", json.dumps({k: [round(x[i], 1) for x in v] for i, k in enumerate(("기동 초", "첫 가입 ms", "첫 로그인 ms", "다음 로그인 ms", "메모리 MiB"))}, ensure_ascii=False),
          "중앙값", [round(st.median(x[i] for x in v), 1) for i in range(5)], flush=True)
