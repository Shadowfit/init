"""부하기(대상과 다른 서버에서 돈다). load.py <http://대상:8080> <팔> <out.tsv> <시작 epoch> <끝 epoch>
매초 RATE 명이 «홈 화면을 연다»(조회 5개를 한꺼번에). 실패하면 팔마다 다르게 다시 연다:
  manual 자동 재시도 없음, 사용자가 5~30초 사이에 다시 누른다 (지금 앱에 가깝다)
  fixed  1초마다 다시            jitter 1·2·4…최대 30초 안에서 무작위로 다시
  burst  기다리던 전원이 서버가 돌아온 순간 한꺼번에 (/health 를 0.2초마다 본다)
한 사람은 실패한 조회만 다시 보낸다. 열: 보낸 시각, 사람 번호, 몇 번째 시도, 조회 이름, 상태(0=타임아웃·끊김), 걸린 초"""
import asyncio, json, os, random, resource, sys, time, urllib.error, urllib.request

resource.setrlimit(resource.RLIMIT_NOFILE, (resource.getrlimit(resource.RLIMIT_NOFILE)[1],) * 2)  # 연결을 못 열어 생긴 실패가 섞이지 않게
BASE, ARM, OUT, T0, T1 = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4]), float(sys.argv[5])
RATE, TIMEOUT, USERS = float(os.environ.get("RATE", 8)), 10, 40  # 10초 = 앱의 axios 제한 시간
HOST, PORT = BASE.split("//")[1].split(":")
day = time.strftime("%Y-%m-%d")
GETS = ["/sessions/active", "/goals", "/recommendations/next-session", f"/reports/daily?date={day}", f"/reports/calendar?year={day[:4]}&month={int(day[5:7])}"]


def call(method, path, body=None, tok=None):
    r = urllib.request.Request(BASE + path, None if body is None else json.dumps(body).encode(),
                               {"Content-Type": "application/json", **({"Authorization": f"Bearer {tok}"} if tok else {})}, method=method)
    with urllib.request.urlopen(r, timeout=20) as x:
        b = x.read()
        return x.status, (json.loads(b) if b else None)


def member(i):
    mail, pw = f"a6-{i}@lab.invalid", "Rig-only-1234"
    try:
        call("POST", "/member/signup", {"username": f"asix{i}", "email": mail, "password": pw, "sex": "MALE", "birthDate": "2000-01-01"})
    except urllib.error.HTTPError:
        pass
    return call("POST", "/member/login", {"email": mail, "password": pw})[1]["accessToken"]


f, up, back = open(OUT, "w"), None, None


async def get(path, tok):
    w = None
    try:
        end = time.time() + TIMEOUT
        r, w = await asyncio.wait_for(asyncio.open_connection(HOST, int(PORT)), TIMEOUT)
        w.write(f"GET {path} HTTP/1.1\r\nHost: {HOST}\r\nAuthorization: Bearer {tok}\r\nConnection: close\r\n\r\n".encode())
        data = await asyncio.wait_for(r.read(), max(0.01, end - time.time()))
        return int(data[9:12]) if data[:4] == b"HTTP" else 0
    except (OSError, asyncio.TimeoutError, ValueError):
        return 0
    finally:
        if w:
            w.close()


async def person(n, tok):
    todo, k = list(GETS), 0
    while todo:
        k += 1

        async def one(p):
            t = time.time()
            st = await get(p, tok)
            f.write(f"{t:.3f}\t{n}\t{k}\t{p.split('?')[0]}\t{st}\t{time.time() - t:.3f}\n")
            return p if st == 0 or st >= 500 else None
        todo = [p for p in await asyncio.gather(*map(one, todo)) if p]
        if not todo or time.time() > T1:
            return
        if ARM == "manual":
            await asyncio.sleep(random.uniform(5, 30))
        elif ARM == "fixed":
            await asyncio.sleep(1)
        elif ARM == "jitter":
            await asyncio.sleep(random.uniform(0, min(30, 2 ** (k - 1))))
        elif back.is_set():
            await asyncio.sleep(1)  # 처음 돌아온 뒤에 또 실패하면 1초 뒤
        else:
            await back.wait()
        if time.time() > T1:
            return


async def health():
    was_down = False
    while time.time() < T1:
        st = await get("/health", "x")
        if st == 200:
            if was_down:
                back.set()
            up.set()
        else:
            was_down = True
            up.clear()
        await asyncio.sleep(0.2)


async def lag():  # 부하기가 스스로 밀린 시간. 크면 그 판의 응답 시간은 믿지 않는다
    while True:
        t = time.time()
        await asyncio.sleep(0.1)
        if time.time() - t > 0.3:
            print(f"LAG {t:.1f} {time.time() - t - 0.1:.2f}", flush=True)


async def main():
    global up, back
    up, back = asyncio.Event(), asyncio.Event()  # back 은 중단 뒤 처음 돌아온 때 한 번만 켜진다
    h, g = asyncio.create_task(health()), asyncio.create_task(lag())
    await asyncio.sleep(max(0, T0 - time.time()))
    n, th = 0, []
    while time.time() < T1:
        th.append(asyncio.create_task(person(n, TOK[n % USERS])))
        n += 1
        await asyncio.sleep(max(0, T0 + n / RATE - time.time()))
    await asyncio.wait(th, timeout=45)
    h.cancel()
    f.close()

for _ in range(120):
    try:
        if call("GET", "/health")[0] == 200:
            break
    except OSError:
        time.sleep(1)
TOK = [member(i) for i in range(USERS)]
for p in GETS:
    print(p, call("GET", p, tok=TOK[0])[0])
if time.time() > T0:
    sys.exit("준비가 시작 시각을 넘겼다 — 이 판은 버린다")
asyncio.run(main())
