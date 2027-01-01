"""AI 워커가 죽지 않고 멈췄다 깨어날 때 옛 결과가 새 결과를 덮나 (#1557).   docker compose 로 스택을 띄운 뒤 python3 measure.py

세션 30개를 열면 워커 셋이 10개씩 맡는다. 워커 0 만 SIGSTOP 으로 멈췄다 SIGCONT 로 깨운다. 나머지 20개는 대조군이다.
앱처럼 보낸다: 시간 제한 8초, 5초 넘게 답이 없으면 재연결 요청, 밀린 좌표는 3초치만 남긴다.
비교: 앱이 응답으로 받은 회차 번호 / DB(pose_data)에 저장된 회차 번호 / 리포트 횟수(total_reps).
"""
import asyncio, subprocess, sys, time
from collections import Counter
from pathlib import Path
import httpx
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import measure_pose_frames_capacity as cap
SPRING, AI, N, FPS = "http://localhost:8080", "http://localhost:8000", 30, 15
SCENES = [("운동 중 3초", 3, False), ("운동 중 40초", 40, False), ("운동 중 90초", 90, False), ("종료를 누른 직후 40초", 40, True)]

def sql(q):
    out = subprocess.run(["docker", "exec", "-i", "-e", "MYSQL_PWD=measure", "shadowfit-mysql", "mysql", "-uroot", "-N", "-B", "shadowfit"], input=q, text=True, check=True, capture_output=True).stdout
    return [l.split("\t") for l in out.splitlines()]
def worker(sig):
    code = ("import os,glob,signal\nfor p in glob.glob('/proc/[0-9]*/cmdline'):\n"
            "    c=open(p,'rb').read().split(b'\\0')\n    if b'--port' in c and c[c.index(b'--port')+1]==b'8000': os.kill(int(p.split('/')[2]),signal.%s); print('ok')" % sig)
    out = subprocess.run(["docker", "exec", "shadowfit-ai", "python", "-c", code], capture_output=True, text=True).stdout.split()
    assert out, "워커 0 을 못 찾았다"

async def app(http, s, frames, aspect, stop, t_base):
    """앱 하나. 마지막으로 성공한 뒤 5초가 지나면 재연결을 부른다."""
    s.update(reps=[], re=Counter(), fail=0); k, last_ok, last_re = 1, time.monotonic(), 0.0
    while not stop.is_set():
        now_k = int((time.monotonic() - t_base) * FPS)
        if now_k - k > 3 * FPS: k = now_k - 3 * FPS
        if now_k - k < 5: await asyncio.sleep(.05); continue
        n = min(now_k - k, 10)
        body = {"session_id": s["id"], "session_nonce": s["nonce"], "pose_model": "blazepose_full", "image_aspect_ratio": aspect,
                "frames": [{"t_ms": int((k + i) * 1000 / FPS), "lm": frames[(k + i) % len(frames)]} for i in range(n)]}
        ok = False
        try:
            r = await http.post(f"{AI}/api/v1/pose/frames", json=body, headers=s["headers"], timeout=8)
            j = r.json() if r.status_code == 200 else {}
            ok = r.status_code == 200 and j.get("skip_reason") not in cap.NOT_ASSIGNED
            if ok: s["reps"] += [e["rep_count"] for e in j.get("events") or [] if e["type"] == "REP_COMPLETED"]
        except httpx.HTTPError: pass
        k += n
        if ok: last_ok = time.monotonic(); continue
        s["fail"] += 1
        if time.monotonic() - last_ok > 5 and time.monotonic() - last_re > 5:
            last_re = time.monotonic()
            try: r = await http.post(f"{SPRING}/sessions/{s['id']}/reattach", headers=s["auth"], timeout=15); s["re"][str(r.status_code) + (":이미 분석 중" if r.status_code == 200 and not r.json().get("analyzerStateReset", True) else "")] += 1
            except httpx.HTTPError: s["re"]["응답 없음"] += 1
        await asyncio.sleep(.25)

async def scene(name, pause, after_end, no):
    frames, _, aspect = cap.load_frames(Path(__file__).resolve().parents[3] / "frontend/lib/motion/fixtures/squat_normal_01.json", FPS)
    async with httpx.AsyncClient(timeout=30, limits=httpx.Limits(max_connections=200)) as http:
        ss = []
        for i in range(N):
            s = await cap.open_session(http, SPRING, f"p{int(time.time()) % 100000}{no}x{i}"); assert await cap.wait_assigned(http, AI, s, aspect, frames[0]); ss.append(s)
        stop, t0 = asyncio.Event(), time.monotonic()
        tasks = [asyncio.create_task(app(http, s, frames, aspect, stop, t0)) for s in ss]
        await asyncio.sleep(25)
        async def end(): await asyncio.gather(*(http.patch(f"{SPRING}/sessions/{s['id']}/end", headers=s["auth"]) for s in ss))
        if after_end: stop.set(); await asyncio.gather(*tasks); await end()
        await asyncio.to_thread(worker, "SIGSTOP"); await asyncio.sleep(pause); await asyncio.to_thread(worker, "SIGCONT")
        if not after_end: await asyncio.sleep(30); stop.set(); await asyncio.gather(*tasks); await end()
        ids = ",".join(str(s["id"]) for s in ss)
        for _ in range(100):
            if sql(f"SELECT COUNT(*) FROM exercise_sessions WHERE id IN ({ids}) AND status='IN_PROGRESS'")[0][0] == "0": break
            await asyncio.sleep(3)
        await asyncio.sleep(5)
    st = {int(a): (b, int(c or 0)) for a, b, c in sql(f"SELECT id,status,total_reps FROM exercise_sessions WHERE id IN ({ids})")}
    db = {}; span = {}
    for a, rep, w, c in sql(f"SELECT session_id,rep_number,MAX(timestamp_sec)-MIN(timestamp_sec),COUNT(*) FROM pose_data WHERE session_id IN ({ids}) AND rep_number>0 GROUP BY 1,2"): db.setdefault(int(a), set()).add(int(rep)); span[int(a), int(rep)] = float(w)
    for label, group in (("멈춘 워커", [s for s in ss if s["headers"]["X-AI-Worker"] == "0"]), ("대조군", [s for s in ss if s["headers"]["X-AI-Worker"] != "0"])):
        lost = sum(len(set(s["reps"]) - db.get(s["id"], set())) for s in group); dup = sum(len(s["reps"]) - len(set(s["reps"])) for s in group)
        unseen = sum(len(db.get(s["id"], set()) - set(s["reps"])) for s in group); diff = sum(st[s["id"]][1] != len(db.get(s["id"], ())) for s in group)
        wide = max([w for (i, _), w in span.items() if i in {s["id"] for s in group}] or [0])
        print(f"| {name} | {label} {len(group)} | {sum(len(s['reps']) for s in group)} | {sum(len(db.get(s['id'], ())) for s in group)} | {lost} | {unseen} | {dup} | {diff} | {wide:.1f}초 | {dict(sum((s['re'] for s in group), Counter()))} | {dict(Counter(st[s['id']][0] for s in group))} |", flush=True)

print("| 멈춘 때 | 세션 | 앱이 받은 회차 | 저장된 회차 | 받았는데 저장 안 됨 | 저장됐는데 못 받음 | 같은 번호를 두 번 받음 | 리포트 횟수가 다른 세션 | 한 회차의 가장 긴 시간 | 재연결 응답 | 마지막 상태 |\n|" + "---|" * 11)
for i, x in enumerate(SCENES): asyncio.run(scene(*x, i))
