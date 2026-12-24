"""AI → 백엔드 gRPC(6565) 사이의 TCP 중계. /ctl/path 가 down 이면 듣기를 멈추고(연결 거부) 붙어 있던 연결도 끊는다 = 백엔드가 내려간 것처럼."""
import asyncio

conns = set()


async def pump(r, w):
    try:
        while data := await r.read(65536):
            w.write(data)
            await w.drain()
    except (ConnectionError, OSError):
        pass
    w.close()


async def handle(r, w):
    try:
        ur, uw = await asyncio.open_connection("shadowfit-backend", 6565)
    except OSError:
        return w.close()
    conns.update((w, uw))
    await asyncio.gather(pump(r, uw), pump(ur, w))
    conns.difference_update((w, uw))


async def main():
    server = None
    while True:
        try:
            up = open("/ctl/path").read().strip() != "down"
        except OSError:
            up = True
        if up and server is None:
            server = await asyncio.start_server(handle, "0.0.0.0", 6565)
        elif not up and server is not None:
            server.close()
            server = None
            for w in list(conns):
                w.transport.abort()
        await asyncio.sleep(0.1)

asyncio.run(main())
