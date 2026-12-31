"""Spring ↔ AI 사이의 TCP 중계 — 방향별로 끊거나 답을 늦춘다.

  8080  AI → 백엔드(`/internal/ai/*`)        제어 파일 /tmp/to_backend
  8000  백엔드 → ai-nginx(`/internal/analysis/*`) 제어 파일 /tmp/to_ai

제어 파일 내용: `ok`(기본) · `down`(듣기를 멈추고 붙어 있던 연결도 끊는다) · `delay <초>`(상대의 답만 늦춘다 —
요청은 제때 도착해 처리되므로, 호출자가 먼저 포기한 뒤의 중복 처리를 볼 수 있다). 프레임 경로(앱→AI)는 지나지 않는다.
"""
import asyncio

LINKS = {"to_backend": (8080, "shadowfit-backend", 8080), "to_ai": (8000, "ai-nginx", 8000)}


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
    try:
        while data := await reader.read(65536):
            if name:
                kind, seconds = mode(name)
                if kind == "delay":
                    await asyncio.sleep(seconds)
            writer.write(data)
            await writer.drain()
    except (ConnectionError, OSError):
        pass
    writer.close()


async def watch(name):
    port, host, upstream_port = LINKS[name]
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
    await asyncio.gather(*(watch(name) for name in LINKS))


asyncio.run(main())
