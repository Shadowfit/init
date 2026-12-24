"""백엔드 → AI gRPC 사이의 TCP 중계. AI 가 보내는 답만 /ctl/delay 의 초만큼 늦춘다(AI 자체는 제때 처리한다)."""
import asyncio

delay = 0.0


async def watch():
    global delay
    while True:
        try:
            delay = float(open("/ctl/delay").read())
        except (OSError, ValueError):
            pass
        await asyncio.sleep(0.2)


async def pump(r, w, slow):
    q, last = asyncio.Queue(), 0.0
    loop = asyncio.get_running_loop()

    async def send():
        while True:
            due, data = await q.get()
            await asyncio.sleep(max(0, due - loop.time()))
            if not data:
                w.close()
                return
            w.write(data)
            await w.drain()

    t = asyncio.create_task(send())
    try:
        while True:
            data = await r.read(65536)
            last = max(last, loop.time() + (delay if slow else 0))  # 순서는 지키고 서로 줄 세우지는 않는다
            q.put_nowait((last, data))
            if not data:
                break
        await t
    except (ConnectionError, OSError):
        t.cancel()
        w.close()


def handler(port):
    async def h(r, w):
        try:
            ur, uw = await asyncio.open_connection("shadowfit-ai", port)
        except OSError:
            return w.close()
        await asyncio.gather(pump(r, uw, False), pump(ur, w, True), return_exceptions=True)
    return h


async def main():
    s = [await asyncio.start_server(handler(p), "0.0.0.0", p) for p in (8585, 8586)]
    await asyncio.gather(watch(), *(x.serve_forever() for x in s))

asyncio.run(main())
