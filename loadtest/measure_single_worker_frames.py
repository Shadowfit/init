"""AI 워커 «하나» 가 좌표 세션(POST /pose/frames)을 몇 개까지 감당하나 — 워커 수 축소 판단용 (2026-12-21).

왜
---------------------------------------------------------------------------
2026-12-20 사진 경로(`/pose`)와 검출기 풀을 걷어낸 뒤 실시간 워커의 일은 «좌표 → 각도 → 상태 갱신» 뿐이다.
워커를 3개로 나눈 근거(`docs/decisions/per-process-ceiling-cause.md`, GIL 이 프로세스당 처리량을 묶는다)는
사진 경로의 MediaPipe 추론 비용에서 나왔다. 워커 1개로 목표 동시 세션을 받으면 고정 라우팅(X-AI-Worker)·워커별
서킷·워커 번호 기록이 할 일이 없어진다. 12-17 xlarge 측정(`results/pose-frames-capacity-xlarge-ceiling-2026-12-17`)은
워커 3개 고정이라 «하나의 천장» 을 직접 재지 않았다.

어떻게
---------------------------------------------------------------------------
Spring·MySQL·nginx 없이 AI 워커 프로세스 하나만 띄운다(운영 entrypoint 가 워커마다 하는 것과 같은 `uvicorn app.main:app`).
  - 가짜 Spring gRPC 서버를 같이 띄워 AI 가 보내는 rep 저장·미인정·완료 콜백을 성공으로 받는다(콜백 재시도가 부하를 왜곡하지 않게).
  - 세션은 gRPC `StartAnalysis` 로 직접 연다 — 운영 Spring 이 보내는 것처럼 스쿼트 정답지(V4 시드 37프레임)를 실어서
    (정답지가 없으면 DTW 채점이 빠져 비용이 작게 나온다).
  - 부하기 프로세스 여럿이 세션마다 앱과 같은 방식(15fps, 5장·330ms 묶음)으로 `squat_normal_01` 좌표를 보낸다
    (`measure_pose_frames_capacity.py` 와 같은 보간).
  - AI 프로세스 CPU 는 그 프로세스의 누적 CPU 시간 차이(Windows GetProcessTimes / 리눅스 /proc), 지연은 부하기에서 잰 왕복.
  - 부하기 프로세스마다 자기 CPU 도 적는다 — 부하기가 먼저 막혔는지 가르려고.

못 보는 것
---------------------------------------------------------------------------
- 운영 박스의 다른 컨테이너(Spring·MySQL)와 코어 다툼. 이 측정은 «워커 하나의 GIL 천장» 만 본다.
- Windows 에서 돌리면 uvloop·httptools 가 없다(운영 리눅스 이미지에는 있다) → HTTP 처리 몫이 운영보다 크게 나와 보수적이다.
- 부하기와 같은 호스트면 하이퍼스레드 짝이 겹칠 수 있다. 결과의 «부하기 CPU» 를 같이 볼 것.

실행 (ai-server 의 venv 파이썬으로)
---------------------------------------------------------------------------
  E:/init/ai-server/.venv/Scripts/python.exe loadtest/measure_single_worker_frames.py \
      --sessions 10,20,30,40,50,60,80 --duration 60 --procs 2 --out loadtest/results/<폴더>/result.json
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import random
import re
import subprocess
import sys
import time
from concurrent import futures
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AI_DIR = ROOT / "ai-server"
TOKEN = "measure-token"
BATCH_COUNT = 5
BATCH_AGE_MS = 330


# ── 공통 ────────────────────────────────────────────────────────────────

def _grpc_modules():
    sys.path.insert(0, str(AI_DIR))
    import exercise_pb2 as pb  # noqa: PLC0415 — ai-server 에 커밋된 스텁
    import exercise_pb2_grpc as pbg  # noqa: PLC0415
    return pb, pbg


def load_frames(path: Path, fps: float) -> tuple[list[list], float]:
    """녹화 좌표를 fps 로 선형 보간한다(measure_pose_frames_capacity.load_frames 와 같은 방식). (프레임 목록, 화면비)."""
    rec = json.loads(path.read_text(encoding="utf-8"))
    src = [(f["t"], f["lm"]) for f in rec["frames"] if f["lm"]]
    t_end = src[-1][0]
    out, j, step, t = [], 0, 1.0 / fps, 0.0
    while t <= t_end:
        while j + 1 < len(src) - 1 and src[j + 1][0] < t:
            j += 1
        (t0, a), (t1, b) = src[j], src[j + 1]
        w = 0.0 if t1 == t0 else min(max((t - t0) / (t1 - t0), 0.0), 1.0)
        out.append([[round(p + (q - p) * w, 5) for p, q in zip(pa, pb)] for pa, pb in zip(a, b)])
        t += step
    return out, rec.get("aspect") or 0.5625


def load_reference(pb):
    """V4 시드 SQL 에서 스쿼트 정답지 37프레임을 읽는다 — Spring 이 StartAnalysis 에 싣는 것과 같은 문자열."""
    sql = (ROOT / "backend/src/main/resources/db/migration/V4__seed_squat_reference.sql").read_text(encoding="utf-8")
    rows = re.findall(r"\(1, ([\d.]+), '(\[.*?\])'\)", sql)
    return [pb.PoseDataRequest(timestamp_sec=float(t), joint_coordinates=j) for t, j in rows]


def cpu_seconds(pid: int) -> float:
    """프로세스 누적 CPU(사용자+커널) 초."""
    if os.name == "nt":
        import ctypes  # noqa: PLC0415
        from ctypes import wintypes  # noqa: PLC0415
        k32 = ctypes.windll.kernel32
        h = k32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            raise OSError(f"OpenProcess({pid}) 실패")
        try:
            c, e, kt, ut = (wintypes.FILETIME() for _ in range(4))
            if not k32.GetProcessTimes(h, ctypes.byref(c), ctypes.byref(e), ctypes.byref(kt), ctypes.byref(ut)):
                raise OSError("GetProcessTimes 실패")
            ft = lambda f: (f.dwHighDateTime << 32 | f.dwLowDateTime) / 1e7  # noqa: E731
            return ft(kt) + ft(ut)
        finally:
            k32.CloseHandle(h)
    with open(f"/proc/{pid}/stat") as f:
        parts = f.read().rsplit(")", 1)[1].split()
    tick = os.sysconf("SC_CLK_TCK")
    return (int(parts[11]) + int(parts[12])) / tick


def rss_mib(pid: int) -> float | None:
    if os.name == "nt":
        import ctypes  # noqa: PLC0415
        from ctypes import wintypes  # noqa: PLC0415

        class PMC(ctypes.Structure):
            _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD),
                        ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                        ("a", ctypes.c_size_t), ("b", ctypes.c_size_t), ("c", ctypes.c_size_t),
                        ("d", ctypes.c_size_t), ("PagefileUsage", ctypes.c_size_t), ("e", ctypes.c_size_t)]
        h = ctypes.windll.kernel32.OpenProcess(0x1000 | 0x0010, False, pid)
        if not h:
            return None
        try:
            m = PMC(cb=ctypes.sizeof(PMC))
            if not ctypes.windll.psapi.GetProcessMemoryInfo(h, ctypes.byref(m), m.cb):
                return None
            return m.WorkingSetSize / 2**20
        finally:
            ctypes.windll.kernel32.CloseHandle(h)
    with open(f"/proc/{pid}/status") as f:
        for line in f:
            if line.startswith("VmRSS:"):
                return int(line.split()[1]) / 1024
    return None


def pct(xs, p):
    if not xs:
        return None
    xs = sorted(xs)
    return round(xs[min(len(xs) - 1, int(len(xs) * p / 100))], 1)


# ── 가짜 Spring ─────────────────────────────────────────────────────────

def run_fake_spring(port: int) -> None:
    import grpc  # noqa: PLC0415
    pb, pbg = _grpc_modules()
    counts = {"pose_batch": 0, "rejected": 0, "complete": 0, "feedback": 0}

    class Fake(pbg.ExerciseServiceServicer):
        def SavePoseDataBatch(self, request, context):
            counts["pose_batch"] += 1
            return pb.PoseDataResponse(success=True, session_id=request.session_id)

        def SaveRejectedAttempt(self, request, context):
            counts["rejected"] += 1
            return pb.RejectedAttemptResponse(success=True)

        def CompleteAnalysis(self, request, context):
            counts["complete"] += 1
            return pb.SessionCompleteResponse(session_id=request.session_id)

        def ReportFeedbackBatch(self, request, context):
            counts["feedback"] += 1
            return pb.FeedbackBatchResponse(session_id=request.session_id)

    server = grpc.server(futures.ThreadPoolExecutor(max_workers=16))
    pbg.add_ExerciseServiceServicer_to_server(Fake(), server)
    server.add_insecure_port(f"127.0.0.1:{port}")
    server.start()
    print("fake-spring ready", flush=True)
    try:
        while True:
            time.sleep(5)
            print("fake-spring " + json.dumps(counts), flush=True)
    except KeyboardInterrupt:
        server.stop(0)


# ── AI 워커 ─────────────────────────────────────────────────────────────

def run_ai(http_port: int, pid_file: Path) -> None:
    """운영 entrypoint 가 워커 하나에 하는 것: `uvicorn app.main:app --port <p>`. pid 를 적는다(venv 리다이렉터 우회)."""
    os.chdir(AI_DIR)
    sys.path.insert(0, str(AI_DIR))
    pid_file.write_text(str(os.getpid()))
    import uvicorn  # noqa: PLC0415
    uvicorn.run("app.main:app", host="127.0.0.1", port=http_port, log_level="warning")


# ── 부하기 ─────────────────────────────────────────────────────────────

def run_load(args) -> None:
    """세션 id 목록을 받아 StartAnalysis 로 열고 duration 동안 좌표를 보낸다. 결과 JSON 한 줄을 stdout 에."""
    import grpc  # noqa: PLC0415
    import httpx  # noqa: PLC0415
    pb, pbg = _grpc_modules()
    ids = [int(x) for x in args.ids.split(",")]
    frames, aspect = load_frames(Path(args.fixture), 15.0)
    ref = load_reference(pb)
    ch = grpc.insecure_channel(f"127.0.0.1:{args.grpc_port}")
    stub = pbg.ExerciseServiceStub(ch)
    md = (("authorization", f"Bearer {TOKEN}"),)
    for sid in ids:
        r = stub.StartAnalysis(pb.AnalyzeRequest(
            exercise_id=1, session_id=sid, reference_poses=ref, persona="BEGINNER", session_nonce=f"n{sid}",
            exercise_code="SQUAT", depth_mode="FULL", input_source="DEVICE"), metadata=md, timeout=30)
        if not r.success:
            raise SystemExit(f"StartAnalysis {sid} 실패")

    lat, stats = [], {"ok": 0, "http_err": 0, "rejected_batch": 0, "skipped": {}, "accepted": 0, "reps": 0}
    interval = BATCH_AGE_MS / 1000.0
    frame_ms = 1000.0 / 15.0
    warm_until = time.monotonic() + args.warmup
    stop_at = warm_until + args.duration

    async def one(http, sid, offset):
        await asyncio.sleep(offset)
        k = random.randrange(len(frames))
        t_ms, nxt = 1000.0, time.monotonic()
        while time.monotonic() < stop_at:
            batch = []
            for _ in range(BATCH_COUNT):
                batch.append({"t_ms": int(t_ms), "lm": frames[k % len(frames)]})
                k += 1
                t_ms += frame_ms
            body = {"session_id": sid, "session_nonce": f"n{sid}", "pose_model": "blazepose_full",
                    "image_aspect_ratio": aspect, "frames": batch}
            t0 = time.monotonic()
            p0 = time.perf_counter()  # Windows 의 monotonic 은 15.6ms 눈금이라 지연은 perf_counter 로 잰다
            try:
                r = await http.post(f"http://127.0.0.1:{args.http_port}/api/v1/pose/frames", json=body)
                dt = (time.perf_counter() - p0) * 1000
                if t0 >= warm_until:
                    lat.append(dt)
                    if r.status_code != 200:
                        stats["http_err"] += 1
                    else:
                        j = r.json()
                        stats["ok"] += 1
                        if not j.get("success"):
                            stats["rejected_batch"] += 1
                        stats["accepted"] += j.get("accepted") or 0
                        for s in j.get("skipped") or []:
                            reason = s.get("reason") if isinstance(s, dict) else str(s)
                            stats["skipped"][reason] = stats["skipped"].get(reason, 0) + 1
                        stats["reps"] += sum(1 for e in j.get("events") or [] if e.get("type") == "REP_COMPLETED")
            except httpx.HTTPError:
                if t0 >= warm_until:
                    stats["http_err"] += 1
            nxt += interval
            await asyncio.sleep(max(0.0, nxt - time.monotonic()))

    async def main():
        limits = httpx.Limits(max_connections=len(ids) + 4, max_keepalive_connections=len(ids) + 4)
        async with httpx.AsyncClient(timeout=30.0, limits=limits) as http:
            await asyncio.gather(*(one(http, sid, random.random() * interval) for sid in ids))

    c0 = time.process_time()
    asyncio.run(main())
    for sid in ids:
        stub.StopAnalysis(pb.StopRequest(session_id=sid), metadata=md, timeout=30)
    stats["loadgen_cpu_s"] = time.process_time() - c0
    stats["lat"] = lat
    print("RESULT " + json.dumps(stats), flush=True)


# ── 지휘 ───────────────────────────────────────────────────────────────

def orchestrate(args) -> int:
    py = sys.executable
    here = str(Path(__file__).resolve())
    env = dict(os.environ, INTERNAL_API_TOKEN=TOKEN, BACKEND_GRPC_ADDRESS=f"127.0.0.1:{args.spring_port}",
               AI_GRPC_PORT=str(args.grpc_port), AI_WORKER_COUNT="1", PYTHONUNBUFFERED="1",
               PYTHONIOENCODING="utf-8")
    logdir = (Path(args.out).parent if args.out else Path(".")).resolve()
    logdir.mkdir(parents=True, exist_ok=True)
    pid_file = logdir / "ai.pid"
    spring = subprocess.Popen([py, here, "fake-spring", "--spring-port", str(args.spring_port)], env=env,
                              stdout=open(logdir / "fake-spring.log", "w", encoding="utf-8"), stderr=subprocess.STDOUT)
    ai = subprocess.Popen([py, here, "ai", "--http-port", str(args.http_port), "--pid-file", str(pid_file)], env=env,
                          stdout=open(logdir / "ai.log", "w", encoding="utf-8"), stderr=subprocess.STDOUT)
    try:
        import httpx  # noqa: PLC0415
        for _ in range(120):
            try:
                if httpx.get(f"http://127.0.0.1:{args.http_port}/health", timeout=2).status_code == 200:
                    break
            except httpx.HTTPError:
                pass
            time.sleep(1)
        else:
            raise SystemExit("AI 워커가 2분 안에 안 떴다 — ai.log 참고")
        ai_pid = int(pid_file.read_text())
        print(f"AI pid={ai_pid}", flush=True)

        # 기준선: 세션 0개
        c0, w0 = cpu_seconds(ai_pid), time.monotonic()
        time.sleep(args.idle)
        idle = {"sessions": 0, "ai_cpu_cores": round((cpu_seconds(ai_pid) - c0) / (time.monotonic() - w0), 3),
                "ai_rss_mib": rss_mib(ai_pid)}
        print(json.dumps(idle), flush=True)
        levels, next_id = [idle], 1000
        for n in [int(x) for x in args.sessions.split(",")]:
            ids = list(range(next_id, next_id + n))
            next_id += n
            groups = [ids[i::args.procs] for i in range(args.procs) if ids[i::args.procs]]
            procs = [subprocess.Popen([py, here, "load", "--ids", ",".join(map(str, g)), "--http-port", str(args.http_port),
                                       "--grpc-port", str(args.grpc_port), "--duration", str(args.duration),
                                       "--warmup", str(args.warmup), "--fixture", str(args.fixture)],
                                      env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                      encoding="utf-8") for g in groups]
            time.sleep(args.warmup + 2)  # 세션 열기·워밍업이 끝난 뒤부터 AI CPU 를 잰다
            c0, w0 = cpu_seconds(ai_pid), time.monotonic()
            time.sleep(max(1.0, args.duration - 4))
            ai_cores = (cpu_seconds(ai_pid) - c0) / (time.monotonic() - w0)
            rss = rss_mib(ai_pid)
            merged = {"ok": 0, "http_err": 0, "rejected_batch": 0, "accepted": 0, "reps": 0, "skipped": {},
                      "loadgen_cpu_s": []}
            lat = []
            for p in procs:
                out, err = p.communicate(timeout=args.duration + 300)
                line = next((ln for ln in out.splitlines() if ln.startswith("RESULT ")), None)
                if line is None:
                    raise SystemExit(f"부하기 실패:\n{err[-3000:]}")
                r = json.loads(line[7:])
                lat += r.pop("lat")
                merged["loadgen_cpu_s"].append(round(r.pop("loadgen_cpu_s"), 1))
                for k, v in r.items():
                    if k == "skipped":
                        for kk, vv in v.items():
                            merged["skipped"][kk] = merged["skipped"].get(kk, 0) + vv
                    else:
                        merged[k] += v
            wall = args.duration + args.warmup
            lv = {"sessions": n, "ai_cpu_cores": round(ai_cores, 3), "ai_rss_mib": rss and round(rss),
                  "p50_ms": pct(lat, 50), "p95_ms": pct(lat, 95), "p99_ms": pct(lat, 99), "max_ms": pct(lat, 100),
                  "batches": len(lat), "batches_per_s": round(len(lat) / args.duration, 1),
                  "expected_batches_per_s": round(n / (BATCH_AGE_MS / 1000), 1),
                  "loadgen_cpu_cores_each": [round(c / wall, 2) for c in merged.pop("loadgen_cpu_s")], **merged}
            print(json.dumps(lv, ensure_ascii=False), flush=True)
            levels.append(lv)
            time.sleep(args.settle)
        result = {"args": {k: str(v) for k, v in vars(args).items()}, "host": {"cpu_count": os.cpu_count(),
                  "platform": sys.platform}, "levels": levels}
        if args.out:
            Path(args.out).write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
        return 0
    finally:
        ai.terminate()
        spring.terminate()
        for p in (ai, spring):
            try:
                p.wait(timeout=15)
            except subprocess.TimeoutExpired:
                p.kill()


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("role", nargs="?", default="run", choices=["run", "fake-spring", "ai", "load"])
    p.add_argument("--sessions", default="10,20,30,40,50,60,80")
    p.add_argument("--duration", type=float, default=60.0)
    p.add_argument("--warmup", type=float, default=10.0)
    p.add_argument("--idle", type=float, default=15.0)
    p.add_argument("--settle", type=float, default=5.0)
    p.add_argument("--procs", type=int, default=2, help="부하기 프로세스 수")
    p.add_argument("--http-port", type=int, default=18000)
    p.add_argument("--grpc-port", type=int, default=18585)
    p.add_argument("--spring-port", type=int, default=16565)
    p.add_argument("--fixture", type=Path, default=ROOT / "frontend/lib/motion/fixtures/squat_normal_01.json")
    p.add_argument("--out", type=Path)
    p.add_argument("--ids", default="")
    p.add_argument("--pid-file", type=Path)
    a = p.parse_args()
    if a.role == "fake-spring":
        run_fake_spring(a.spring_port)
        return 0
    if a.role == "ai":
        run_ai(a.http_port, a.pid_file)
        return 0
    if a.role == "load":
        run_load(a)
        return 0
    return orchestrate(a)


if __name__ == "__main__":
    raise SystemExit(main())
