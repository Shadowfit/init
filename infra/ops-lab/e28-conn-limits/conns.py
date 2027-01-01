"""연결을 만든다. conns.py <서버 IP> <api|ai> <hold|burst|rate> <N> [초]   — 결과 한 줄 JSON
  hold  N개를 차례로 열어 한 번씩 물은 뒤 붙들고 있다가(기본 15초) 같은 연결로 다시 묻는다 — 앱을 켜 둔 사용자
  burst N개가 같은 순간에 새로 접속해 한 번 묻는다 — 몰려드는 사용자
  rate  초당 N건을 연결 50개로 나눠 계속 묻는다(기본 75초) — nginx 가 뒤쪽에 새 연결을 얼마나 만드나
프로세스 4개로 나눈다. 오류는 부하기 쪽(파일·포트 부족)과 서버 쪽을 따로 센다."""
import asyncio, collections, errno, json, multiprocessing as mp, resource, ssl, sys, time

IP, SVC, MODE, N = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
SEC = float(sys.argv[5]) if len(sys.argv) > 5 else {"hold": 15, "burst": 0, "rate": 75}[MODE]
HOST, P, TO = SVC + ".lab.internal", 4, 20
LOCAL = {errno.EMFILE: "부하기 파일 부족", errno.EADDRNOTAVAIL: "부하기 포트 부족"}


def why(e):
    if isinstance(e, OSError) and e.errno in LOCAL:
        return LOCAL[e.errno]
    return "시간 초과" if isinstance(e, (TimeoutError, asyncio.TimeoutError)) else type(e).__name__


async def ask(r, w, k):
    w.write(f"GET /health HTTP/1.1\r\nHost: {HOST}\r\nX-AI-Worker: {k % 2}\r\n\r\n".encode())
    head = await r.readuntil(b"\r\n\r\n")
    low = head.lower()
    if b"content-length:" in low:
        await r.readexactly(int(low.split(b"content-length:")[1].split(b"\r\n")[0]))
    elif b"chunked" in low:
        while (size := int((await r.readline()).strip(), 16)) >= 0:
            await r.readexactly(size + 2)
            if not size:
                break
    return head.split(b" ")[1].decode()


async def worker(idx, n, start):
    ctx = ssl._create_unverified_context()
    res, lat = {"first": collections.Counter(), "again": collections.Counter()}, []
    opened = []

    async def open1(k, gate=None):
        t = time.monotonic()
        try:
            async with asyncio.timeout(TO):
                if gate:
                    async with gate:
                        r, w = await asyncio.open_connection(IP, 443, ssl=ctx, server_hostname=HOST, ssl_handshake_timeout=TO)
                        st = await ask(r, w, k)
                else:
                    r, w = await asyncio.open_connection(IP, 443, ssl=ctx, server_hostname=HOST, ssl_handshake_timeout=TO)
                    st = await ask(r, w, k)
            opened.append((k, r, w))
            lat.append(time.monotonic() - t)
        except Exception as e:
            st = why(e)
        res["first"][st] += 1

    await asyncio.sleep(max(0, start - time.time()))
    t0 = time.monotonic()
    if MODE == "rate":
        conns = asyncio.Queue()
        for k in range(50 // P + 1):
            conns.put_nowait((k, None, None))

        async def one(k):
            t = time.monotonic()
            _, r, w = await conns.get()
            try:
                async with asyncio.timeout(TO):
                    if w is None:
                        r, w = await asyncio.open_connection(IP, 443, ssl=ctx, server_hostname=HOST)
                    st = await ask(r, w, k)
            except Exception as e:
                st, w = why(e), None
            conns.put_nowait((k, r, w))
            lat.append(time.monotonic() - t)
            res["first"][st] += 1

        tasks, i = [], 0
        while time.monotonic() - t0 < SEC:
            tasks.append(asyncio.create_task(one(i)))
            i += 1
            await asyncio.sleep(max(0, t0 + i / n - time.monotonic()))
        await asyncio.gather(*tasks)
    else:
        gate = asyncio.Semaphore(50) if MODE == "hold" else None
        await asyncio.gather(*(open1(k, gate) for k in range(n)))
        t_open = time.monotonic() - t0
        if MODE == "hold":
            await asyncio.sleep(max(SEC, start + OPEN + SEC - time.time()))

            async def again(k, r, w):
                try:
                    async with asyncio.timeout(TO):
                        st = await ask(r, w, k)
                except Exception as e:
                    st = why(e)
                res["again"][st] += 1

            await asyncio.gather(*(again(*o) for o in opened))
    for _, _, w in opened:
        w.transport.abort()
    return dict(first=res["first"], again=res["again"], lat=lat, opened=len(opened), open_s=t_open if MODE != "rate" else 0)


OPEN = N / 400  # hold 에서 프로세스들이 모두 열 때까지 기다리는 어림


def main(a):
    return asyncio.run(worker(*a))


if __name__ == "__main__":
    resource.setrlimit(resource.RLIMIT_NOFILE, (200000, 200000))
    start = time.time() + 1.5
    share = [N // P + (i < N % P) for i in range(P)]
    with mp.Pool(P) as pool:
        rs = pool.map(main, [(i, s, start) for i, s in enumerate(share)])
    tot = lambda k: dict(sum((collections.Counter(r[k]) for r in rs), collections.Counter()))
    lat = sorted(x for r in rs for x in r["lat"]) or [0]
    print(json.dumps({"start": start, "end": time.time(), "svc": SVC, "mode": MODE, "n": N, "first": tot("first"), "again": tot("again"), "opened": sum(r["opened"] for r in rs),
                      "open_s": round(max(r["open_s"] for r in rs), 1), "p50": round(lat[len(lat) // 2], 3), "p95": round(lat[int(len(lat) * .95)], 3), "max": round(lat[-1], 3)}, ensure_ascii=False))
