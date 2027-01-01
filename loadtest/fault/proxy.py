"""Spring ↔ AI 사이의 TCP 중계 — 방향별로 끊거나 답을 늦춘다.

  6565       AI → 백엔드(gRPC 콜백)                제어 파일 /tmp/to_backend
  8585~8587  백엔드 → AI(gRPC 명령, 워커마다 한 포트)  제어 파일 /tmp/to_ai

제어 파일 내용: `ok`(기본) · `down`(듣기를 멈추고 붙어 있던 연결도 끊는다) · `delay <초>`(상대의 답만 늦춘다 —
요청은 제때 도착해 처리되므로, 호출자가 먼저 포기한 뒤의 중복 처리를 볼 수 있다). 프레임 경로(앱→AI)는 지나지 않는다.
"""
import asyncio

# 방향 → (듣는 포트, 넘길 호스트, 넘길 포트) 목록. AI 워커 3개(AI_WORKER_COUNT) 기준이다.
LINKS = {"to_backend": [(6565, "shadowfit-backend", 6565)],
         "to_ai": [(port, "shadowfit-ai", port) for port in (8585, 8586, 8587)]}


def mode(name):
    try:
        with open(f"/tmp/{name}") as f:
            parts = f.read().split()
    except OSError:
        return "ok", 0.0
    if not parts:
        return "ok", 0.0
    return parts[0], float(parts[1]) if len(parts) > 1 else 0.0


async def pump(reader, writer, name=None):
    # gRPC 는 연결 하나에 여러 호출이 겹쳐 오간다. 조각마다 «받은 시각 + 지연» 에 내보내야 지연이 쌓이지 않는다.
    loop = asyncio.get_running_loop()
    queue = asyncio.Queue()

    async def receive():
        try:
            while data := await reader.read(65536):
                kind, seconds = mode(name) if name else ("ok", 0.0)
                queue.put_nowait((loop.time() + (seconds if kind == "delay" else 0.0), data))
        except (ConnectionError, OSError):
            pass
        queue.put_nowait((0.0, b""))

    receiver = asyncio.create_task(receive())
    try:
        while True:
            due, data = await queue.get()
            if not data:
                break
            await asyncio.sleep(max(0.0, due - loop.time()))
            writer.write(data)
            await writer.drain()
    except (ConnectionError, OSError):
        pass
    finally:
        receiver.cancel()
    writer.close()


async def watch(name, port, host, upstream_port):
    conns = set()

    async def handle(reader, writer):
        conns.add(writer)  # 상대에 붙는 동안 끊겨도 같이 끊기게
        try:
            up_reader, up_writer = await asyncio.open_connection(host, upstream_port)
        except OSError:
            conns.discard(writer)
            return writer.close()
        if mode(name)[0] == "down":
            conns.discard(writer)
            up_writer.close()
            return writer.close()
        conns.add(up_writer)
        await asyncio.gather(pump(reader, up_writer), pump(up_reader, writer, name))
        conns.difference_update((writer, up_writer))

    server = None
    while True:
        up = mode(name)[0] != "down"
        if up and server is None:
            server = await asyncio.start_server(handle, "0.0.0.0", port)
        elif not up and server is not None:
            server.close()
            server = None
            for w in list(conns):
                w.transport.abort()
        await asyncio.sleep(0.1)


async def main():
    await asyncio.gather(*(watch(name, *link) for name, links in LINKS.items() for link in links))


if __name__ == "__main__":
    asyncio.run(main())
