"""좌표 경로(POST /pose/frames) 동시 세션 수별 자원 사용량 — 인스턴스 축소 판단용 (ADR-0014 «사진 경로를 걷어낸 뒤 인스턴스 축소»).

무엇을 재나
---------------------------------------------------------------------------
세션 N개가 앱과 같은 방식(초당 15장, 5장·330ms 묶음)으로 좌표를 보낼 때
  - 컨테이너별 CPU 사용량(코어 수) — cgroup `cpu.stat usage_usec` 의 구간 차이라 표본 오차가 없다
  - 컨테이너별 메모리(`memory.current`, 구간 끝)
  - /pose/frames 응답 지연 p50·p95·p99, 실패 수, rep 완성 수
N 을 늘려 가며 «세션 하나가 코어 몇 개를 먹나» 와 «지연이 무너지는 N» 을 본다.

입력
---------------------------------------------------------------------------
`frontend/lib/motion/fixtures/squat_normal_01.json`(실촬영 좌표, ~2.7fps)을 시간축 선형 보간으로 15fps 로 늘려
끝없이 이어 붙인다. 판정 분석기는 장마다 돌기 때문에 장 수가 앱과 같아야 부하가 같다. 좌표 자체는 보간이라
rep 판정 결과(횟수)는 실기기와 다를 수 있다 — 이 측정은 정확도가 아니라 **비용**을 본다.

못 보는 것
---------------------------------------------------------------------------
- 사진 경로(/pose) 부하. 웹·구형 앱이 남아 사진 경로를 쓰는 동안은 그 몫을 따로 더해야 한다.
- 실제 네트워크(부하기와 서버가 같은 호스트일 수 있다 — 그 경우 부하기 CPU 가 호스트를 같이 먹는다).
- 리포트·피드 같은 운동 밖 API 부하.

실행
---------------------------------------------------------------------------
  python loadtest/measure_pose_frames_capacity.py --spring http://localhost:18080 --ai http://localhost:18000 \
      --sessions 1,5,10,20 --duration 60 --out loadtest/results/<폴더>/result.json
컨테이너 이름은 --containers 로(기본은 격리 스택 shadowfit-iso-*).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import statistics
import subprocess
import sys
import time
from pathlib import Path

import httpx

BATCH_COUNT = 5
BATCH_AGE_MS = 330
NOT_ASSIGNED = {"SESSION_NOT_FOUND", "NO_LEASE"}


def load_frames(path: Path, fps: float) -> tuple[list[list], float, float]:
    """녹화 좌표를 fps 로 보간한다. (프레임 좌표 목록, 한 바퀴 길이(초), 화면비)."""
    rec = json.loads(path.read_text(encoding="utf-8"))
    src = [(f["t"], f["lm"]) for f in rec["frames"] if f["lm"]]
    t_end = src[-1][0]
    out, j, step = [], 0, 1.0 / fps
    t = 0.0
    while t <= t_end:
        while j + 1 < len(src) - 1 and src[j + 1][0] < t:
            j += 1
        (t0, a), (t1, b) = src[j], src[j + 1]
        w = 0.0 if t1 == t0 else min(max((t - t0) / (t1 - t0), 0.0), 1.0)
        out.append([[round(p + (q - p) * w, 5) for p, q in zip(pa, pb)] for pa, pb in zip(a, b)])
        t += step
    return out, len(out) * step, rec.get("aspect") or 0.5625


NO_CGROUP = False


def cg_read(container: str) -> tuple[int, int]:
    """(누적 CPU usec, 현재 메모리 바이트). cgroup v2. --no-cgroup 이면 (0, 0) — 부하기를 컨테이너 안에서 돌릴 때."""
    if NO_CGROUP:
        return 0, 0
    r = subprocess.run(["docker", "exec", container, "sh", "-c",
                        "grep usage_usec /sys/fs/cgroup/cpu.stat; cat /sys/fs/cgroup/memory.current"],
                       capture_output=True, text=True, timeout=30)
    lines = r.stdout.split()
    return int(lines[1]), int(lines[2])


def ai_active_sessions(container: str, workers: int = 3) -> int | None:
    """AI 워커 전부의 shadowfit_ai_active_sessions 합. 못 읽으면 None."""
    if NO_CGROUP:
        return None
    code = ("import urllib.request,re\nn=0\n"
            f"for p in range(8000,{8000 + workers}):\n"
            "    t=urllib.request.urlopen(f'http://localhost:{p}/metrics',timeout=5).read().decode()\n"
            "    n+=int(float(re.search(r'^shadowfit_ai_active_sessions (\\S+)',t,re.M).group(1)))\n"
            "print(n)")
    r = subprocess.run(["docker", "exec", container, "python", "-c", code], capture_output=True, text=True, timeout=30)
    try:
        return int(r.stdout.strip())
    except ValueError:
        return None


async def open_session(http: httpx.AsyncClient, spring: str, tag: str) -> dict:
    email, password = f"cap-{tag}@test.local", "Capass0rd!"
    r = await http.post(f"{spring}/member/signup", json={"username": f"cap{tag}"[:20], "email": email,
                                                          "password": password, "sex": "MALE", "birthDate": "2000-01-01"})
    r.raise_for_status()
    r = await http.post(f"{spring}/member/login", json={"email": email, "password": password})
    r.raise_for_status()
    auth = {"Authorization": f"Bearer {r.json()['accessToken']}"}
    r = await http.patch(f"{spring}/member/onboarding/{email}",
                         json={"selectedPersona": "BEGINNER", "workoutLevel": "BEGINNER", "height": 175.0,
                               "weight": 70.0, "preferredUrl": "https://example.com/squat"}, headers=auth)
    r.raise_for_status()
    r = await http.post(f"{spring}/exercises/sessions", json={"exerciseId": 1, "depthMode": "FULL"}, headers=auth)
    r.raise_for_status()
    b = r.json()
    return {"id": b["sessionId"], "nonce": b.get("sessionNonce"), "auth": auth,
            "headers": {"X-AI-Worker": str(b.get("aiWorkerIndex", 0))}}


async def wait_assigned(http, ai, s, aspect, frame) -> bool:
    payload = {"session_id": s["id"], "session_nonce": s["nonce"], "pose_model": "blazepose_full",
               "image_aspect_ratio": aspect, "frames": [{"t_ms": 0, "lm": frame}]}
    for _ in range(30):
        r = await http.post(f"{ai}/api/v1/pose/frames", json=payload, headers=s["headers"])
        if r.status_code == 200 and r.json().get("skip_reason") not in NOT_ASSIGNED:
            return True
        await asyncio.sleep(1.0)
    return False


async def drive(http, ai, s, frames, loop_sec, aspect, fps, duration, stats, offset):
    """세션 하나 — 촬영 시각대로 묶음을 보낸다. t_ms 는 배정 확인용 0 다음부터."""
    step_ms = 1000.0 / fps
    start = time.monotonic() + offset
    k = 1
    batch: list[dict] = []
    while True:
        t_ms = int(k * step_ms)
        if t_ms / 1000 > duration:
            break
        batch.append({"t_ms": t_ms, "lm": frames[k % len(frames)]})
        k += 1
        if len(batch) < BATCH_COUNT and batch[-1]["t_ms"] - batch[0]["t_ms"] + step_ms < BATCH_AGE_MS:
            continue
        wait = start + batch[-1]["t_ms"] / 1000 - time.monotonic()
        if wait > 0:
            await asyncio.sleep(wait)
        payload = {"session_id": s["id"], "session_nonce": s["nonce"], "pose_model": "blazepose_full",
                   "image_aspect_ratio": aspect, "frames": batch}
        t0 = time.perf_counter()
        try:
            r = await http.post(f"{ai}/api/v1/pose/frames", json=payload, headers=s["headers"])
            ms = (time.perf_counter() - t0) * 1000
            if r.status_code != 200 or not r.json().get("success", True):
                stats["errors"] += 1
                stats["error_samples"].append(f"{r.status_code} {r.text[:120]}")
            else:
                body = r.json()
                stats["lat"].append(ms)
                stats["reps"] += sum(1 for e in body.get("events") or [] if e["type"] == "REP_COMPLETED")
                for sk in body.get("skipped") or []:
                    stats["skipped"][sk["reason"]] = stats["skipped"].get(sk["reason"], 0) + 1
        except httpx.HTTPError as exc:
            stats["errors"] += 1
            stats["error_samples"].append(type(exc).__name__)
        batch = []


def pct(xs, p):
    if not xs:
        return None
    xs = sorted(xs)
    return round(xs[min(len(xs) - 1, int(len(xs) * p))], 1)


async def run_level(args, n, frames, loop_sec, aspect) -> dict:
    limits = httpx.Limits(max_connections=n * 2 + 10, max_keepalive_connections=n * 2 + 10)
    async with httpx.AsyncClient(timeout=30.0, limits=limits) as http:
        # 부하기 프로세스를 여럿 띄워도 가입 이름·이메일이 겹치지 않게. username 은 20자에서 잘리므로 짧게 둔다.
        tag0 = f"{int(time.time()) % 100000}{os.getpid() % 1000:03d}"
        sessions = []
        # 순차 — 가입 rate limit·시작 경합을 피하고, 준비 구간은 측정에서 뺀다.
        # 열자마자 첫 묶음을 보낸다(앱과 같다) — 좌표 세션은 첫 묶음에서 검출기 풀 자리를 돌려주므로, 다 열고 나서
        # 보내면 시작 시점에 자리가 겹쳐 작은 풀(로컬은 워커당 1)에서 StartAnalysis 가 거절된다.
        for i in range(n):
            s = await open_session(http, args.spring, f"{tag0}x{i}")
            if not await wait_assigned(http, args.ai, s, aspect, frames[0]):
                raise RuntimeError(f"N={n}: {i}번째 세션이 배정되지 않았다")
            sessions.append(s)
        await asyncio.sleep(args.settle)
        stats = {"lat": [], "errors": 0, "error_samples": [], "reps": 0, "skipped": {}}
        before = {c: cg_read(c) for c in args.containers}
        w0 = time.monotonic()
        # 세션마다 묶음 시점을 흩는다(앱 사용자는 동시에 시작하지 않는다)
        await asyncio.gather(*(drive(http, args.ai, s, frames, loop_sec, aspect, args.fps, args.duration, stats,
                                     offset=(i / n) * (BATCH_AGE_MS / 1000)) for i, s in enumerate(sessions)))
        wall = time.monotonic() - w0
        after = {c: cg_read(c) for c in args.containers}
        for s in sessions:
            try:
                await http.patch(f"{args.spring}/sessions/{s['id']}/end", headers=s["auth"], timeout=30.0)
            except httpx.HTTPError:
                pass
        # 다음 단계 전에 AI 쪽 세션이 실제로 내려갈 때까지 기다린다(StopAnalysis 는 Spring 아웃박스로 비동기).
        # 안 기다리면 앞 단계 세션의 메모리가 다음 단계에 얹힌다 — 2026-12-16 첫 판이 그렇게 OOM 으로 오염됐다.
        left = None
        for _ in range(60):
            left = ai_active_sessions(args.containers[0], args.ai_workers)
            if NO_CGROUP:
                await asyncio.sleep(20.0)
                break
            if left is not None and left <= 0:
                break
            await asyncio.sleep(2.0)
    cpu = {c: round((after[c][0] - before[c][0]) / 1e6 / wall, 3) for c in args.containers}
    mem = {c: round(after[c][1] / 2**20, 1) for c in args.containers}
    lat = stats["lat"]
    return {"sessions": n, "wall_sec": round(wall, 1), "requests_ok": len(lat), "errors": stats["errors"],
            "error_samples": stats["error_samples"][:5], "reps_completed": stats["reps"], "skipped": stats["skipped"],
            "latency_ms": {"p50": pct(lat, 0.5), "p95": pct(lat, 0.95), "p99": pct(lat, 0.99),
                           "mean": round(statistics.fmean(lat), 1) if lat else None},
            "cpu_cores": cpu, "cpu_cores_total": round(sum(cpu.values()), 3), "mem_mib_end": mem}


async def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--spring", default="http://localhost:18080")
    p.add_argument("--ai", default="http://localhost:18000")
    p.add_argument("--sessions", default="1,5,10,20")
    p.add_argument("--duration", type=float, default=60.0)
    p.add_argument("--settle", type=float, default=5.0)
    p.add_argument("--fps", type=float, default=15.0)
    p.add_argument("--fixture", type=Path,
                   default=Path(__file__).resolve().parents[1] / "frontend/lib/motion/fixtures/squat_normal_01.json")
    p.add_argument("--containers", default="shadowfit-iso-ai,shadowfit-iso-backend,shadowfit-iso-mysql,shadowfit-iso-ai-nginx")
    p.add_argument("--idle", type=float, default=30.0, help="세션 0개 기준선 구간(초)")
    p.add_argument("--out", type=Path)
    p.add_argument("--ai-workers", type=int, default=3, help="AI 워커 수(AI_WORKER_COUNT) — 단계 사이 세션 정리 확인에 쓴다")
    p.add_argument("--no-cgroup", action="store_true",
                   help="컨테이너 CPU·메모리를 안 잰다 — 부하기를 도커 네트워크 안에서 돌려 지연만 볼 때(호스트 포트 전달·부하기 경합 배제)")
    args = p.parse_args()
    global NO_CGROUP
    NO_CGROUP = args.no_cgroup
    args.containers = args.containers.split(",")
    frames, loop_sec, aspect = load_frames(args.fixture, args.fps)
    print(f"좌표 {len(frames)}장 / 한 바퀴 {loop_sec:.1f}초 @ {args.fps:g}fps", flush=True)

    results = []
    before = {c: cg_read(c) for c in args.containers}
    t0 = time.monotonic()
    await asyncio.sleep(args.idle)
    wall = time.monotonic() - t0
    after = {c: cg_read(c) for c in args.containers}
    idle = {"sessions": 0, "wall_sec": round(wall, 1),
            "cpu_cores": {c: round((after[c][0] - before[c][0]) / 1e6 / wall, 3) for c in args.containers},
            "mem_mib_end": {c: round(after[c][1] / 2**20, 1) for c in args.containers}}
    idle["cpu_cores_total"] = round(sum(idle["cpu_cores"].values()), 3)
    results.append(idle)
    print(json.dumps(idle, ensure_ascii=False), flush=True)
    for n in [int(x) for x in args.sessions.split(",")]:
        res = await run_level(args, n, frames, loop_sec, aspect)
        results.append(res)
        print(json.dumps(res, ensure_ascii=False), flush=True)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps({"args": {k: (str(v) if isinstance(v, Path) else v) for k, v in vars(args).items()},
                                        "levels": results}, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
