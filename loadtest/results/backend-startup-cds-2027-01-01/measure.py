"""백엔드 이미지 둘의 기동 시간을 번갈아 잰다 (#1222). 컨테이너 시작부터 /actuator/health 가 UP 일 때까지."""
import json, statistics as st, subprocess as sp, sys, time, urllib.request
JAVA = "-XX:MaxRAMPercentage=50.0 -XX:+UseSerialGC -XX:+ExitOnOutOfMemoryError"   # 운영 compose 기본값
ENV = {"DB_HOST": "db", "DB_USERNAME": "root", "DB_PASSWORD": "latency", "JWT_SECRET": "x" * 64, "JWT_EXPIRATION_TIME": "7200",
       "INTERNAL_API_TOKEN": "t", "TZ": "Asia/Seoul", "FEED_PHOTO_DIR": "/tmp/p", "REFERENCE_VIDEO_DIR": "/tmp/v"}
def sh(*a): return sp.run(a, check=True, capture_output=True, text=True).stdout.strip()
def boot(image, cpus, extra=""):
    args = [x for k, v in {**ENV, "JAVA_OPTS": JAVA + " -Duser.timezone=Asia/Seoul " + extra}.items() for x in ("-e", f"{k}={v}")]
    t = time.perf_counter()
    c = sh("docker", "run", "-d", "--network", "m", "--memory", "1024m", "--cpus", str(cpus), "--read-only", "--tmpfs", "/tmp:mode=1777", "-p", "127.0.0.1:19090:9090", *args, image)
    try:
        while time.perf_counter() - t < 180:
            try:
                if json.load(urllib.request.urlopen("http://127.0.0.1:19090/actuator/health", timeout=2)).get("status"): break
            except urllib.error.HTTPError: break        # 상세가 DOWN 이어도 기동은 끝난 것이다(AI 서버가 없다)
            except Exception: time.sleep(0.05)
        else: sys.exit(sh("docker", "logs", "--tail", "40", c))
        took = time.perf_counter() - t
        logs = sp.run(["docker", "logs", c], capture_output=True, text=True); logs = logs.stdout + logs.stderr
        mem = int(sh("docker", "exec", c, "sh", "-c", "grep -E '^anon ' /sys/fs/cgroup/memory.stat | cut -d' ' -f2")) / 2**20
        return took, mem, logs
    finally: sh("docker", "rm", "-f", c)
boot("app:base", 2)   # 마이그레이션은 여기서 끝낸다
log = boot("app:cds", 2, "-Xlog:cds -Xlog:class+path=info")[2]
print("\n".join(l for l in log.splitlines() if "[cds" in l.lower() or "mismatch" in l)[:1500])
for cpus in (2, 1):
    got = {"base": [], "cds": []}
    for side in ("base", "cds", "cds", "base") * 2 + ("base", "cds"): got[side].append(boot("app:" + side, cpus)[:2])
    for side, v in got.items(): print(f"CPU {cpus} {side}: {[round(a, 1) for a, _ in v]} 중앙값 {st.median(a for a, _ in v):.1f}초, 메모리 {st.median(m for _, m in v):.0f}MiB", flush=True)
for i in ("base", "cds"):
    size = sp.run(f"docker save app:{i} | gzip -1 | wc -c", shell=True, capture_output=True, text=True).stdout
    print(i, "이미지", round(int(sh("docker", "image", "inspect", "-f", "{{.Size}}", "app:" + i)) / 2**20), "MiB, 압축", round(int(size) / 2**20), "MiB")
