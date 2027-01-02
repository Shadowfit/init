"""동시 운동 세션 부하 — Spring↔AI 전송(gRPC / HTTP+protobuf) 전후 비교용. 부하기에서 실행한다.

단계마다: 세션 N개 열기(프로세스 P개로 나눔) → 다 같이 D초 동안 15fps 좌표 전송 → 한꺼번에 종료 →
세션이 전부 IN_PROGRESS 를 벗어날 때까지 대기. 좌표를 만들고 보내는 함수는 loadtest/measure_pose_frames_capacity.py 것을 그대로 쓴다.

Spring↔AI 를 지나는 구간과 그 지표
  - 세션 시작(StartAnalysis): ready_ms = 시작 요청을 보낸 때부터 AI 가 첫 좌표 묶음을 받아준 때까지(50ms 간격 확인)
  - rep 마다 저장(AI→Spring): 운동 구간의 컨테이너 CPU, 끝난 뒤 DB 의 total_reps 와 부하기가 센 rep 수 대조
  - 종료(StopAnalysis → CompleteAnalysis): drain_sec = 일괄 종료부터 전 세션이 닫힐 때까지
"""

from __future__ import annotations

import argparse
import asyncio
import json
import multiprocessing as mp
import os
import subprocess
import sys
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "loadtest"))
import measure_pose_frames_capacity as base  # noqa: E402

CONTAINERS = ["shadowfit-ai", "shadowfit-backend", "shadowfit-mysql", "shadowfit-ai-nginx"]


async def open_session(http, args, tag, frame, aspect) -> dict:
    email, password = f"cap-{tag}@test.local", "Capass0rd!"
    spring = args.spring
    r = await http.post(f"{spring}/member/signup", json={"username": f"c{tag}"[:20], "email": email,
                                                          "password": password, "sex": "MALE",
                                                          "birthDate": "2000-01-01"})
    r.raise_for_status()
    r = await http.post(f"{spring}/member/login", json={"email": email, "password": password})
    r.raise_for_status()
    auth = {"Authorization": f"Bearer {r.json()['accessToken']}"}
    r = await http.patch(f"{spring}/member/onboarding/{email}",
                         json={"selectedPersona": "BEGINNER", "workoutLevel": "BEGINNER", "height": 175.0,
                               "weight": 70.0, "preferredUrl": "https://example.com/squat"}, headers=auth)
    r.raise_for_status()
    t0 = time.perf_counter()
    r = await http.post(f"{spring}/exercises/sessions", json={"exerciseId": 1, "depthMode": "FULL"}, headers=auth)
    r.raise_for_status()
    start_ms = (time.perf_counter() - t0) * 1000
    b = r.json()
    s = {"id": b["sessionId"], "nonce": b.get("sessionNonce"), "auth": auth,
         "headers": {"X-AI-Worker": str(b.get("aiWorkerIndex", 0))}, "start_ms": start_ms}
    payload = {"session_id": s["id"], "session_nonce": s["nonce"], "pose_model": "blazepose_full",
               "image_aspect_ratio": aspect, "frames": [{"t_ms": 0, "lm": frame}]}
    while True:
        r = await http.post(f"{args.ai}/api/v1/pose/frames", json=payload, headers=s["headers"])
        if r.status_code == 200 and r.json().get("skip_reason") not in base.NOT_ASSIGNED:
            break
        if time.perf_counter() - t0 > 30:
            raise RuntimeError(f"not assigned: {r.status_code} {r.text[:200]}")
        await asyncio.sleep(0.05)
    s["ready_ms"] = (time.perf_counter() - t0) * 1000
    return s


async def drive_ws(args, s, frames, aspect, stats, offset):
    """base.drive 와 같은 시각에 같은 묶음을 보내되 세션당 연결 하나로 — 답을 받고 다음 묶음으로 간다."""
    from websockets.asyncio.client import connect

    url = args.ai.replace("http://", "ws://") + args.ws_path
    step_ms = 1000.0 / args.fps
    try:
        async with connect(url, additional_headers=s["headers"], open_timeout=30, compression=None) as ws:
            start = time.monotonic() + offset
            k, batch = 1, []
            while True:
                t_ms = int(k * step_ms)
                if t_ms / 1000 > args.duration:
                    break
                batch.append({"t_ms": t_ms, "lm": frames[k % len(frames)]})
                k += 1
                if len(batch) < base.BATCH_COUNT and batch[-1]["t_ms"] - batch[0]["t_ms"] + step_ms < base.BATCH_AGE_MS:
                    continue
                wait = start + batch[-1]["t_ms"] / 1000 - time.monotonic()
                if wait > 0:
                    await asyncio.sleep(wait)
                payload = {"session_id": s["id"], "session_nonce": s["nonce"], "pose_model": "blazepose_full",
                           "image_aspect_ratio": aspect, "frames": batch}
                t0 = time.perf_counter()
                await ws.send(json.dumps(payload, separators=(",", ":")))
                body = json.loads(await asyncio.wait_for(ws.recv(), 30))
                if not body.get("success", True):
                    stats["errors"] += 1
                    stats["error_samples"].append(str(body)[:120])
                else:
                    stats["lat"].append((time.perf_counter() - t0) * 1000)
                    stats["reps"] += sum(1 for e in body.get("events") or [] if e["type"] == "REP_COMPLETED")
                    for sk in body.get("skipped") or []:
                        stats["skipped"][sk["reason"]] = stats["skipped"].get(sk["reason"], 0) + 1
                batch = []
    except Exception as exc:  # 끊기면 그 세션은 거기서 끝 — 수를 센다
        stats["errors"] += 1
        stats["error_samples"].append(repr(exc)[:200])


async def worker_async(args, idx, per, tag0, barrier, out):
    frames, loop_sec, aspect = base.load_frames(args.fixture, args.fps)
    limits = httpx.Limits(max_connections=per * 2 + 10, max_keepalive_connections=per * 2 + 10)
    res = {"open_fail": 0, "open_samples": [], "start_ms": [], "ready_ms": [], "end_ms": [], "end_fail": 0, "ids": []}
    stats = {"lat": [], "errors": 0, "error_samples": [], "reps": 0, "skipped": {}}
    async with httpx.AsyncClient(timeout=30.0, limits=limits) as http:
        sessions = []
        for i in range(per):
            try:
                s = await open_session(http, args, f"{tag0}p{idx}x{i}", frames[0], aspect)
                sessions.append(s)
            except Exception as exc:  # 열기 실패는 세고 계속 — 그 수가 결과다
                res["open_fail"] += 1
                res["open_samples"].append(repr(exc)[:200])
        loop = asyncio.get_running_loop()
        await loop.run_in_executor(None, barrier.wait)  # 모두 열림
        await loop.run_in_executor(None, barrier.wait)  # 부모가 CPU 시작점을 찍음
        n = max(len(sessions), 1)
        # 세션마다 좌표의 시작 위치를 한 바퀴에 고르게 흩는다. 안 흩으면 모든 세션의 rep 이 같은 순간에 끝나
        # AI→Spring 저장이 한꺼번에 몰리고, 그 몫이 프레임 지연 꼬리로 잡힌다(2026-12-30 첫 사다리).
        def rotated(i):
            k = len(frames) * (i * args.procs + idx) // max(per * args.procs, 1)
            return frames[k:] + frames[:k]

        def run(i, s):
            offset = ((i + idx / args.procs) / n) * (base.BATCH_AGE_MS / 1000)
            if args.transport == "ws":
                return drive_ws(args, s, rotated(i), aspect, stats, offset)
            return base.drive(http, args.ai, s, rotated(i), loop_sec, aspect, args.fps, args.duration, stats, offset=offset)

        await asyncio.gather(*(run(i, s) for i, s in enumerate(sessions)))
        await loop.run_in_executor(None, barrier.wait)  # 운동 구간 끝
        await loop.run_in_executor(None, barrier.wait)  # 부모가 CPU 끝점을 찍음

        async def end(s):
            t0 = time.perf_counter()
            try:
                r = await http.patch(f"{args.spring}/sessions/{s['id']}/end", headers=s["auth"])
                r.raise_for_status()
                res["end_ms"].append((time.perf_counter() - t0) * 1000)
            except httpx.HTTPError:
                res["end_fail"] += 1

        await asyncio.gather(*(end(s) for s in sessions))
        res["ids"] = [s["id"] for s in sessions]
        res["start_ms"] = [s["start_ms"] for s in sessions]
        res["ready_ms"] = [s["ready_ms"] for s in sessions]
    res.update(stats)
    res["error_samples"] = res["error_samples"][:5]
    out.put(res)


def worker(*a):
    asyncio.run(worker_async(*a))


def ssh(args, script: str, timeout=60) -> str:
    r = subprocess.run(["ssh", "-o", "StrictHostKeyChecking=no", "-o", "ControlMaster=auto", "-o", "ControlPersist=600",
                        "-o", "ControlPath=/tmp/cm-%r@%h", f"ec2-user@{args.target}", "bash -s"],
                       input=script, capture_output=True, text=True, timeout=timeout)
    if r.returncode != 0:
        raise RuntimeError(r.stderr[-500:])
    return r.stdout


def sample_cpu(args) -> dict:
    script = "date +%s.%N\nhead -1 /proc/stat\n"
    for c in CONTAINERS:
        script += (f"d=/sys/fs/cgroup/system.slice/docker-$(docker inspect -f '{{{{.Id}}}}' {c}).scope\n"
                   f"echo {c} $(grep usage_usec $d/cpu.stat | cut -d' ' -f2) $(cat $d/memory.current) "
                   f"$(docker inspect -f '{{{{.State.OOMKilled}}}} {{{{.RestartCount}}}}' {c})\n")
    lines = ssh(args, script).split("\n")
    jiffies = [int(x) for x in lines[1].split()[1:]]
    out = {"t": float(lines[0]), "host_busy": sum(jiffies) - jiffies[3] - jiffies[4], "host_total": sum(jiffies), "c": {}}
    for ln in lines[2:]:
        if ln.strip():
            name, usec, mem, oom, restarts = ln.split()
            out["c"][name] = {"usec": int(usec), "mem": int(mem), "oom": oom, "restarts": int(restarts)}
    return out


def mysql(args, sql: str) -> list[list[str]]:
    out = ssh(args, f"docker exec -i shadowfit-mysql sh -c 'MYSQL_PWD=\"$MYSQL_ROOT_PASSWORD\" mysql -uroot -N shadowfit' <<'SQL'\n{sql}\nSQL\n")
    return [ln.split("\t") for ln in out.splitlines() if ln]


def scrape(args) -> dict:
    """서비스가 스스로 센 값. 못 읽어도 판은 계속한다."""
    out = {}
    try:
        out["backend"] = [ln for ln in ssh(args, "docker exec shadowfit-backend wget -qO- http://localhost:9090/actuator/prometheus\n").splitlines()
                          if ln.startswith("shadowfit_") and "_bucket" not in ln]
    except Exception as exc:
        out["backend_error"] = str(exc)[:200]
    try:
        code = ("import urllib.request\n"
                "for p in (8000,8001,8002):\n"
                "    t=urllib.request.urlopen(f'http://localhost:{p}/metrics',timeout=5).read().decode()\n"
                "    print('\\n'.join(f'{p} {l}' for l in t.splitlines() if l.startswith('shadowfit_') and '_bucket' not in l))\n")
        out["ai"] = ssh(args, f"docker exec -i shadowfit-ai python - <<'PY'\n{code}PY\n").splitlines()
    except Exception as exc:
        out["ai_error"] = str(exc)[:200]
    return out


def dist(xs):
    return {"n": len(xs), "p50": base.pct(xs, 0.5), "p95": base.pct(xs, 0.95), "p99": base.pct(xs, 0.99),
            "max": round(max(xs), 1) if xs else None}


def run_level(args, n: int, tag: str) -> dict:
    per = n // args.procs
    barrier = mp.Barrier(args.procs + 1)
    q: mp.Queue = mp.Queue()
    ps = [mp.Process(target=worker, args=(args, i, per, tag, barrier, q)) for i in range(args.procs)]
    t_open = time.monotonic()
    for p in ps:
        p.start()
    barrier.wait(timeout=600)
    open_sec = time.monotonic() - t_open
    time.sleep(args.settle)
    before = sample_cpu(args)
    barrier.wait(timeout=60)
    barrier.wait(timeout=args.duration + 300)
    after = sample_cpu(args)
    t_end = time.monotonic()
    barrier.wait(timeout=60)
    results = [q.get(timeout=600) for _ in ps]
    for p in ps:
        p.join(timeout=60)

    merged = {k: [x for r in results for x in r[k]] for k in ("lat", "start_ms", "ready_ms", "end_ms", "ids")}
    ids = ",".join(map(str, merged["ids"])) or "0"
    while True:
        left = int(mysql(args, f"SELECT COUNT(*) FROM exercise_sessions WHERE id IN ({ids}) AND status='IN_PROGRESS';")[0][0])
        if left == 0 or time.monotonic() - t_end > args.drain_limit:
            break
        time.sleep(0.5)
    drain_sec = time.monotonic() - t_end
    status = {r[0]: {"sessions": int(r[1]), "total_reps": int(r[2])} for r in mysql(
        args, f"SELECT status, COUNT(*), COALESCE(SUM(total_reps),0) FROM exercise_sessions WHERE id IN ({ids}) GROUP BY status;")}

    wall = after["t"] - before["t"]
    skipped: dict[str, int] = {}
    for r in results:
        for k, v in r["skipped"].items():
            skipped[k] = skipped.get(k, 0) + v
    return {
        "sessions": n, "opened": len(merged["ids"]), "open_fail": sum(r["open_fail"] for r in results),
        "open_samples": [x for r in results for x in r["open_samples"]][:5],
        "open_sec": round(open_sec, 1), "drive_wall_sec": round(wall, 1),
        "frames_ms": dist(merged["lat"]), "start_ms": dist(merged["start_ms"]), "ready_ms": dist(merged["ready_ms"]),
        "end_ms": dist(merged["end_ms"]), "end_fail": sum(r["end_fail"] for r in results),
        "drain_sec": round(drain_sec, 1), "not_closed": left,
        "errors": sum(r["errors"] for r in results), "error_samples": [x for r in results for x in r["error_samples"]][:5],
        "skipped": skipped, "reps_client": sum(r["reps"] for r in results), "db_status": status,
        "cpu_cores": {c: round((after["c"][c]["usec"] - before["c"][c]["usec"]) / 1e6 / wall, 3) for c in CONTAINERS},
        "host_busy_pct": round(100 * (after["host_busy"] - before["host_busy"]) / (after["host_total"] - before["host_total"]), 1),
        "mem_mib": {c: round(after["c"][c]["mem"] / 2**20) for c in CONTAINERS},
        "oom_restarts": {c: [after["c"][c]["oom"], after["c"][c]["restarts"]] for c in CONTAINERS},
        "metrics": scrape(args),
    }


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--target", required=True)
    p.add_argument("--levels", default="42,84,126")
    p.add_argument("--procs", type=int, default=6)
    p.add_argument("--duration", type=float, default=90.0)
    p.add_argument("--settle", type=float, default=10.0)
    p.add_argument("--fps", type=float, default=15.0)
    p.add_argument("--drain-limit", type=float, default=180.0)
    p.add_argument("--fixture", type=Path, default=ROOT / "frontend/lib/motion/fixtures/squat_normal_01.json")
    p.add_argument("--label", required=True, help="판 이름 — 예: r1-A")
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--ws-path", default="/api/v1/pose/stream")
    p.add_argument("--transport", choices=["http", "ws"], default="http")
    p.add_argument("--batch-count", type=int, default=5)
    p.add_argument("--batch-age-ms", type=int, default=330)
    args = p.parse_args()
    base.BATCH_COUNT, base.BATCH_AGE_MS = args.batch_count, args.batch_age_ms  # 부하기는 fork 라 자식이 물려받는다
    args.spring = f"http://{args.target}:8080"
    args.ai = f"http://{args.target}:8000"
    args.out.mkdir(parents=True, exist_ok=True)
    out = {"label": args.label, "args": {k: str(v) for k, v in vars(args).items()},
           "loader_nproc": os.cpu_count(), "levels": []}
    for n in [int(x) for x in args.levels.split(",")]:
        tag = f"{int(time.time()) % 1000000}"
        res = run_level(args, n, tag)
        out["levels"].append(res)
        print(json.dumps({k: v for k, v in res.items() if k != "metrics"}, ensure_ascii=False), flush=True)
        (args.out / f"{args.label}.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
        if res["opened"] != n or not res["frames_ms"]["n"]:
            sys.exit(f"부하가 다 안 들어갔다: opened={res['opened']}/{n} {res['open_samples'][:1]}")
        time.sleep(20)


if __name__ == "__main__":
    main()
