"""REST 전환 뒤 Spring ↔ AI 장애 주입 — 운동 중에 장애를 넣고 «잃거나 어긋난 것이 있는가» 를 본다.

속도·처리량은 재지 않는다. 판정은 건수와 사건의 유무다(README.md).

  python loadtest/fault/run.py up            # 스택 빌드·기동 (볼륨까지 새로)
  python loadtest/fault/run.py run           # 모든 시나리오 (판마다 볼륨까지 새로)
  python loadtest/fault/run.py run control callback_down --sessions 6
  python loadtest/fault/run.py down

`run` 이 쓰는 파이썬에는 httpx 가 있어야 한다(ai-server venv).
"""
from __future__ import annotations

import argparse
import asyncio
import base64
import json
import os
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "loadtest"))

SPRING = "http://localhost:18180"
ACTUATOR = "http://localhost:19190/actuator"
AI = "http://localhost:18100"
FIXTURE = ROOT / "frontend/lib/motion/fixtures/squat_normal_01.json"
FPS = 15.0

# 값은 시험 전용이다. 저장소 .env 는 읽지 않는다.
ENV = {
    "MYSQL_ROOT_PASSWORD": "fault-root-only", "MYSQL_DATABASE": "shadowfit", "MYSQL_USER": "shadowfit",
    "MYSQL_PASSWORD": "fault-db-only", "DB_USERNAME": "shadowfit", "DB_PASSWORD": "fault-db-only",
    "INTERNAL_API_TOKEN": "fault-rig-only-token", "JWT_SECRET": base64.b64encode(b"test-only " * 8).decode(),
    "AI_WORKER_COUNT": "3",
}

# at: 운동 시작(at >= 0) 또는 종료(at < 0 이면 종료 |at| 초 전) 기준으로 장애를 넣는 시각. hold: 유지 시간(초).
# 25초·7초는 Claude 선택(사용자 미확정) — 7초는 호출 데드라인 5초를 넘기는 값이다.
SCENARIOS = {
    "control": None,
    "callback_down": {"link": "to_backend", "value": "down", "at": 15, "hold": 25},
    "callback_slow": {"link": "to_backend", "value": "delay 7", "at": 15, "hold": 25},
    "command_down_at_stop": {"link": "to_ai", "value": "down", "at": -5, "hold": 35},
    "command_slow_at_stop": {"link": "to_ai", "value": "delay 7", "at": -5, "hold": 35},
    "worker_kill": {"action": "kill_worker", "at": 15},
    "backend_restart": {"action": "restart_backend", "at": 15},
    "ai_restart": {"action": "restart_ai", "at": 15},
}


def sh(*args: str, check=True, timeout=1800, **kw) -> str:
    r = subprocess.run(list(args), capture_output=True, text=True, encoding="utf-8", errors="replace",
                       timeout=timeout, env={**os.environ, **ENV}, **kw)
    if check and r.returncode != 0:
        raise RuntimeError(f"{' '.join(args)}\n{r.stderr[-2000:]}")
    return r.stdout


def compose(*args: str) -> str:
    empty = Path(__file__).with_name("empty.env")
    empty.touch()
    return sh("docker", "compose", "-p", "shadowfit-fault", "--env-file", str(empty),
              "-f", str(ROOT / "docker-compose.yml"), "-f", str(ROOT / "loadtest/fault/compose.fault.yml"),
              "--project-directory", str(ROOT), *args)


def up(build=True) -> None:
    compose("down", "-v", "--remove-orphans")
    compose("up", "-d", *(["--build"] if build else []),
            "mysql", "shadowfit-backend", "shadowfit-ai", "ai-nginx", "fault-proxy")
    wait_healthy()


def wait_healthy(limit=1500) -> None:
    import httpx
    t0 = time.monotonic()
    while time.monotonic() - t0 < limit:
        try:
            if (httpx.get(f"{ACTUATOR}/health", timeout=3).status_code == 200
                    and httpx.get(f"{AI}/health", timeout=3).status_code == 200):
                return
        except httpx.HTTPError:
            pass
        time.sleep(3)
    raise RuntimeError("스택이 healthy 가 되지 않았다 — docker compose logs 확인")


def set_link(link: str, value: str) -> None:
    sh("docker", "exec", "shadowfit-fault-proxy", "sh", "-c", f"echo '{value}' > /tmp/{link}")


KILL = """
import os, signal, sys
for pid in os.listdir('/proc'):
    if not pid.isdigit():
        continue
    try:
        args = open(f'/proc/{pid}/cmdline', 'rb').read().split(b'\\0')
    except OSError:
        continue
    if b'--port' in args and args[args.index(b'--port') + 1] == sys.argv[1].encode():
        os.kill(int(pid), signal.SIGKILL)
        print('killed', pid)
        sys.exit(0)
sys.exit(1)
"""


def act(action: str, worker: int) -> None:
    if action == "kill_worker":
        sh("docker", "exec", "shadowfit-fault-ai", "python", "-c", KILL, str(8000 + worker))
    elif action == "restart_backend":
        sh("docker", "restart", "shadowfit-fault-backend")
    elif action == "restart_ai":
        sh("docker", "restart", "shadowfit-fault-ai")


def sql(query: str) -> list[list[str]]:
    out = sh("docker", "exec", "-e", f"MYSQL_PWD={ENV['MYSQL_ROOT_PASSWORD']}", "shadowfit-fault-mysql",
             "mysql", "-uroot", "-N", "shadowfit", "-e", query)
    return [line.split("\t") for line in out.splitlines() if line]


async def drive(http, s, frames, aspect, duration, offset):
    """세션 하나. «세션 없음» 처리는 앱(frontend/lib/sessionLinkGrace.ts)과 같다 — 5초 이어지면 재부착, 최대 3번."""
    import httpx
    import measure_pose_frames_capacity as base
    step_ms = 1000.0 / FPS
    start = time.monotonic() + offset
    k, batch = 1, []
    missing_since, relinks = None, 0
    while (t_ms := int(k * step_ms)) / 1000 <= duration:
        batch.append({"t_ms": t_ms, "lm": frames[k % len(frames)]})
        k += 1
        if len(batch) < base.BATCH_COUNT and batch[-1]["t_ms"] - batch[0]["t_ms"] + step_ms < base.BATCH_AGE_MS:
            continue
        if (wait := start + batch[-1]["t_ms"] / 1000 - time.monotonic()) > 0:
            await asyncio.sleep(wait)
        payload = {"session_id": s["id"], "session_nonce": s["nonce"], "pose_model": "blazepose_full",
                   "image_aspect_ratio": aspect, "frames": batch}
        batch = []
        try:
            r = await http.post(f"{AI}/api/v1/pose/frames", json=payload, headers=s["headers"], timeout=8.0)
            body = r.json() if r.status_code == 200 else None
        except (httpx.HTTPError, ValueError):
            body = None
        if body is None:
            s["frame_errors"] += 1
            continue
        if body.get("skip_reason") in base.NOT_ASSIGNED:
            s["session_missing"] += 1
            missing_since = missing_since or time.monotonic()
            if time.monotonic() - missing_since >= 5 and relinks < 3:
                relinks, missing_since = relinks + 1, time.monotonic()
                try:
                    re = await http.post(f"{SPRING}/sessions/{s['id']}/reattach", headers=s["auth"], timeout=15.0)
                    s["reattach"].append(re.status_code)
                except httpx.HTTPError as exc:
                    s["reattach"].append(type(exc).__name__)
            continue
        missing_since, relinks = None, 0
        for e in body.get("events") or []:
            if e["type"] == "REP_COMPLETED" and e.get("feedback_type"):
                s["feedback"].add((e["rep_count"], e["feedback_type"]))
        if body.get("rep_count") is not None:
            s["rep_count"] = body["rep_count"]


async def end(http, s) -> None:
    """종료 요청 — 백엔드가 내려가 있으면 5초마다 다시(최대 12번)."""
    import httpx
    for _ in range(12):
        try:
            r = await http.patch(f"{SPRING}/sessions/{s['id']}/end", headers=s["auth"], timeout=15.0)
            s["end_status"] = r.status_code
            if r.status_code < 500:
                return
        except httpx.HTTPError as exc:
            s["end_status"] = type(exc).__name__
        await asyncio.sleep(5)


async def inject(fault, worker: int, duration: float, events: list) -> None:
    t0 = time.monotonic()
    at = fault["at"] if fault["at"] >= 0 else duration + fault["at"]
    await asyncio.sleep(at)
    if "link" in fault:
        await asyncio.to_thread(set_link, fault["link"], fault["value"])
        events.append([round(time.monotonic() - t0, 1), f"{fault['link']}={fault['value']}"])
        await asyncio.sleep(fault["hold"])
        await asyncio.to_thread(set_link, fault["link"], "ok")
        events.append([round(time.monotonic() - t0, 1), f"{fault['link']}=ok"])
    else:
        await asyncio.to_thread(act, fault["action"], worker)
        events.append([round(time.monotonic() - t0, 1), fault["action"]])


def verify(sessions) -> list[dict]:
    ids = ",".join(str(s["id"]) for s in sessions)
    status = {int(r[0]): (r[1], None if r[2] == "NULL" else int(r[2])) for r in sql(
        f"SELECT id, status, total_reps FROM exercise_sessions WHERE id IN ({ids})")}
    reps = {int(r[0]): (int(r[1]), int(r[2]), int(r[3])) for r in sql(
        "SELECT session_id, COUNT(DISTINCT rep_number), MIN(rep_number), MAX(rep_number) FROM pose_data "
        f"WHERE session_id IN ({ids}) GROUP BY session_id")}
    saved: dict[int, set] = {}
    for r in sql(f"SELECT session_id, rep_number, feedback_type FROM session_feedback_logs WHERE session_id IN ({ids})"):
        saved.setdefault(int(r[0]), set()).add((None if r[1] == "NULL" else int(r[1]), r[2]))
    rows = []
    for s in sessions:
        state, total = status[s["id"]]
        distinct, low, high = reps.get(s["id"], (0, 0, 0))
        problems = []
        if state != "COMPLETED":
            problems.append(f"상태 {state}")
        if total != s["rep_count"]:
            problems.append(f"total_reps {total} != 앱이 본 {s['rep_count']}")
        if distinct != s["rep_count"] or (distinct and (low != 1 or high != distinct)):
            problems.append(f"pose_data rep {distinct}개({low}~{high}), 앱이 본 {s['rep_count']}")
        missing = sorted(s["feedback"] - saved.get(s["id"], set()))
        if missing:
            problems.append(f"피드백 {len(missing)}/{len(s['feedback'])}건 없음 {missing[:5]}")
        rows.append({"app_feedback": len(s["feedback"]), "missing_feedback": len(missing), "id": s["id"], "status": state, "total_reps": total, "app_reps": s["rep_count"],
                     "stored_reps": distinct, "problems": problems})
    return rows


def metrics() -> dict:
    """서비스가 스스로 센 값. 재시작한 프로세스의 값은 0 부터라 «0» 이 «없었다» 를 뜻하지 않을 수 있다."""
    import httpx
    out = {"backend": [], "ai": []}
    try:
        out["backend"] = [line for line in httpx.get(f"{ACTUATOR}/prometheus", timeout=10).raise_for_status().text.splitlines()
                          if line.startswith(("shadowfit_", "resilience4j_circuitbreaker_not_permitted",
                                              "resilience4j_circuitbreaker_state")) and "_bucket" not in line]
    except httpx.HTTPError as exc:
        out["backend_error"] = str(exc)
    code = ("import urllib.request\n"
            "for p in (8000,8001,8002):\n"
            "    t=urllib.request.urlopen(f'http://localhost:{p}/metrics',timeout=5).read().decode()\n"
            "    print('\\n'.join(f'{p} {l}' for l in t.splitlines() if l.startswith('shadowfit_') and '_bucket' not in l))")
    try:
        out["ai"] = sh("docker", "exec", "shadowfit-fault-ai", "python", "-c", code).splitlines()
    except RuntimeError as exc:
        out["ai_error"] = str(exc)
    return out


def lost_events(m: dict, before: dict) -> list[str]:
    """이 판에서 늘어난 것만 센다 — `--no-reset` 이면 앞 판의 값이 남아 있다."""
    base_values = dict(line.rsplit(" ", 1) for line in before["backend"] + before["ai"])
    bad = []
    for line in m["backend"] + m["ai"]:
        name, _, value = line.rpartition(" ")
        old = float(base_values.get(name, 0))
        grown = float(value) - old if float(value) >= old else float(value)  # 줄었으면 프로세스가 다시 뜬 것
        if grown > 0 and ('outcome="exhausted"' in name or
                                 ("outbox_dispatch_total" in name and 'outcome="failed"' in name)):
            bad.append(line)
    return bad


async def scenario(name: str, args, out: Path) -> dict:
    import httpx
    import measure_pose_frames_capacity as base
    frames, _, aspect = base.load_frames(FIXTURE, FPS)
    fault, events = SCENARIOS[name], []
    for link in ("to_backend", "to_ai"):
        set_link(link, "ok")
    before = metrics()
    limits = httpx.Limits(max_connections=args.sessions * 2 + 10)
    async with httpx.AsyncClient(timeout=30.0, limits=limits) as http:
        sessions = []
        tag = f"{int(time.time()) % 100000}"
        for i in range(args.sessions):
            s = await base.open_session(http, SPRING, f"{tag}f{i}")
            if not await base.wait_assigned(http, AI, s, aspect, frames[0]):
                raise RuntimeError(f"{name}: {i}번째 세션이 배정되지 않았다")
            s.update(rep_count=0, frame_errors=0, session_missing=0, reattach=[], end_status=None, feedback=set())
            sessions.append(s)
        worker = int(sessions[0]["headers"]["X-AI-Worker"])

        async def workout():
            await asyncio.gather(*(drive(http, s, frames, aspect, args.duration, i / args.sessions * 0.33)
                                   for i, s in enumerate(sessions)))
            await asyncio.gather(*(end(http, s) for s in sessions))

        tasks = [workout()]
        if fault:
            tasks.append(inject(fault, worker, args.duration, events))
        try:
            await asyncio.gather(*tasks)
        finally:
            for link in ("to_backend", "to_ai"):
                set_link(link, "ok")

    wait_healthy()
    t0 = time.monotonic()
    while True:
        rows = verify(sessions)
        if not any(r["problems"] for r in rows) or time.monotonic() - t0 > args.drain_limit:
            break
        await asyncio.sleep(5)
    settled = round(time.monotonic() - t0, 1)
    await asyncio.sleep(35)  # 늦은 재시도(30초 간격)가 한 번 더 지난 뒤에도 그대로인지
    rows = verify(sessions)
    m = metrics()
    result = {
        "scenario": name, "fault": fault, "events": events, "sessions": len(sessions), "duration": args.duration,
        "bad_sessions": [r for r in rows if r["problems"]], "lost_events": lost_events(m, before),
        "app_reps": sum(s["rep_count"] for s in sessions), "settled_sec": settled,
        "app_feedback": sum(len(s["feedback"]) for s in sessions),
        "missing_feedback": sum(r["missing_feedback"] for r in rows),
        "frame_errors": sum(s["frame_errors"] for s in sessions),
        "session_missing": sum(s["session_missing"] for s in sessions),
        "reattach": [x for s in sessions for x in s["reattach"]],
        "end_status": sorted({str(s["end_status"]) for s in sessions}),
        "rows": rows, "metrics": m,
    }
    # rep 이 0 이면 아무것도 확인하지 못한 판이다.
    collected = bool(m["backend"] and m["ai"]) and not any(k.endswith("_error") for k in m)
    result["passed"] = collected and result["app_reps"] > 0 and not result["bad_sessions"] and not result["lost_events"]
    (out / f"{name}.json").write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    return result


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("command", choices=["up", "run", "down"])
    p.add_argument("scenarios", nargs="*", help="비우면 전부: " + " ".join(SCENARIOS))
    # 18 = 워커당 6 — 서킷의 minimumNumberOfCalls 5 를 넘겨야 종료 장애에서 서킷이 열릴 수 있다.
    p.add_argument("--sessions", type=int, default=18)
    p.add_argument("--duration", type=float, default=60.0)
    p.add_argument("--drain-limit", type=float, default=720.0, help="늦은 재시도 창(600초)보다 길게")
    p.add_argument("--no-reset", action="store_true", help="판마다 스택을 새로 만들지 않는다")
    p.add_argument("--out", type=Path)
    args = p.parse_args()
    if args.command == "up":
        up()
        return 0
    if args.command == "down":
        compose("down", "-v", "--remove-orphans")
        return 0
    unknown = set(args.scenarios) - set(SCENARIOS)
    if unknown:
        p.error(f"모르는 시나리오: {unknown}")
    for name in args.scenarios or list(SCENARIOS):
        fault = SCENARIOS[name]
        if fault and not (-args.duration <= fault["at"] and fault["at"] + fault.get("hold", 0) * (fault["at"] >= 0) < args.duration):
            p.error(f"{name}: 장애가 운동 시간({args.duration:g}초) 안에 들지 않는다")
    out = args.out or ROOT / "loadtest/results" / f"rest-fault-{datetime.now():%Y-%m-%d-%H%M}"
    out.mkdir(parents=True, exist_ok=True)
    failed = 0
    for name in args.scenarios or list(SCENARIOS):
        if not args.no_reset:
            up(build=False)
        r = asyncio.run(scenario(name, args, out))
        failed += not r["passed"]
        print(f"{'PASS' if r['passed'] else 'FAIL'} {name}: 어긋난 세션 {len(r['bad_sessions'])}/{r['sessions']}, "
              f"유실 사건 {len(r['lost_events'])}, 피드백 없음 {r['missing_feedback']}/{r['app_feedback']}, rep {r['app_reps']}, 정리까지 {r['settled_sec']}초", flush=True)
    print(f"결과: {out}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
