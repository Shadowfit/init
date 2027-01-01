"""로그인이 몰릴 때 운동 중인 사용자의 응답 (#1360).

  taskset -c 2,3 python3 measure.py          (compose.yml 로 스택을 띄운 뒤)
비밀번호 계산을 동시에 몇 개까지 할지(PASSWORD_GATE_PERMITS)를 바꿔 백엔드를 다시 띄우며 다시 잰다. 0 = 제한 없음.

운동 20세션이 앱처럼(초당 15장, 5장 묶음) 계속 좌표를 보내는 동안, 20초 구간마다 초당 로그인 수를 바꾼다.
- 좌표: /pose/frames 응답 시간            - 콜백: AI 가 백엔드에 좌표·회차를 저장하는 요청의 평균(백엔드 지표)
- 조회: 로그인한 회원의 가벼운 조회(초당 5번)    - 로그인: 정해진 시각부터 응답까지
"""
import asyncio, os, re, subprocess, sys, time, urllib.request
from collections import defaultdict
from pathlib import Path
import httpx
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import measure_pose_frames_capacity as cap

SPRING, AI, N, WINDOW = "http://localhost:8080", "http://localhost:8000", 20, 20
RATES = [0, 5, 10, 20, 30]
ARMS = sys.argv[1].split(",")      # 러너 두 대가 0,2,1 과 1,2,0 을 나눠 잰다
BOX = ["shadowfit-backend", "shadowfit-ai", "shadowfit-mysql"]
PW = "Capass0rd!"

def metrics(timeout=90): return urllib.request.urlopen("http://localhost:9090/actuator/prometheus", timeout=timeout).read().decode()
def callbacks():
    """AI 가 부른 백엔드 저장(SavePoseDataBatch)의 (횟수, 시간 합)."""
    n = s = 0.0
    for kind, v in re.findall(r"^grpc_server\w*_seconds_(count|sum)\{[^}]*SavePoseDataBatch[^}]*\} (\S+)", metrics(), re.M): n, s = (n + float(v), s) if kind == "count" else (n, s + float(v))
    return n, s
def waiting():
    """DB 연결을 기다리는 요청 수. 지표가 5초 안에 답하지 않으면 None."""
    try: return float(re.search(r"^hikaricp_connections_pending\{[^}]*\} (\S+)", metrics(5), re.M).group(1))
    except OSError: return None

def restart(permits):
    subprocess.run(["docker", "compose", "-f", "docker-compose.yml", "-f", str(Path(__file__).parent / "compose.yml"), "up", "-d", "--no-deps", "--force-recreate", "shadowfit-backend"],
                   env={**os.environ, "PASSWORD_GATE_PERMITS": permits}, check=True, capture_output=True)
    for _ in range(120):
        time.sleep(1)
        try: urllib.request.urlopen("http://localhost:9090/actuator/health", timeout=3); break
        except Exception: pass

class Timed(list):
    def append(self, ms): super().append((time.monotonic(), ms))

async def main(res):
    frames, loop_sec, aspect = cap.load_frames(Path(__file__).resolve().parents[3] / "frontend/lib/motion/fixtures/squat_normal_01.json", 15.0)
    async with httpx.AsyncClient(timeout=60, limits=httpx.Limits(max_connections=400, max_keepalive_connections=400)) as http:
        tag = str(int(time.time()) % 100000)
        users = []
        for i in range(40):
            e = f"login-{tag}-{i}@test.local"; users.append(e)
            (await http.post(f"{SPRING}/member/signup", json={"username": f"lg{tag}{i}", "email": e, "password": PW, "sex": "MALE", "birthDate": "2000-01-01"})).raise_for_status()
        ss = []
        for i in range(N):
            s = await cap.open_session(http, SPRING, f"{tag}x{i}")
            assert await cap.wait_assigned(http, AI, s, aspect, frames[0]), "배정 실패"
            ss.append(s)
        st = {"lat": Timed(), "errors": 0, "error_samples": [], "reps": 0, "skipped": {}}
        drives = [asyncio.create_task(cap.drive(http, AI, s, frames, loop_sec, aspect, 15.0, 3600, st, i / N * .33)) for i, s in enumerate(ss)]
        await asyncio.sleep(15)
        nlog = 0
        async def login(k, due, out):
            try: r = await http.post(f"{SPRING}/member/login", json={"email": users[k % len(users)], "password": PW}); ok = r.status_code == 200
            except httpx.HTTPError: ok = False
            out.append((time.monotonic() - due, ok))
        async def probe(stop, out):
            while time.monotonic() < stop:
                t = time.monotonic(); r = await http.get(f"{SPRING}/sessions/active", headers=ss[0]["auth"]); out.append((time.monotonic() - t, r.status_code < 500)); await asyncio.sleep(.2)
        async def pool(stop, out):
            while time.monotonic() < stop: out.append(await asyncio.to_thread(waiting)); await asyncio.sleep(1)
        for rate in RATES:
            c0 = {b: cap.cg_read(b) for b in BOX}; cb0 = callbacks(); e0 = st["errors"]
            t0 = time.monotonic(); logins, looks, pend = [], [], []; tasks = [asyncio.create_task(probe(t0 + WINDOW, looks)), asyncio.create_task(pool(t0 + WINDOW, pend))]
            for i in range(rate * WINDOW):
                due = t0 + i / rate
                await asyncio.sleep(max(0, due - time.monotonic())); tasks.append(asyncio.create_task(login(nlog, due, logins))); nlog += 1
            await asyncio.sleep(max(0, t0 + WINDOW - time.monotonic())); t1 = time.monotonic()
            c1 = {b: cap.cg_read(b) for b in BOX}; cb1 = callbacks()
            r = res[rate]; r["pose"] += [ms for t, ms in st["lat"] if t0 <= t <= t1]; r["pose_err"].append(st["errors"] - e0)
            await asyncio.gather(*tasks); r["drain"].append(time.monotonic() - t1)
            r["login"] += [a * 1000 for a, _ in logins]; r["login_bad"].append(sum(not o for _, o in logins)); r["look"] += [a * 1000 for a, _ in looks]
            r["pend"] += [x for x in pend if x is not None]; r["mute"].append(pend.count(None)); r["cb"].append((cb1[0] - cb0[0], cb1[1] - cb0[1]))
            r["cpu"].append([(c1[b][0] - c0[b][0]) / 1e6 / (t1 - t0) for b in BOX])
            await asyncio.sleep(5)
        for d in drives: d.cancel()
        for x in ss: await http.patch(f"{SPRING}/sessions/{x['id']}/end", headers=x["auth"])
        if st["error_samples"]: print("좌표 오류 예:", st["error_samples"][:3])

allres = {p: defaultdict(lambda: defaultdict(list)) for p in ARMS}
for p in ARMS:
    restart(p); time.sleep(8); asyncio.run(main(allres[p])); print("끝:", p, flush=True)
q = lambda v, p: f"{sorted(v)[min(len(v) - 1, int(len(v) * p))]:.0f}" if v else "-"
print("| 동시 계산 한도 | 초당 로그인 | 좌표 p50 | p95 | p99 | 좌표 오류 | 저장 평균(건수) | 조회 p50 | p95 | 최대 | DB 연결 대기 최대 | 지표가 5초 안에 답 못함 | 로그인 p50 | p95 | 로그인 실패/전체 | CPU 백엔드 / AI / DB |\n|" + "---|" * 16)
for p in [x for x in ("0", "2", "1") if x in allres]:
    for rate in RATES:
        r = allres[p][rate]; cn = sum(a for a, _ in r["cb"]); cs = sum(b for _, b in r["cb"])
        cpu = " / ".join(f"{sum(x[i] for x in r['cpu']) / len(r['cpu']):.2f}" for i in range(3))
        print(f"| {'없음' if p == '0' else p} | {rate} | {q(r['pose'], .5)} | {q(r['pose'], .95)} | {q(r['pose'], .99)} | {sum(r['pose_err'])} | {cs / max(cn, 1) * 1000:.0f} ({cn:.0f}) | {q(r['look'], .5)} | {q(r['look'], .95)} | {q(r['look'], 1)} | {max(r['pend'] or [0]):.0f} | {sum(r['mute'])} | {q(r['login'], .5)} | {q(r['login'], .95)} | {sum(r['login_bad'])}/{len(r['login'])} | {cpu} |")
