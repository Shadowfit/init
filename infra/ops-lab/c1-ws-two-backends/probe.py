"""rig.sh 가 부른다: probe.py <폴더> <팔>. 받은 알림을 사람마다 적고, 끝에 «놓친 것 다시 받기»(GET events?afterSeq=0)와 «정지한 회원의 연결이 끊기나» 를 본다."""
import asyncio, json, subprocess, sys, time, urllib.request
from pathlib import Path

import websockets

D, arm = Path(sys.argv[1]), sys.argv[2]
A, B = 8081, 8081 if arm == "one" else 8082


def call(method, port, path, body=None, token=None):
    h = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    r = urllib.request.Request(f"http://127.0.0.1:{port}{path}", json.dumps(body).encode() if body is not None else None, h, method=method)
    with urllib.request.urlopen(r, timeout=20) as x:
        t = x.read().decode()
        return json.loads(t) if t[:1] in ("[", "{") else t


login = lambda i: call("POST", A, "/member/login", {"email": f"m{i}@lab.invalid", "password": "Rig-only-1234"})["accessToken"]


async def main():
    tok = {i: await asyncio.to_thread(login, i) for i in range(41)}
    got, sent, closed = open(D / "got.tsv", "w"), open(D / "sent.tsv", "w"), {}
    ws = {}

    async def reader(i):
        try:
            async for m in ws[i]:
                e = json.loads(m)
                got.write(f"{i}\t{e['groupId']}\t{e['seq']}\t{json.loads(e['payload'])['n']}\t{time.time():.4f}\n")
        except Exception:
            pass
        closed[i] = time.time()

    for i in range(1, 41):  # 1·2 번째는 A, 3·4 번째는 B
        ws[i] = await websockets.connect(f"ws://127.0.0.1:{A if (i - 1) % 4 < 2 else B}/ws/groups/{1 + (i - 1) // 4}?token={tok[i]}")
    rd = [asyncio.create_task(reader(i)) for i in ws]
    await asyncio.sleep(3)
    t0 = time.time()

    async def fault():
        for at, cmd in ((20, "kill"), (35, "start")):
            await asyncio.sleep(max(0, t0 + at - time.time()))
            await asyncio.to_thread(subprocess.run, ["docker", cmd, "c1-redis"], capture_output=True)
            (D / "fault.tsv").open("a").write(f"{cmd}\t{time.time() - t0:.2f}\n")

    f = asyncio.create_task(fault()) if arm == "redisdown" else None
    for n in range(600):
        await asyncio.sleep(max(0, t0 + n / 10 - time.time()))
        g = n % 10
        i = 1 + g * 4 + n // 10 % 4
        s = time.time()
        try:
            await ws[i].send(json.dumps({"type": "LAB", "payload": {"n": n}}))
            sent.write(f"{n}\t{i}\t{g + 1}\t{s:.4f}\t{s - t0:.3f}\n")
        except Exception as x:
            sent.write(f"{n}\t{i}\t{g + 1}\t{s:.4f}\t{s - t0:.3f}\t{x!r}\n")
    if f:
        await f
    await asyncio.sleep(8)
    early = sorted(closed)
    got.flush()
    back = {}
    for i in range(1, 41):
        r = await asyncio.to_thread(call, "GET", A if (i - 1) % 4 < 2 else B, f"/groups/{1 + (i - 1) // 4}/events?afterSeq=0", None, tok[i])
        back[i] = [e["seq"] for e in r]
    (D / "backfill.json").write_text(json.dumps(back))
    # B 에 붙은 4번 회원을 A 에서 정지한다
    mid = (D / "suspend-id.txt").read_text().strip()
    s = time.time()
    await asyncio.to_thread(call, "POST", A, f"/admin/members/{mid}/suspend", {"period": "DAYS_7", "reason": "lab"}, tok[0])
    await asyncio.sleep(5)
    cut = round(closed[4] - s, 3) if 4 in closed else None
    await ws[1].send(json.dumps({"type": "LAB", "payload": {"n": 9999}}))
    await asyncio.sleep(3)
    got.flush()
    after = any(l.split("\t")[0] == "4" and l.split("\t")[3] == "9999" for l in open(D / "got.tsv"))
    (D / "end.json").write_text(json.dumps({"도중에 끊긴 사람": early, "정지 뒤 끊기까지 초": cut, "정지 뒤에도 알림을 받음": after}, ensure_ascii=False))
    [x.cancel() for x in rd]


asyncio.run(main())
