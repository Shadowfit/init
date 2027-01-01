"""압축해서 보낸 좌표 묶음이 서버에서 같은 응답을 내는지, CPU 를 얼마나 더 쓰는지 본다 (#1547).

  cd ai-server && python ../loadtest/results/pose-upload-size-2027-01-01/gzip_server.py
실제 앱(app.main)을 미들웨어까지 통째로 부른다. 네트워크는 거치지 않는다.
"""
import asyncio, gzip, json, os, statistics, sys, time
from pathlib import Path
os.environ.setdefault("INTERNAL_API_TOKEN", "measure")
sys.path.insert(0, str(Path.cwd()))
import logging; logging.disable(logging.CRITICAL)
from app.main import app
from app.grpc.session_state import get_registry

PATH = "/api/v1/pose/frames"
from tests import rep_accuracy as ra
cases = [c for c in ra.load_cases() if ra.rates(c) != ("원본",)]
def short(lm): return lm and [[x, y, round(z, 2), int(round(v * 10000) // 100) / 100] for x, y, z, v in lm]   # 앱이 보내는 자릿수

async def call(body, packed):
    headers = [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]
    if packed: headers.append((b"content-encoding", b"gzip"))
    todo, out = [{"type": "http.request", "body": body, "more_body": False}], []
    async def receive(): return todo.pop(0) if todo else await asyncio.sleep(3600)
    async def send(m): out.append(m)
    await app({"type": "http", "http_version": "1.1", "method": "POST", "path": PATH, "raw_path": PATH.encode(), "root_path": "", "scheme": "http",
               "query_string": b"", "headers": headers, "client": ("1.1.1.1", 1), "server": ("x", 80)}, receive, send)
    return out[0]["status"], b"".join(m.get("body", b"") for m in out[1:])

def frames_of(case):
    rec = ra._recording(case.path)
    return rec["aspect"], [{"t_ms": round(f["t"] * 1000), "lm": short(f["lm"])} for f in ra._sample(rec["frames"], "15")]

async def main():
    sid, same, total, size, reps, events = 500000, 0, 0, [0, 0], 0, 0
    cost = {False: [], True: []}
    for case in cases:
        aspect, fr = frames_of(case); answers = {}
        for packed in (False, True):
            sid += 1
            get_registry().create(session_id=sid, exercise_id=1, reference_angles=[], exercise_type="squat", session_nonce="n")
            got = []
            for i in range(0, len(fr), 5):
                raw = json.dumps({"session_id": sid, "session_nonce": "n", "source": "device", "pose_model": "blazepose_full",
                                  "image_aspect_ratio": aspect, "frames": fr[i:i + 5]}, separators=(",", ":")).encode()
                body = gzip.compress(raw, 6) if packed else raw
                size[packed] += len(body)
                t = time.process_time_ns(); status, res = await call(body, packed); cost[packed].append((time.process_time_ns() - t) / 1e3)
                got.append((status, res))
            answers[packed] = got
            get_registry().remove(sid)
        reps += json.loads(got[-1][1])["rep_count"]; events += sum(len(json.loads(r)["events"]) for _, r in got)
        same += answers[False] == answers[True] and all(s == 200 for s, _ in answers[True]); total += 1
    print(f"응답이 모두 같은 영상 {same}/{total}, 묶음 {len(cost[True])}개, 본문 {size[0]} → {size[1]}B ({1 - size[1] / size[0]:.0%} 감소)")
    print("센 횟수 합계", reps, "· 사건", events)
    print("서버 CPU 평균(µs/묶음): 그대로", round(statistics.mean(cost[False])), "압축", round(statistics.mean(cost[True])))
from unittest import mock
from app.api.endpoints import pose_frames
pose_frames.DEVICE_RATE_MAX_FRAMES = 10**9   # 몰아서 보내므로 도착 장수 상한만 끈다
from app.api.endpoints import frame_common
with mock.patch.object(frame_common.spring_client, "report_pose_data_batch", lambda *a: True), \
     mock.patch.object(frame_common.spring_client, "send_rejected_attempt", lambda **k: None), \
     mock.patch.object(frame_common, "flush_pending_feedback", lambda s: None):
    asyncio.run(main())
